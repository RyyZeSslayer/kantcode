import { assignedDirectory, demoHistory } from "./demoAssignments.js";
import {
  applyAction,
  createCase,
  dateOf,
  plusDays,
  summary,
} from "./workflow.js";
import { territories } from "./territories.js";

const key = "mrk.workflow.demo.v1";
export const demoPeople = {
  "demo-north": "Инспектор 1",
  "demo-south": "Инспектор 2",
};
export const demoDirectory = territories.map((t) => ({
  ...t,
  inspector: t.id === "kgd-1" ? "demo-south" : "demo-north",
  inspectorName: t.id === "kgd-1" ? "Инспектор 2 · демо" : "Инспектор 1 · демо",
  neighbors:
    t.id === "kgd-1"
      ? ["kgd-0", "kgd-2"]
      : t.id.startsWith("kgd-")
        ? ["kgd-1"]
        : [],
}));
const uid = () => crypto.randomUUID();
function advance(c, a, actor, now, cases = []) {
  const loads = {};
  for (const item of cases)
    if (item.inspector && !["closed", "court"].includes(item.stage))
      loads[item.inspector] = (loads[item.inspector] || 0) + 1;
  return applyAction(c, a, {
    ...actor,
    now,
    directory: assignedDirectory(demoDirectory),
    uid,
    loads,
    visits: cases.flatMap((i) => i.visits),
  });
}
const admin = { role: "admin", login: "Администратор" },
  mail = { role: "mail", login: "Демопочта" };
function deliver(c, now) {
  for (const m of c.letters.filter((m) => m.delivery === "queued"))
    c = advance(c, { type: "delivery", delivery: "sent", id: m.id }, mail, now);
  return c;
}
function seed() {
  const today = dateOf(new Date().toISOString());
  return [
    ["Освещение подъезда", "ул. Лесная, 12", "new"],
    ["Протечка кровли", "ул. Набережная, 6", "conflict"],
    ["Перебои горячей воды", "ул. Каштановая, 8", "reverse"],
    ["Повреждение водостока", "ул. Полевая, 4", "waiting"],
    ["Ремонт входной двери", "ул. Садовая, 7", "assigned"],
    ["Сырость в подъезде", "ул. Набережная, 14", "scheduled"],
    ["Повторная проверка освещения", "ул. Лесная, 18", "repeat"],
    ["Ремонт лифта", "ул. Центральная, 9", "final"],
  ].map(([topic, address, scenario], i) => {
    const received = plusDays(today, -10 + (i % 3)),
      now = received + "T08:00:00Z";
    let c = createCase({
      id: 7101 + i,
      received,
      topic,
      address,
      area: i === 7 ? "kgd-1" : "kgd-0",
      applicant: "Учебный заявитель",
      description: "Житель сообщил о проблеме: " + topic.toLowerCase() + ".",
      contacts: {
        uk: "uk@example.invalid",
        omsu: "omsu@example.invalid",
        citizen: "resident@example.invalid",
      },
    });
    if (scenario === "new") return c;
    c = advance(
      c,
      {
        type: "dispatch",
        uk: "Просим проверить объект.",
        omsu: "Просим проверить объект.",
        reviewed: true,
      },
      admin,
      now,
    );
    c = deliver(c, now);
    if (scenario === "waiting") return c;
    for (const party of ["uk", "omsu"]) {
      const yes =
        scenario === "final" ||
        (scenario === "conflict" && party === "uk") ||
        (scenario === "reverse" && party === "omsu");
      c = advance(
        c,
        {
          type: "received",
          id: uid(),
          party,
          result: yes ? "yes" : "no",
          body: yes
            ? "Работы завершены. По итогам осмотра дефект устранён."
            : "При осмотре дефект сохраняется. Требуются дополнительные работы.",
        },
        mail,
        now,
      );
    }
    if (["conflict", "reverse", "final"].includes(scenario)) return c;
    c = advance(c, { type: "assign" }, admin, now);
    if (scenario !== "assigned") {
      // Existing appointments in the past let users record results immediately.
      const day = new Date(today + "T12:00Z");
      day.setUTCDate(day.getUTCDate() - 1);
      while (day.getUTCDay() % 6 === 0) day.setUTCDate(day.getUTCDate() - 1);
      c.visits.push({
        start:
          day.toISOString().slice(0, 10) +
          (scenario === "repeat" ? "T09:00" : "T12:00"),
        area: c.area,
        inspector: c.inspector,
        repeat: scenario === "repeat",
      });
      c.stage = "scheduled";
      if (scenario === "repeat") c.orderDue = received;
    }
    return c;
  });
}
function read() {
  const raw = localStorage.getItem(key);
  if (raw) return JSON.parse(raw);
  const rows = seed();
  localStorage.setItem(key, JSON.stringify(rows));
  return rows;
}
export function demoList(actor) {
  const cases = read(),
    rows = cases
      .filter((c) => actor.role === "admin" || c.inspector === actor.login)
      .map(summary);
  return {
    actor,
    assignmentHistory: demoHistory(actor),
    directory: assignedDirectory(demoDirectory),
    rows,
    active: rows.filter((c) => !["closed", "court"].includes(c.stage)),
    next: 0,
    help: cases
      .filter(
        (c) =>
          c.homeInspector &&
          c.homeInspector !== c.inspector &&
          (actor.role === "admin" ||
            [c.inspector, c.homeInspector].includes(actor.login)),
      )
      .map((c) => ({
        id: c.id,
        inspector: c.inspector,
        home: c.homeInspector,
      })),
  };
}
export function demoDetail(id, actor) {
  const c = read().find((c) => c.id === id);
  if (!c || (actor.role !== "admin" && c.inspector !== actor.login))
    throw Error("Дело недоступно");
  return c;
}
export async function demoMutate(id, rev, a, actor) {
  function run() {
    const rows = read(),
      i = rows.findIndex((c) => c.id === id),
      c = rows[i],
      now = new Date().toISOString();
    if (c.revision !== rev)
      throw Error("Дело уже изменилось. Обновите карточку.");
    if (a.type === "received" && actor.role !== "admin")
      throw Error("Действие недоступно");
    const changed = advance(
      c,
      a,
      a.type === "received" ? mail : actor,
      now,
      rows,
    );
    rows[i] = deliver(changed, now);
    localStorage.setItem(key, JSON.stringify(rows));
    return rows[i];
  }
  return navigator.locks ? navigator.locks.request(key, run) : run();
}
