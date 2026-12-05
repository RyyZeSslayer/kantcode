import { directory, pool, transaction } from "./store.js";
import { neighbors } from "../../src/mrk/neighbors.js";
import { inspectors } from "./inspectors.js";

const fail = (status, message) => Object.assign(Error(message), { status });
export async function recordChange(db, rows, area, previousName, nextName, admin, newLogin) {
  const recipients = [...new Set(rows.filter(r => (neighbors[area] || []).includes(r.id))
    .map(r => r.inspector).filter(login => login && login !== newLogin))];
  await db.execute("INSERT INTO mrk_assignment_history(area,previous_name,next_name,admin_login,recipients) VALUES(?,?,?,?,?)",
    [area, previousName || null, nextName || null, admin, JSON.stringify(recipients)]);
}

export async function transfer(input, accounts, actor) {
  return transaction(async db => {
    const rows = await directory(db);
    const area = rows.find(row => row.id === input.area);
    if (!area) throw fail(404, "Территория не найдена.");
    if (area.inspector !== input.previous) throw fail(409, "Назначение изменилось. Обновите список.");
    if (area.inspector === input.login) return { saved: true };
    const people = await inspectors(accounts, db);
    const person = people.find(p => p.login === input.login);
    if (input.login !== null && !person) throw fail(400, "Выберите действующего инспектора.");
    await db.execute("UPDATE mrk_territories SET inspector=?, inspector_name=? WHERE id=?", [input.login, person?.name || null, area.id]);
    await recordChange(db, rows, area.id, area.inspectorName || area.inspector, person?.name, actor.login, input.login);
    return { saved: true };
  });
}
export async function assignmentHistory(actor) {
  const base = "SELECT area,previous_name AS previousName,next_name AS nextName,admin_login AS admin,changed_at AS changedAt,id FROM mrk_assignment_history";
  const [rows] = actor.role === "admin" ? await pool.query(base + " ORDER BY id DESC LIMIT 500")
    : await pool.execute(base + " WHERE JSON_CONTAINS(recipients,JSON_QUOTE(?)) ORDER BY id DESC LIMIT 50", [actor.login]);
  return rows;
}
