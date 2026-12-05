import { TerritoryMap } from "./TerritoryMap.jsx";
import React, { useEffect, useState } from "react";
import { neighbors } from "./neighbors.js";

export function AssignmentEvents({ events, directory }) {
  return <ul>{events.map(e => <li key={e.id}>
    <strong>{directory.find(t => t.id === e.area)?.name || e.area}</strong>
    {" · "}{e.previousName || "Без инспектора"} → {e.nextName || "Без инспектора"}
    <small> · {e.changedAt} · {e.admin}</small>
  </li>)}</ul>;
}

export function TerritoryDesk({ directory, history, admin, inspector, loadPeople, transfer }) {
  const [id, setId] = useState(directory[0]?.id || "");
  const [people, setPeople] = useState(null), [login, setLogin] = useState("");
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const t = directory.find(row => row.id === id) || directory[0];
  useEffect(() => { setPeople(null); setMessage(""); }, [id]);
  if (!t) return <p>Территории загружаются…</p>;
  const adjacent = directory.filter(row => neighbors[t.id]?.includes(row.id));
  const events = history.filter(e => e.area === t.id);
  async function edit() {
    setBusy(true);
    try { setPeople(await loadPeople()); setLogin(t.inspector || ""); }
    catch (e) { setMessage(e.message); }
    finally { setBusy(false); }
  }
  async function save() {
    setBusy(true);
    try {
      await transfer(t, people.find(p => p.login === login) || null);
      setPeople(null); setMessage("Назначение сохранено.");
    } catch (e) { setMessage(e.message); }
    finally { setBusy(false); }
  }
  return <section className="mrk-stack"><h1>Территории и инспекторы</h1>
    <TerritoryMap directory={directory} inspector={inspector} selected={t.id} onSelect={area => { if (!busy) setId(area); }} />
    <label>Округ или район<select value={t.id} disabled={busy} onChange={e => setId(e.target.value)}>
      {directory.map(r => <option value={r.id} key={r.id}>{r.name}</option>)}</select></label>
    <p>Ответственный: <strong>{t.inspectorName || "Инспектор не назначен"}</strong></p>
    {admin && (people ? <div><label>Новый ответственный<select value={login} onChange={e => setLogin(e.target.value)}>
      <option value="">Снять назначение</option>{people.map(p => <option key={p.login} value={p.login}>{p.name} ({p.login})</option>)}</select></label>
      <p>Инспекторы соседних территорий получат уведомление.</p>
      <button disabled={busy || login === (t.inspector || "")} onClick={save}>Подтвердить изменение</button>
      <button disabled={busy} onClick={() => setPeople(null)}>Отмена</button></div>
      : <button disabled={busy} onClick={edit}>Сменить инспектора</button>)}
    {message && <p role="status">{message}</p>}
    <h2>Соседние территории</h2><ul>{adjacent.map(r => <li key={r.id}><button disabled={busy} onClick={() => setId(r.id)}>{r.name}</button> · {r.inspectorName || "Инспектор не назначен"}</li>)}</ul>
    <small>Границы © OpenStreetMap contributors</small>
    {admin && <><h2>История назначений</h2>{events.length ? <AssignmentEvents events={events} directory={directory}/> : <p>Изменений пока нет.</p>}</>}
  </section>;
}
