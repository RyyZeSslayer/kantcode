import test from "node:test";
import assert from "node:assert/strict";
import { territories } from "../src/mrk/territories.js";
import { neighbors } from "../src/mrk/neighbors.js";
import { assignedDirectory, transferDemo, demoHistory } from "../src/mrk/demoAssignments.js";

test("У всех 24 территорий взаимные границы", () => {
  assert.equal(territories.length, 24);
  for (const { id } of territories) {
    assert.ok(neighbors[id].length);
    for (const other of neighbors[id]) assert.ok(neighbors[other].includes(id));
  }
});
test("Передача округа сохраняется и уведомляет каждого соседа один раз", () => {
  const values = new Map();
  globalThis.localStorage = { getItem: k => values.get(k), setItem: (k,v) => values.set(k,v) };
  const base = territories.map(t => ({ ...t, inspector: t.id === "kgd-1" ? "a" : "b", inspectorName: t.id === "kgd-1" ? "А" : "Б" }));
  values.set("mrk.demo.inspector-profiles.v1", JSON.stringify([{login:"c",name:"В"}]));
  transferDemo(base,"kgd-1","a",{ login:"c",name:"В" });
  assert.equal(assignedDirectory(base).find(t => t.id === "kgd-1").inspector,"c");
  assert.deepEqual(demoHistory({login:"b"})[0].recipients,["b"]);
  assert.equal(demoHistory({login:"c"}).length,0);
  assert.throws(() => transferDemo(base,"kgd-1","a",null));
  assert.equal(demoHistory({role:"admin"}).length,1);
});
