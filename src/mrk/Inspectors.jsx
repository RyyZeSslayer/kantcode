import React, { useEffect, useState } from "react";
import { territories } from "./territories.js";

function LiveInspectorProfiles({ api, token }) {
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState("");
  const [areas, setAreas] = useState([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api("/inspectors", token, null, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(error => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, [api, token, version]);
  function choose(login) {
    setSelected(login);
    setAreas(data.directory.filter(t => t.inspector === login).map(t => t.id));
    setMessage("");
  }
  async function remove() {
    if (!selected || !window.confirm(`Удалить профиль «${selected}»? Вход будет закрыт, а округа освободятся.`)) return;
    setBusy(true);
    try {
      await api("/inspectors", token, { action: "remove", login: selected });
      setSelected("");
      setAreas([]);
      setData(null);
      setMessage("Профиль инспектора удалён.");
      setVersion(v => v + 1);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    try {
      await api("/inspectors", token, {
        create: !selected, login: selected || values.get("login"),
        name: values.get("name"), password: values.get("password"), areas,
        previousAreas: selected ? data.directory.filter(t => t.inspector === selected).map(t => t.id) : [],
      });
      form.reset();
      setMessage(selected ? "Назначения сохранены." : "Аккаунт инспектора создан.");
      setSelected("");
      setAreas([]);
      setData(null);
      setVersion(v => v + 1);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }
  return <section className="mrk-stack">
    <h1>Профили инспекторов</h1>
    <p className="mrk-sub">Создавайте учётные записи для инспекторов и назначайте им округа. Для создания требуется подключённый сервер МРК.</p>
    {message && <p role="status">{message}</p>}
    {data && <form className="mrk-stack" onSubmit={save}>
      <fieldset disabled={busy} className="mrk-stack">
        <label>Создать профиль или изменить назначения
          <select value={selected} onChange={e => choose(e.target.value)}>
            <option value="">+ Создать новый профиль</option>
            {data.people.map(p => <option key={p.login} value={p.login}>{p.name} ({p.login})</option>)}
          </select>
        </label>
        {!selected && <>
          <label>Имя инспектора<input name="name" required maxLength={180} /></label>
          <label>Логин<input name="login" required maxLength={100} pattern="[a-z0-9][a-z0-9._\-]*" title="Строчные латинские буквы и цифры, после первого знака также точка, дефис и подчёркивание" autoComplete="off" /></label>
          <label>Пароль для входа · ровно 8 символов<input name="password" type="password" required pattern=".{8}" autoComplete="new-password" /></label>
        </>}
        <fieldset><legend>Округ / территория инспектора</legend>
          <p className="mrk-sub">Отметьте один или несколько округов, которые будут закреплены за инспектором. Занятые другими инспекторами округа недоступны.</p>
          {data.directory.map(t => <label key={t.id} className="mrk-area-choice">
            <input type="checkbox" checked={areas.includes(t.id)} disabled={Boolean(t.inspector && t.inspector !== selected)}
              onChange={e => setAreas(e.target.checked ? [...areas, t.id] : areas.filter(id => id !== t.id))} />
            {t.name}{t.inspector && t.inspector !== selected && ' · ' + (t.inspectorName || t.inspector)}
          </label>)}
        </fieldset>
        <button className="primary">{selected ? "Сохранить округа" : "Создать инспектора"}</button>
        {selected && <button type="button" onClick={remove}>Удалить профиль</button>}
      </fieldset>
    </form>}
  </section>;
}


const demoKey = "mrk.demo.inspector-profiles.v1";
const validLogin = /^[a-z0-9][a-z0-9._-]{0,99}$/;

function loadDemoProfiles() {
  try {
    const parsed = JSON.parse(localStorage.getItem(demoKey) || "[]");
    return Array.isArray(parsed)
      ? parsed.filter(p => p && typeof p.login === "string" && typeof p.name === "string")
      : [];
  } catch {
    return [];
  }
}

function DemoInspectorProfiles() {
  const [profiles, setProfiles] = useState(loadDemoProfiles);
  const [message, setMessage] = useState("");
  function removeProfile(login) {
    if (!window.confirm(`Удалить учебный профиль «${login}»?`)) return;
    try {
      const current = JSON.parse(localStorage.getItem("mrk.demo.inspector-profiles.v1") || "[]");
      const next = current.filter(profile => profile?.login !== login);
      localStorage.setItem("mrk.demo.inspector-profiles.v1", JSON.stringify(next));
      setProfiles(loadDemoProfiles());
      setMessage("Учебный профиль удалён.");
    } catch {
      setMessage("Не удалось удалить учебный профиль в браузере.");
    }
  }
  function create(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = String(fields.get("name") || "").trim();
    const login = String(fields.get("login") || "").trim().toLowerCase();
    const district = String(fields.get("district") || "");
    if (!name || !validLogin.test(login)) {
      setMessage("Укажите имя и корректный логин латинскими буквами.");
      return;
    }
    if (profiles.some(p => p.login === login) || ["admin", "demo-north", "demo-south"].includes(login)) {
      setMessage("Этот логин уже используется.");
      return;
    }
    if (!territories.some(t => t.id === district)) {
      setMessage("Выберите округ инспектора.");
      return;
    }
    const next = [...profiles, { name, login, district }];
    try {
      localStorage.setItem(demoKey, JSON.stringify(next));
      setProfiles(next);
      setMessage("Учебный профиль создан в этом браузере.");
      form.reset();
    } catch {
      setMessage("Не удалось сохранить учебный профиль в браузере.");
    }
  }
  return (
    <div className="mrk-stack mrk-profiles">
      <div>
        <h1>Профили инспекторов</h1>
        <p className="mrk-sub">Создание и просмотр профилей инспекторов</p>
      </div>
      <section className="mrk-profile-note" role="note">
        <strong>Демонстрационный режим</strong>
        <p>Профили сохраняются только в этом браузере. Они не создают реальные учётные записи и не дают доступа к рабочему серверу. Для настоящего аккаунта войдите через «Рабочий вход» под администратором.</p>
      </section>
      <div className="mrk-cols">
        <section>
          <h2>Создать учебный профиль</h2>
          <form onSubmit={create} className="mrk-stack">
            <label>ФИО инспектора
              <input name="name" required maxLength={180} placeholder="Например, Иванов Иван Иванович" />
            </label>
            <label>Логин
              <input name="login" required maxLength={100} pattern="[a-z0-9][a-z0-9._\\-]*" autoCapitalize="none" autoComplete="off" placeholder="ivanov.i" />
            </label>
            <label>Округ инспектора
              <select name="district" required defaultValue="">
                <option value="" disabled>Выберите округ</option>
                {territories.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <p className="mrk-sub">В деморежиме округ сохраняется как информация профиля и не меняет реальные назначения.</p>
            <button type="submit" className="primary">+ Создать профиль</button>
          </form>
          {message && <p role="status">{message}</p>}
        </section>
        <section>
          <h2>Созданные профили ({profiles.length})</h2>
          {profiles.length ? (
            <ul className="mrk-profile-list">
              {profiles.map(p => <li key={p.login}>
                <strong>{p.name}</strong><small>Логин: {p.login}</small>
                <small>Округ: {territories.find(t => t.id === p.district)?.name || "Не указан"}</small>
                <span>Учебный профиль</span>
                <button type="button" onClick={() => removeProfile(p.login)}>Удалить профиль</button>
              </li>)}
            </ul>
          ) : <p className="mrk-sub">Пока нет созданных профилей. Заполните форму слева.</p>}
        </section>
      </div>
    </div>
  );
}

export function Inspectors({ api, token, demo = false }) {
  return demo ? <DemoInspectorProfiles /> : <LiveInspectorProfiles api={api} token={token} />;
}
