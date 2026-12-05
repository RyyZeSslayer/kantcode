import React, { useEffect, useState } from "react";

export function Inspectors({ api, token }) {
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
    <h1>Инспекторы</h1>
    {message && <p role="status">{message}</p>}
    {data && <form className="mrk-stack" onSubmit={save}>
      <fieldset disabled={busy} className="mrk-stack">
        <label>Аккаунт инспектора
          <select value={selected} onChange={e => choose(e.target.value)}>
            <option value="">Создать аккаунт</option>
            {data.people.map(p => <option key={p.login} value={p.login}>{p.name} ({p.login})</option>)}
          </select>
        </label>
        {!selected && <>
          <label>Имя инспектора<input name="name" required maxLength={180} /></label>
          <label>Логин<input name="login" required maxLength={100} pattern="[a-z0-9][a-z0-9._\-]*" title="Строчные латинские буквы и цифры, после первого знака также точка, дефис и подчёркивание" autoComplete="off" /></label>
          <label>Пароль · 8 символов<input name="password" type="password" required pattern=".{8}" autoComplete="new-password" /></label>
        </>}
        <fieldset><legend>Округа</legend>
          {data.directory.map(t => <label key={t.id} className="mrk-area-choice">
            <input type="checkbox" checked={areas.includes(t.id)} disabled={Boolean(t.inspector && t.inspector !== selected)}
              onChange={e => setAreas(e.target.checked ? [...areas, t.id] : areas.filter(id => id !== t.id))} />
            {t.name}{t.inspector && t.inspector !== selected && ' · ' + (t.inspectorName || t.inspector)}
          </label>)}
        </fieldset>
        <button className="primary">{selected ? "Сохранить округа" : "Создать инспектора"}</button>
      </fieldset>
    </form>}
  </section>;
}
