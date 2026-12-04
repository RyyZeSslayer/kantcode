import { readFile } from "node:fs/promises";
import { territories } from "../../src/mrk/territories.js";
import { pool, transaction } from "./store.js";

const file = process.argv[2];
if (!file) throw Error("Укажите путь к подтверждённому справочнику JSON.");
const records = JSON.parse(await readFile(file, "utf8"));
const ids = new Set(territories.map((r) => r.id));
const email = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i;
if (!Array.isArray(records) || !records.length)
  throw Error("Ожидается список участков.");
const seen = new Set();
for (const r of records) {
  if (
    !ids.has(r.id) ||
    seen.has(r.id) ||
    !r.inspector?.trim() ||
    !r.inspectorName?.trim() ||
    !email.test(r.omsuEmail) ||
    !Array.isArray(r.neighbors) ||
    !r.neighbors.every((id) => id !== r.id && ids.has(id))
  )
    throw Error("Некорректная запись территории " + r.id);
  seen.add(r.id);
}
try {
  await transaction(async (db) => {
    for (const r of records)
      await db.execute(
        "UPDATE mrk_territories SET inspector=?,inspector_name=?,omsu_email=?,neighbors=? WHERE id=?",
        [
          r.inspector.trim(),
          r.inspectorName.trim(),
          r.omsuEmail.trim(),
          JSON.stringify(r.neighbors),
          r.id,
        ],
      );
  });
  console.log("Обновлено участков:", records.length);
} finally {
  await pool.end();
}
