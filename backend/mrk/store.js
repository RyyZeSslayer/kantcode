import { neighbors } from "../../src/mrk/neighbors.js";
import mysql from "mysql2/promise";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { applyAction, createCase, summary } from "../../src/mrk/workflow.js";
import { territories } from "../../src/mrk/territories.js";

export const pool = mysql.createPool({
  socketPath: process.env.MYSQL_SOCKET || undefined,
  host: process.env.MYSQL_HOST || "localhost",
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER,
  password: process.env.MYSQL_PASSWORD,
  database: process.env.MYSQL_DATABASE || "chih",
  charset: "utf8mb4",
  dateStrings: true,
  connectionLimit: 8,
});
export async function migrate() {
  const sql = await readFile(new URL("schema.sql", import.meta.url), "utf8");
  for (const statement of sql
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await pool.query(statement);
  for (const t of territories)
    await pool.execute(
      "INSERT IGNORE INTO mrk_territories(id,name) VALUES (?,?)",
      [t.id, t.name],
    );
}
export const parse = (v) => (typeof v === "string" ? JSON.parse(v) : v);
export async function directory(db = pool) {
  const [rows] = await db.query(
    "SELECT id,name,inspector,inspector_name AS inspectorName,neighbors FROM mrk_territories ORDER BY name",
  );
  return rows.map((t) => ({ ...t, neighbors: neighbors[t.id] || parse(t.neighbors) || [] }));
}
const source =
  " FROM stats s LEFT JOIN mrk_contacts k ON k.appeal_id=s.id LEFT JOIN mrk_building_contacts b ON b.address=s.address AND b.municipality=s.municipality LEFT JOIN mrk_territories t ON t.id=COALESCE(k.area,b.area,LEFT(s.municipality,8)) LEFT JOIN mrk_cases m ON m.appeal_id=s.id ";
const cols =
  "s.id,s.appeal_date AS received,COALESCE(NULLIF(s.subsubject,''),s.subject) AS topic,s.address,t.id AS area";
export async function detail(id, db = pool) {
  const [[r]] = await db.execute(
    "SELECT " +
      cols +
      ",s.applicant_name AS applicant,s.description,k.citizen,COALESCE(k.uk,b.uk) AS uk,t.omsu_email AS omsu,m.payload" +
      source +
      "WHERE s.id=?",
    [id],
  );
  if (!r) throw Object.assign(Error("Обращение не найдено"), { status: 404 });
  if (r.payload) return parse(r.payload);
  const { payload, citizen, uk, omsu, ...row } = r;
  return createCase({
    ...row,
    contacts: { uk: uk || "", omsu: omsu || "", citizen: citizen || "" },
  });
}
export async function lists(actor, before = 0) {
  const isAdmin = actor.role === "admin",
    args = [before, before];
  let where = " WHERE (?=0 OR s.id<?)";
  if (!isAdmin) {
    where += " AND m.inspector=?";
    args.push(actor.login);
  }
  const [rows] = await pool.execute(
    "SELECT " +
      cols +
      ",m.summary" +
      source +
      where +
      " ORDER BY s.id DESC LIMIT 51",
    args,
  );
  const [active] = await pool.execute(
    "SELECT summary FROM mrk_cases WHERE stage NOT IN ('closed','court')" +
      (isAdmin ? "" : " AND inspector=?"),
    isAdmin ? [] : [actor.login],
  );
  const [help] = await pool.execute(
    "SELECT appeal_id AS id, home_inspector AS home,inspector FROM mrk_cases WHERE home_inspector<>inspector" +
      (isAdmin ? "" : " AND (home_inspector=? OR inspector=?)"),
    isAdmin ? [] : [actor.login, actor.login],
  );
  const [scheduled] = await pool.execute(
    "SELECT appeal_id AS id, JSON_EXTRACT(summary,'$.address') AS address,JSON_EXTRACT(summary,'$.visits') AS visits FROM mrk_cases WHERE inspector=?",
    [actor.login],
  );
  const visits = scheduled.flatMap((r) =>
    (parse(r.visits) || []).map((v) => ({
      ...v,
      id: r.id,
      address:
        typeof r.address === "string"
          ? r.address.replace(/^"|"$/g, "")
          : r.address,
    })),
  );
  return {
    visits,
    rows: rows
      .slice(0, 50)
      .map((r) => parse(r.summary) || summary(createCase(r))),
    active: active.map((r) => parse(r.summary)),
    help,
    next: rows[50] ? rows[49].id : 0,
  };
}
export async function persist(db, c) {
  await db.execute(
    "INSERT INTO mrk_cases(appeal_id,payload,summary,inspector,home_inspector,stage,has_mail) VALUES(?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE payload=VALUES(payload),summary=VALUES(summary),inspector=VALUES(inspector),home_inspector=VALUES(home_inspector),stage=VALUES(stage),has_mail=VALUES(has_mail)",
    [
      c.id,
      JSON.stringify(c),
      JSON.stringify(summary(c)),
      c.inspector,
      c.homeInspector || null,
      c.stage,
      c.letters.some((m) => m.delivery === "queued") ? 1 : 0,
    ],
  );
}
export async function transaction(fn) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    await db.query("SELECT id FROM mrk_lock WHERE id=1 FOR UPDATE");
    const result = await fn(db);
    await db.commit();
    return result;
  } catch (e) {
    await db.rollback();
    throw e;
  } finally {
    db.release();
  }
}
export async function mutate(id, a, actor, rev) {
  return transaction(async (db) => {
    const c = await detail(id, db);
    if (actor.role === "inspector" && c.inspector !== actor.login)
      throw Object.assign(Error("Дело не назначено"), { status: 403 });
    if (rev !== undefined && rev !== c.revision)
      throw Object.assign(Error("Дело изменилось. Обновите карточку."), {
        status: 409,
      });
    const [active] =
      a.type === "plan"
        ? await db.execute("SELECT summary FROM mrk_cases WHERE inspector=?", [
            actor.login,
          ])
        : a.type === "assign"
          ? await db.query(
              "SELECT summary FROM mrk_cases WHERE stage NOT IN ('closed','court')",
            )
          : [[]];
    const records = active.map((r) => parse(r.summary)),
      loads = {};
    for (const r of records)
      if (r.inspector) loads[r.inspector] = (loads[r.inspector] || 0) + 1;
    const ctx = {
      ...actor,
      directory: await directory(db),
      loads,
      visits: records.flatMap((r) => r.visits),
      now: new Date().toISOString(),
      uid: randomUUID,
    };
    const updated = applyAction(c, a, ctx);
    await persist(db, updated);
    return updated;
  });
}
