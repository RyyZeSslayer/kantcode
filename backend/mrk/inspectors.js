import { recordChange } from "./assignments.js";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { pool, transaction } from "./store.js";

const derive = promisify(scrypt);
const fail = (status, message) => Object.assign(Error(message), { status });
const validLogin = /^[a-z0-9][a-z0-9._-]{0,99}$/;

export async function inspectorSession(login, password) {
  if (!validLogin.test(login) || !password || password.length > 128) return null;
  const [[row]] = await pool.execute(
    "SELECT salt,password_hash FROM mrk_inspectors WHERE login=?", [login],
  );
  if (!row) return null;
  const hash = await derive(password, row.salt, 64);
  return timingSafeEqual(hash, Buffer.from(row.password_hash, "hex"))
    ? { login, role: "inspector" } : null;
}

export async function retiredInspector(login, db = pool) {
  const [[row]] = await db.execute("SELECT login FROM mrk_retired_inspectors WHERE login=?", [login]);
  return Boolean(row);
}

export async function removeInspector(login, legacy, admin) {
  if (typeof login !== "string" || !login || login.length > 100)
    throw fail(400, "Укажите логин инспектора.");
  await transaction(async db => {
    const [[account]] = await db.execute("SELECT login FROM mrk_inspectors WHERE login=?", [login]);
    const configured = Object.hasOwn(legacy, login) ? legacy[login] : null;
    if ((configured && configured.role !== "inspector") || (!configured && !account) || await retiredInspector(login, db))
      throw fail(404, "Инспектор не найден.");
    await db.execute("INSERT INTO mrk_retired_inspectors(login) VALUES(?)", [login]);
    const [assigned] = await db.query("SELECT id,inspector,inspector_name FROM mrk_territories");
    await db.execute("UPDATE mrk_territories SET inspector=NULL, inspector_name=NULL WHERE inspector=?", [login]);
    for (const t of assigned.filter(r => r.inspector === login)) await recordChange(db, assigned, t.id, t.inspector_name || login, null, admin, null);
    await db.execute("DELETE FROM mrk_inspectors WHERE login=?", [login]);
  });
  return { removed: true };
}

export async function inspectors(legacy, db = pool) {
  const [rows] = await db.query("SELECT login, display_name AS name FROM mrk_inspectors ORDER BY display_name");
  const [retired] = await db.query("SELECT login FROM mrk_retired_inspectors");
  const removed = new Set(retired.map(row => row.login));
  return [...Object.entries(legacy).filter(([login, a]) => a.role === "inspector" && !removed.has(login))
    .map(([login]) => ({ login, name: login })), ...rows];
}

export async function saveInspector(input, legacy, admin) {
  const { login, password, areas, previousAreas, create } = input;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (typeof login !== "string" || typeof create !== "boolean" ||
      !Array.isArray(areas) || !Array.isArray(previousAreas) ||
      ![...areas, ...previousAreas].every(id => typeof id === "string") ||
      new Set(areas).size !== areas.length)
    throw fail(400, "Проверьте логин и округа.");
  let salt, hash;
  if (create) {
    if (!validLogin.test(login) || !name || name.length > 180 ||
        typeof password !== "string" || [...password].length !== 8 || password.length > 128)
      throw fail(400, "Укажите имя, логин и пароль из 8 символов.");
    if (Object.keys(legacy).some(key => key.toLowerCase() === login))
      throw fail(409, "Логин уже занят.");
    salt = randomBytes(16).toString("hex");
    hash = (await derive(password, salt, 64)).toString("hex");
  }
  await transaction(async db => {
    if (await retiredInspector(login, db)) throw fail(409, "Аккаунт удалён. Выберите другой логин.");
    const [[existing]] = await db.execute("SELECT display_name FROM mrk_inspectors WHERE login=?", [login]);
    const [rows] = await db.query("SELECT id,inspector,inspector_name FROM mrk_territories FOR UPDATE");
    const mine = rows.filter(t => t.inspector === login);
    if (create && (existing || mine.length)) throw fail(409, "Логин уже занят.");
    if (!create && !existing && !(Object.hasOwn(legacy, login) && legacy[login].role === "inspector"))
      throw fail(404, "Инспектор не найден.");
    if (mine.length !== previousAreas.length || !mine.every(t => previousAreas.includes(t.id)))
      throw fail(409, "Назначения изменились. Откройте раздел заново.");
    for (const id of areas) {
      const t = rows.find(row => row.id === id);
      if (!t || (t.inspector && t.inspector !== login))
        throw fail(409, "Округ отсутствует или уже закреплён за другим инспектором.");
    }
    if (create) await db.execute("INSERT INTO mrk_inspectors(login,display_name,salt,password_hash) VALUES(?,?,?,?)", [login,name,salt,hash]);
    const display = existing?.display_name || mine[0]?.inspector_name || (create ? name : login);
    for (const t of mine.filter(t => !areas.includes(t.id)))
      await db.execute("UPDATE mrk_territories SET inspector=NULL,inspector_name=NULL WHERE id=?", [t.id]);
    for (const id of areas.filter(id => !previousAreas.includes(id)))
      await db.execute("UPDATE mrk_territories SET inspector=?,inspector_name=? WHERE id=?", [login,display,id]);
    for (const t of mine.filter(t => !areas.includes(t.id))) await recordChange(db, rows, t.id, display, null, admin, null);
    for (const id of areas.filter(id => !previousAreas.includes(id))) await recordChange(db, rows, id, null, display, admin, login);
  });
  return { saved: true };
}
