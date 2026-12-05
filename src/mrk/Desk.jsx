import { TerritoryDesk, AssignmentEvents } from "./TerritoryDesk.jsx";
import { demoProfiles, transferDemo } from "./demoAssignments.js";
import { neighbors } from "./neighbors.js";
import React, { useEffect, useRef, useState } from "react";
import { SystemicStatistics } from "../SystemicStatistics.jsx";
import { Icon } from "../Icon.jsx";
import { Inspectors } from "./Inspectors.jsx";
import { Case } from "./Case.jsx";
import { dateOf, plusDays, status, overdueParties } from "./workflow.js";
import {
  demoPeople,
  demoDirectory,
  demoList,
  demoDetail,
  demoMutate,
} from "./demo.js";
import { territories } from "./territories.js";
import "./desk.css";

const base = (import.meta.env.VITE_MRK_API_URL || "/api/mrk").replace(
  /\/$/,
  "",
);
const configuredApi =
  Boolean(import.meta.env.VITE_MRK_API_URL) ||
  (!location.hostname.endsWith(".github.io") && location.protocol !== "file:");
async function api(path, token, data, signal) {
  if (!configuredApi)
    throw Error("Рабочий сервер МРК пока не подключён к этой версии сайта.");
  let r;
  try {
    r = await fetch(base + path, {
      method: data ? "POST" : "GET",
      headers: {
        ...(token ? { Authorization: "Basic " + token } : {}),
        ...(data ? { "Content-Type": "application/json" } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
      cache: "no-store",
      signal,
    });
  } catch {
    throw Error("Нет соединения с сервером МРК.");
  }
  const body = await r.json().catch(() => null);
  if (!r.ok || !body) throw Error(body?.error || "Рабочий API МРК недоступен.");
  return body;
}
const demoAdmin = { login: "Администратор", role: "admin" };
const dayLabel = (d) => (d ? d.split("-").reverse().join(".") : "—");
function Calendar({ visits, open, now }) {
  const [day, setDay] = useState(dateOf(now)),
    [month, setMonth] = useState(day.slice(0, 7));
  const first = month + "-01",
    offset = (new Date(first + "T12:00Z").getUTCDay() + 6) % 7;
  function shift(n) {
    const d = new Date(first + "T12:00Z");
    d.setUTCMonth(d.getUTCMonth() + n);
    const s = d.toISOString().slice(0, 10);
    setMonth(s.slice(0, 7));
    setDay(s);
  }
  const onDay = visits.filter((v) => v.start.startsWith(day));
  return (
    <div className="mrk-cols">
      <section>
        <div className="mrk-actions">
          <button aria-label="Предыдущий месяц" onClick={() => shift(-1)}>
            ‹
          </button>
          <h2>
            {new Date(first + "T12:00Z").toLocaleDateString("ru-RU", {
              year: "numeric",
              month: "long",
            })}
          </h2>
          <button aria-label="Следующий месяц" onClick={() => shift(1)}>
            ›
          </button>
        </div>
        <div className="mrk-month">
          {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {Array.from({ length: 42 }, (_, i) => {
            const d = plusDays(first, i - offset);
            if (!d.startsWith(month)) return <span key={d} />;
            const n = visits.filter((v) => v.start.startsWith(d)).length;
            return (
              <button
                key={d}
                aria-pressed={d === day}
                aria-label={`${dayLabel(d)} — ${n === 0 ? "выездов нет" : `${n} ${n % 10 === 1 && n % 100 !== 11 ? "выезд" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "выезда" : "выездов"}`}`}
                onClick={() => setDay(d)}
              >
                <span className="mrk-calendar-day-number">{Number(d.slice(-2))}</span>
                {n > 0 && (
                  <span className="mrk-calendar-visits" aria-hidden="true">
                    <span className="mrk-calendar-visits-count">{n}</span>
                    <span className="mrk-calendar-visits-label">выезд{n % 10 === 1 && n % 100 !== 11 ? "" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "а" : "ов"}</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="mrk-calendar-legend">Цифра под датой показывает количество запланированных выездов.</p>
      </section>
      <section>
        <h2>{dayLabel(day)}</h2>
        {onDay.length ? (
          onDay.map((v) => (
            <button
              className="mrk-row"
              onClick={() => open(v.id)}
              key={v.id + "-" + v.start}
            >
              {v.start.slice(11)} · {v.address}
            </button>
          ))
        ) : (
          <p>Выездов на этот день нет.</p>
        )}
      </section>
    </div>
  );
}
const sectionDescriptions = {
  "Дела": "Здесь находятся обращения. Используйте поиск или фильтры, затем нажмите на строку обращения, чтобы открыть карточку и доступные действия.",
  "Мои выезды": "Список назначенных выездов инспектора. Нажмите на нужный выезд, чтобы открыть соответствующее дело.",
  "Календарь": "Переключайте месяцы стрелками, выбирайте дату и открывайте связанные с ней выезды.",
  "Территории": "Справочник территорий и закреплённых инспекторов.",
  "Карта": "Просмотр географической информации и статистики. Используйте элементы карты и фильтры внутри раздела.",
  "Профили инспекторов": "Создайте профиль нового инспектора или измените назначения в рабочем режиме администратора.",
};
const usageSteps = [
  ["1. Выберите раздел", "Вкладки вверху переключают разделы. Текущий раздел выделен цветом."],
  ["2. Найдите нужное дело", "В разделе «Дела» используйте фильтры и поле поиска по номеру, теме или адресу."],
  ["3. Откройте карточку", "Нажмите на строку обращения. В карточке доступны сведения и действия в рамках вашей роли."],
  ["4. Выберите кабинет", "Список «Демо · ...» переключает роли для знакомства с системой. «Рабочий вход» используется отдельно."],
  ["5. Смените оформление", "Нажмите кнопку с луной для тёмной темы или с солнцем для светлой. Выбор сохраняется в браузере."],
];

export function Desk({ theme }) {
  const helpRef = useRef(null);
  const [mode, setMode] = useState("demo"),
    [actor, setActor] = useState(demoAdmin),
    [token, setToken] = useState(""),
    [page, setPage] = useState("Дела"),
    [c, setC] = useState(null),
    [data, setData] = useState(() => demoList(demoAdmin)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [before, setBefore] = useState(0),
    [filter, setFilter] = useState("Все"),
    [search, setSearch] = useState(""),
    [pub, setPub] = useState(territories);
  const [tick, setTick] = useState(0),
    generation = useRef(0);
  const now = new Date().toISOString(),
    demo = mode === "demo";
  const inbox = actor.role === "inspector" ? data?.assignmentHistory || [] : [];
  const inboxKey = "mrk.assignment.read." + mode + "." + actor.login;
  const [readCounts, setReadCounts] = useState({});
  let readCount = readCounts[inboxKey];
  if (readCount === undefined) readCount = localStorage.getItem(inboxKey);
  const unread = inbox.findIndex(event => String(event.id) === readCount);
  const unreadCount = unread === -1 ? inbox.length : unread;
  useEffect(() => {
    if (page !== "Уведомления" || !inbox.length) return;
    const latest = String(inbox[0].id);
    localStorage.setItem(inboxKey, latest);
    setReadCounts(previous => previous[inboxKey] === latest ? previous : { ...previous, [inboxKey]: latest });
  }, [page, inboxKey, inbox[0]?.id]);
  function reset() {
    generation.current++;
    setC(null);
    setBusy(false);
    setError("");
    setNotice("");
    setBefore(0);
    setFilter("Все");
    setSearch("");
  }
  function chooseRole(login) {
    reset();
    const who = login === "admin" ? demoAdmin : { login, role: "inspector" };
    setActor(who);
    setData(demoList(who));
    setPage("Дела");
  }
  function changeMode() {
    reset();
    setToken("");
    setPage("Дела");
    setMode(demo ? "live" : "demo");
    setActor(demoAdmin);
    setData(demo ? null : demoList(demoAdmin));
  }
  useEffect(() => {
    if (!demo && !token) return;
    let dead = false,
      timer;
    const ctrl = new AbortController();
    async function refresh() {
      try {
        const next = demo
          ? demoList(actor)
          : await api("/cases?before=" + before, token, null, ctrl.signal);
        if (!dead) setData(next);
      } catch (e) {
        if (!dead) setError(e.message);
      }
      if (!dead) timer = setTimeout(refresh, 10000);
    }
    refresh();
    return () => {
      dead = true;
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [mode, token, actor, before, tick]);
  useEffect(() => {
    if (page !== "Территории" || demo || token) return;
    let dead = false;
    setPub(territories);
    api("/territories")
      .then((d) => {
        if (!dead) setPub(d);
      })
      .catch(() => {
        if (!dead)
          setNotice("Показаны территории. Сервер назначений недоступен.");
      });
    return () => {
      dead = true;
    };
  }, [page, demo, token]);
  async function login(e) {
    e.preventDefault();
    const f = new FormData(e.target),
      bytes = new TextEncoder().encode(f.get("login") + ":" + f.get("pass")),
      t = btoa(String.fromCharCode(...bytes));
    setBusy(true);
    setError("");
    const gen = generation.current;
    try {
      const next = await api("/cases", t);
      if (gen !== generation.current) return;
      setToken(t);
      setActor(next.actor);
      setData(next);
    } catch (e) {
      if (gen === generation.current) setError(e.message);
    } finally {
      if (gen === generation.current) setBusy(false);
    }
  }
  async function open(id) {
    setError("");
    setNotice("");
    const gen = ++generation.current;
    try {
      const d = demo ? demoDetail(id, actor) : await api("/cases/" + id, token);
      if (gen === generation.current) setC(d);
    } catch (e) {
      if (gen === generation.current) setError(e.message);
    }
  }
  async function act(a) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    const gen = generation.current;
    try {
      const next = demo
        ? await demoMutate(c.id, c.revision, a, actor)
        : await api("/cases/" + c.id, token, { ...a, revision: c.revision });
      if (gen !== generation.current) return;
      setC(next);
      setTick((n) => n + 1);
      setNotice("Изменения сохранены.");
    } catch (e) {
      if (gen === generation.current) setError(e.message);
    } finally {
      if (gen === generation.current) setBusy(false);
    }
  }
  function navigate(p) {
    reset();
    setPage(p);
  }
  const rows = data?.rows || [],
    active = data?.active || [],
    visits = (
      data?.visits ||
      [...new Map([...active, ...rows].map((i) => [i.id, i])).values()].flatMap(
        (i) => i.visits.map((v) => ({ ...v, id: i.id, address: i.address })),
      )
    ).sort((a, b) => a.start.localeCompare(b.start));
  const queue =
    filter === "Все"
      ? rows
      : active.filter((i) =>
          filter === "Расхождения"
            ? i.stage === "conflict"
            : filter === "Нет ответа"
              ? i.stage === "waiting" && overdueParties(i, now).length
              : filter === "К ответу"
                ? i.stage === "final"
                : i.deadline < dateOf(now),
        );
  const visible = queue.filter((i) =>
    (i.id + " " + i.topic + " " + i.address)
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const logged = demo || !!token;
  return (
    <div className="shell map-shell mrk">
      <header>
        <div className="brand">
          <b className="brand-mark">
            <Icon name="houses" />
          </b>
          МРК
        </div>
        <nav aria-label="Разделы">
          {[
            "Дела",
            ...(logged && actor.role === "inspector"
              ? ["Мои выезды", "Календарь"]
              : []),
            ...(logged && actor.role === "admin" ? ["Профили инспекторов"] : []),
            "Территории",
            "Карта",
          ].map((p) => (
            <button
              key={p}
              aria-current={page === p ? "page" : undefined}
              title={sectionDescriptions[p]}
              onClick={() => navigate(p)}
            >
              {p}
            </button>
          ))}
        </nav>
        <div className="mrk-tools">
          {logged && actor.role === "inspector" && <button type="button" onClick={() => navigate("Уведомления")}
            aria-current={page === "Уведомления" ? "page" : undefined}>
            Уведомления{unreadCount ? " (" + unreadCount + ")" : ""}
          </button>}
          {demo && (
            <select
              aria-label="Учебный кабинет"
              title="Выберите демонстрационную роль"
              value={actor.role === "admin" ? "admin" : actor.login}
              onChange={(e) => chooseRole(e.target.value)}
            >
              <option value="admin">Демо · администратор</option>
              {Object.entries({ ...demoPeople, ...Object.fromEntries(demoProfiles().map(p => [p.login,p.name])) }).map(([v, s]) => (
                <option key={v} value={v}>
                  Демо · {s}
                </option>
              ))}
            </select>
          )}
          <button onClick={changeMode}>
            {demo ? "Рабочий вход" : "Открыть демо"}
          </button>
          {!demo && token && (
            <button
              onClick={() => {
                reset();
                setPage("Дела");
                setToken("");
                setData(null);
              }}
            >
              Выйти
            </button>
          )}
          {theme}
          <button
            type="button"
            className="mrk-help-button"
            aria-haspopup="dialog"
            onClick={() => helpRef.current?.showModal()}
          >
            ⓘ Как пользоваться
          </button>
        </div>
      </header>
      <dialog ref={helpRef} className="mrk-help-dialog" aria-labelledby="mrk-help-title">
        <div className="mrk-help-inner">
          <div className="mrk-help-top">
            <h2 id="mrk-help-title">Как пользоваться МРК</h2>
            <button
              type="button"
              className="mrk-help-close"
              onClick={() => helpRef.current?.close()}
            >
              Закрыть ×
            </button>
          </div>
          <p>{sectionDescriptions[page]} Ниже — краткая инструкция.</p>
          <dl>
            {usageSteps.map(([title, description]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>{description}</dd>
              </div>
            ))}
          </dl>
        </div>
      </dialog>
      <main className="mrk-stack">
        {error && (
          <div role="alert" className="mrk-warning">
            {error}{" "}
            {c && <button onClick={() => open(c.id)}>Обновить карточку</button>}
          </div>
        )}
        {logged && actor.role === "inspector" && page === "Дела" && !c && <section>
          <h2>Мои территории и соседи</h2>
          {(data?.directory || []).filter(t => t.inspector === actor.login).map(t => <details key={t.id}><summary>{t.name}</summary>
            <ul>{data.directory.filter(r => neighbors[t.id]?.includes(r.id)).map(r => <li key={r.id}>{r.name} · {r.inspectorName || "Инспектор не назначен"}</li>)}</ul></details>)}
          {!data?.directory?.some(t => t.inspector === actor.login) && <p>Вам пока не назначили территорию.</p>}
          <button type="button" onClick={() => navigate("Территории")}>Открыть карту территорий</button>
        </section>}
        {notice && <p role="status">{notice}</p>}
        {logged &&
          c &&
          (() => {
            const fresh =
              data?.active?.find((i) => i.id === c.id) ||
              data?.rows?.find((i) => i.id === c.id);
            return (
              fresh &&
              fresh.revision > c.revision && (
                <div role="status" className="mrk-warning">
                  Поступили изменения по этому делу.{" "}
                  <button onClick={() => open(c.id)}>
                    Показать обновления
                  </button>
                </div>
              )
            );
          })()}
        {page === "Профили инспекторов" && logged && actor.role === "admin" ? (
          <Inspectors api={api} token={token} demo={demo} />
        ) : page === "Карта" ? (
          <SystemicStatistics />
        ) : page === "Уведомления" && logged && actor.role === "inspector" ? (
          <section><h1>Уведомления</h1><h2>Изменения у соседей</h2>
            {inbox.length ? <AssignmentEvents events={inbox} directory={data.directory} /> : <p>Уведомлений пока нет.</p>}
          </section>
        ) : page === "Территории" ? (
          <TerritoryDesk directory={logged ? data?.directory || [] : pub} history={data?.assignmentHistory || []}
            inspector={logged && actor.role === "inspector" ? actor.login : null}
            admin={logged && actor.role === "admin"}
            loadPeople={async () => demo ? [...Object.entries(demoPeople).map(([login,name]) => ({login,name})), ...demoProfiles()] : (await api("/inspectors", token)).people}
            transfer={async (t,person) => {
              if (demo) {
                transferDemo(demoDirectory, t.id, t.inspector, person);
                setData(demoList(actor));
                return;
              }
              await api("/assignments", token, { area: t.id, previous: t.inspector, login: person?.login || null });
              setTick(n => n + 1);
            }}/>
        ) : !logged ? (
          <section className="mrk-login">
            <h1>Рабочий вход</h1>
            {configuredApi ? (
              <form onSubmit={login}>
                <label>
                  Логин
                  <input name="login" autoComplete="username" required />
                </label>
                <label>
                  Пароль
                  <input
                    name="pass"
                    type="password"
                    autoComplete="current-password"
                    required
                  />
                </label>
                <button className="primary" disabled={busy}>
                  Войти
                </button>
              </form>
            ) : (
              <p>
                Рабочий сервер МРК пока не подключён. Кабинеты доступны в
                демонстрационном режиме.
              </p>
            )}
          </section>
        ) : c ? (
          <Case
            key={c.id + "-" + c.revision}
            c={c}
            actor={actor}
            directory={data?.directory || demoDirectory}
            visits={visits}
            now={now}
            act={act}
            busy={busy}
            demo={demo}
            smartSlot={async () =>
              (await api("/cases/" + c.id + "/slot", token, {})).start
            }
            fail={setError}
            draft={async (kind) =>
              (await api("/cases/" + c.id + "/draft", token, { kind })).body
            }
            back={() => {
              generation.current++;
              setC(null);
              setBusy(false);
              setNotice("");
              setError("");
            }}
          />
        ) : (
          <>
            <div>
              <h1>
                {page === "Дела"
                  ? actor.role === "admin"
                    ? "Обращения жителей"
                    : "Дела инспектора"
                  : page}
              </h1>
              <p className="mrk-sub">
                {demo
                  ? "Демонстрационный кабинет · письма остаются в демопочте"
                  : actor.login + " · рабочий кабинет"}
              </p>
            </div>
            {page === "Календарь" ? (
              <>
                <Calendar visits={visits} open={open} now={now} />
                <section>
                  <h2>Запланировать выезд</h2>
                  {active
                    .filter((i) => ["assigned", "repeat"].includes(i.stage))
                    .map((i) => (
                      <button
                        className="mrk-row"
                        key={i.id}
                        onClick={() => open(i.id)}
                      >
                        № {i.id} · {i.address}
                      </button>
                    ))}
                </section>
              </>
            ) : page === "Мои выезды" ? (
              <section>
                {visits.length ? (
                  visits.map((v) => (
                    <button
                      className="mrk-row"
                      key={v.id + v.start}
                      onClick={() => open(v.id)}
                    >
                      {v.start.replace("T", " ")} ·{" "}
                      {v.repeat ? "Повторный" : "Первичный"} · {v.address}
                    </button>
                  ))
                ) : (
                  <p>Выездов пока нет.</p>
                )}
              </section>
            ) : (
              <>
                {actor.role === "admin" &&
                  page === "Дела" &&
                  active.some(
                    (i) =>
                      i.stage === "conflict" ||
                      (i.stage === "waiting" && overdueParties(i, now).length),
                  ) && (
                    <div
                      className="mrk-alerts"
                      aria-label="Уведомления администратора"
                    >
                      {active.some((i) => i.stage === "conflict") && (
                        <button onClick={() => setFilter("Расхождения")}>
                          <Icon name="bell" />
                          Ответы расходятся ·{" "}
                          {active.filter((i) => i.stage === "conflict").length}
                        </button>
                      )}
                      {active.some(
                        (i) =>
                          i.stage === "waiting" &&
                          overdueParties(i, now).length,
                      ) && (
                        <button onClick={() => setFilter("Нет ответа")}>
                          <Icon name="journal" />
                          Истёк срок ответа ·{" "}
                          {
                            active.filter(
                              (i) =>
                                i.stage === "waiting" &&
                                overdueParties(i, now).length,
                            ).length
                          }
                        </button>
                      )}
                    </div>
                  )}
                {data?.help?.length > 0 && (
                  <section>
                    <h2>Помощь соседнему участку</h2>
                    {data.help.map((n) => (
                      <p key={n.id}>
                        № {n.id} ·{" "}
                        {n.inspector === actor.login
                          ? "Вам передано дело соседнего участка"
                          : n.home === actor.login
                            ? "Дело вашего участка взял соседний инспектор"
                            : "Назначен инспектор соседнего участка"}
                      </p>
                    ))}
                  </section>
                )}
                <section>
                  <div className="mrk-actions">
                    {[
                      "Все",
                      "Расхождения",
                      "Нет ответа",
                      "К ответу",
                      "Просрочено",
                    ].map((k) => (
                      <button
                        key={k}
                        aria-pressed={filter === k}
                        onClick={() => setFilter(k)}
                      >
                        {k}
                        {k === "Расхождения"
                          ? " · " +
                            active.filter((i) => i.stage === "conflict").length
                          : ""}
                      </button>
                    ))}
                    <input
                      type="search"
                      aria-label="Поиск по обращениям"
                      placeholder="Номер, тема или адрес"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  {visible.length ? (
                    <div className="mrk-list">
                      {visible.map((i) => (
                        <button
                          className="mrk-row"
                          key={i.id}
                          onClick={() => open(i.id)}
                        >
                          <span>
                            <small>№ {i.id}</small>
                            <strong>{i.topic || "Обращение"}</strong>
                            <small>{i.address || "Адрес уточняется"}</small>
                          </span>
                          <span
                            className={i.stage === "conflict" ? "mrk-flag" : ""}
                          >
                            {status(i, now)}
                          </span>
                          <small>
                            {i.deadline &&
                            i.deadline < dateOf(now) &&
                            i.stage !== "closed"
                              ? "Просрочено · "
                              : "До "}
                            {dayLabel(i.deadline)}
                          </small>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p>Обращений по этим условиям нет.</p>
                  )}
                  {!demo && filter === "Все" && (
                    <div className="mrk-actions">
                      {before > 0 && (
                        <button onClick={() => setBefore(0)}>В начало</button>
                      )}
                      {data?.next > 0 && (
                        <button onClick={() => setBefore(data.next)}>
                          Следующие обращения
                        </button>
                      )}
                    </div>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
