import { neighbors } from "./neighbors.js";
const key = "mrk.demo.assignments.v1";
export function demoProfiles() {
  try {
    const value = JSON.parse(localStorage.getItem("mrk.demo.inspector-profiles.v1") || "[]");
    return Array.isArray(value) ? value.filter(p => p && typeof p.login === "string" && typeof p.name === "string") : [];
  } catch {
    return [];
  }
}
function state() {
  return JSON.parse(localStorage.getItem(key) || '{"owners":{},"history":[]}');
}
export function assignedDirectory(base) {
  const { owners } = state(), profiles = demoProfiles();
  return base.map(t => {
    const saved = owners[t.id];
    const profile = saved === undefined ? profiles.find(p => p.district === t.id) : profiles.find(p => p.login === saved);
    const original = base.find(r => r.inspector === saved);
    return { ...t, neighbors: neighbors[t.id], inspector: profile?.login ?? (saved === undefined ? t.inspector : original?.inspector ?? null),
      inspectorName: profile?.name ?? (saved === undefined ? t.inspectorName : original?.inspectorName ?? null) };
  });
}
export function demoHistory(actor) {
  return state().history.filter(e => actor.role === "admin" || e.recipients.includes(actor.login));
}
export function transferDemo(base, area, previous, person) {
  const current = state(), rows = assignedDirectory(base), t = rows.find(r => r.id === area);
  if (!t || t.inspector !== previous) throw Error("Назначение изменилось. Обновите список.");
  const login = person?.login ?? null;
  if (t.inspector === login) return;
  const recipients = [...new Set(rows.filter(r => neighbors[area].includes(r.id)).map(r => r.inspector).filter(v => v && v !== login))];
  current.owners[area] = login;
  current.history.unshift({ id: crypto.randomUUID(), area, previousName: t.inspectorName, nextName: person?.name, changedAt: new Date().toISOString(), admin: "admin", recipients });
  localStorage.setItem(key, JSON.stringify(current));
}
