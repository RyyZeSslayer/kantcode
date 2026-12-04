import test from "node:test";
import assert from "node:assert/strict";
import {
  applyAction,
  createCase,
  overdueParties,
  template,
  suggestSlot,
  validSlot,
  assignee,
} from "../src/mrk/workflow.js";
import { territories } from "../src/mrk/territories.js";

const now = "2026-12-04T10:00:00.000Z",
  admin = { role: "admin", login: "admin" },
  mail = { role: "mail", login: "worker" },
  inspector = { role: "inspector", login: "one" };
const directory = [
  { id: "a", inspector: "one", neighbors: ["b"] },
  { id: "b", inspector: "two", neighbors: ["a"] },
];
const fresh = () =>
  createCase({
    id: 42,
    received: "2026-12-04",
    topic: "Протечка кровли",
    description: "Контакт заявителя",
    applicant: "Павлов Иван",
    address: "ул. Садовая, 12, кв. 4",
    area: "a",
    contacts: {
      uk: "uk@example.test",
      omsu: "omsu@example.test",
      citizen: "resident@example.test",
    },
  });
const act = (c, a, actor = admin, options = {}) =>
  applyAction(c, a, {
    ...actor,
    now,
    directory,
    uid: () => crypto.randomUUID(),
    ...options,
  });
const dispatch = (c) =>
  act(c, {
    type: "dispatch",
    reviewed: true,
    uk: template(c, "request"),
    omsu: template(c, "request"),
  });
const receipt = (c, party, result) =>
  act(
    c,
    {
      type: "received",
      id: crypto.randomUUID(),
      party,
      result,
      body: "Исходный текст письма " + party,
    },
    mail,
  );
const inspect = (c) => act(c, { type: "assign" });
test("Два письма создаются атомарно, персональные данные жителя остаются в оригинале", () => {
  const c = fresh();
  const sent = dispatch(c);
  assert.equal(c.letters.length, 0);
  assert.deepEqual(
    sent.letters.map((m) => m.party),
    ["uk", "omsu"],
  );
  assert.ok(
    sent.letters.every(
      (m) =>
        !m.body.includes("кв.") &&
        !m.body.includes("Иван") &&
        !m.body.includes("resident@"),
    ),
  );
  const broken = fresh();
  broken.contacts.omsu = "";
  assert.throws(() => dispatch(broken));
  assert.equal(broken.letters.length, 0);
  assert.throws(() =>
    act(c, {
      type: "dispatch",
      reviewed: true,
      uk: "Иван сообщил",
      omsu: "Адрес проверен",
    }),
  );
  assert.equal(territories.length, 24);
});
for (const yes of ["uk", "omsu"])
  for (const first of ["uk", "omsu"])
    test(
      "Расхождение в обе стороны и независимо от порядка: " + yes + "/" + first,
      () => {
        const second = first === "uk" ? "omsu" : "uk";
        let c = receipt(dispatch(fresh()), first, first === yes ? "yes" : "no");
        assert.equal(c.stage, "waiting");
        c = receipt(c, second, second === yes ? "yes" : "no");
        assert.equal(c.stage, "conflict");
        c = JSON.parse(JSON.stringify(c));
        assert.equal(c.letters.filter((m) => m.direction === "in").length, 2);
        assert.throws(() => act(c, { type: "final", body: "Закрыть" }));
        assert.throws(() =>
          act(c, { type: "decision", note: "Проверено" }, inspector),
        );
        const held = receipt(c, first, second === yes ? "yes" : "no");
        assert.equal(held.stage, "conflict");
        const resolved = act(c, {
          type: "decision",
          note: "Проверены материалы повторного осмотра.",
        });
        assert.equal(resolved.stage, "final");
        assert.equal(inspect(c).stage, "assigned");
      },
    );
test("Три рабочих дня считаются по адресатам. Просрочка и передача не перезапускают общий срок", () => {
  let c = dispatch(fresh());
  assert.deepEqual(overdueParties(c, "2026-12-16T08:00:00Z"), []);
  c = act(c, { type: "delivery", delivery: "sent", id: c.letters[0].id }, mail);
  assert.equal(c.letters[0].due, "2026-12-09T21:59:59.999Z");
  const then = "2026-12-10T10:00:00.000Z";
  assert.deepEqual(overdueParties(c, then), ["uk"]);
  assert.equal(
    act(c, { type: "assign" }, admin, { now: then }).deadline,
    "2027-01-03",
  );
});
test("Последующий отрицательный ответ отменяет исходящий ответ жителю до отправки", () => {
  let c = receipt(receipt(dispatch(fresh()), "uk", "yes"), "omsu", "yes");
  c = act(c, { type: "final", body: "Информация об устранении получена." });
  assert.equal(c.stage, "sending");
  c = receipt(c, "omsu", "no");
  assert.equal(c.stage, "conflict");
  assert.equal(c.letters.find((m) => m.kind === "final").delivery, "cancelled");
});
test("После предписания можно повторно выехать и зафиксировать неисполнение с заметкой", () => {
  let c = inspect(
    receipt(receipt(dispatch(fresh()), "uk", "no"), "omsu", "no"),
  );
  const start = suggestSlot(c, [], now);
  assert.ok(start);
  assert.equal(validSlot(c, start, [{ start, inspector: "one" }], now), false);
  c = act(c, { type: "plan", start }, inspector);
  assert.throws(() =>
    act(c, { type: "finding", result: "clear", note: "Осмотр" }, inspector),
  );
  const after = new Date(
    Date.parse(start + ":00+02:00") + 3600000,
  ).toISOString();
  c = act(
    c,
    {
      type: "finding",
      result: "order",
      party: "uk",
      note: "Дефект подтверждён",
      due: "2026-12-11",
      body: "Прилагается предписание",
      files: [{ type: "application/pdf", name: "Акт.pdf", data: "cGRm" }],
      reviewed: true,
    },
    inspector,
    { now: after },
  );
  assert.equal(c.stage, "repeat");
  const repeat = suggestSlot(c, c.visits, after);
  assert.ok(repeat >= "2026-12-11");
  c = act(c, { type: "plan", start: repeat }, inspector, {
    now: after,
    visits: c.visits,
  });
  c = act(
    c,
    {
      type: "finding",
      result: "court",
      note: "При повторном осмотре дефект сохраняется.",
    },
    inspector,
    { now: new Date(Date.parse(repeat + ":00+02:00") + 3600000).toISOString() },
  );
  assert.equal(c.stage, "court");
  assert.equal(c.visits.length, 2);
});
test("Соседняя помощь и ограничения рабочего дня", () => {
  assert.equal(assignee("a", directory, { one: 9, two: 1 }), "two");
  assert.equal(assignee("a", directory, { one: 2, two: 2 }), "one");
  const c = { ...fresh(), inspector: "one", stage: "assigned" };
  assert.equal(validSlot(c, "2026-12-05T10:00", [], now), false);
  assert.equal(validSlot(c, "2026-12-07T17:00", [], now), false);
  const visits = ["09:00", "12:00", "15:00"].map((t) => ({
    start: "2026-12-07T" + t,
    inspector: "one",
  }));
  assert.equal(validSlot(c, "2026-12-07T16:30", visits, now), false);
});
