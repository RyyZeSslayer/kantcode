import React, { useEffect, useRef, useState } from "react";
import { attachment } from "./attachment.js";
import {
  latestReply,
  overdueParties,
  parties,
  status,
  suggestSlot,
  template,
} from "./workflow.js";

export function Files({ files = [], onChange, onError }) {
  async function add(e) {
    try {
      const values = await Promise.all([...e.target.files].map(attachment));
      if (values.length + files.length > 3)
        throw Error("Допустимо до трёх файлов.");
      onChange([...files, ...values]);
    } catch (e) {
      onError(e.message);
    }
    e.target.value = "";
  }
  return (
    <div className="mrk-files">
      {onChange && (
        <label>
          Вложения
          <input
            type="file"
            accept="image/png,image/jpeg,application/pdf"
            multiple
            onChange={add}
          />
        </label>
      )}
      {files.map((f, i) => (
        <div key={i}>
          {f.type.startsWith("image/") && (
            <img src={"data:" + f.type + ";base64," + f.data} alt={f.name} />
          )}
          <a download={f.name} href={"data:" + f.type + ";base64," + f.data}>
            {f.name}
          </a>
          {onChange && (
            <button
              type="button"
              onClick={() => onChange(files.filter((_, k) => k !== i))}
            >
              Убрать
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
const delivery = {
  queued: "В очереди",
  processing: "Отправляется",
  sent: "Принято почтой",
  failed: "Ошибка отправки",
  unknown: "Проверьте доставку в почте",
  cancelled: "Отменено",
};
export function Case({
  c,
  actor,
  directory,
  visits,
  now,
  act,
  busy,
  demo,
  draft,
  smartSlot,
  back,
  fail,
}) {
  const admin = actor.role === "admin",
    mine = actor.login === c.inspector,
    due = overdueParties(c, now),
    last = c.visits.at(-1);
  const [values, set] = useState({
    uk: template(c, "request"),
    omsu: template(c, "request"),
    body: template(
      c,
      c.stage === "scheduled" && !last?.notice ? "notice" : "final",
    ),
    order: template(c, "order"),
    start: "",
    note: "",
    due: "",
    party: "uk",
    contacts: c.contacts || {},
    area: c.area || "",
    reviewed: false,
    ukFiles: [],
    omsuFiles: [],
    files: [],
  });
  const field = (k, v) => set((prev) => ({ ...prev, [k]: v }));
  const [open, setOpen] = useState(false),
    [outcome, setOutcome] = useState("clear"),
    [reply, setReply] = useState("uk"),
    [result, setResult] = useState("no"),
    [replyBody, setReplyBody] = useState("");
  const firstDraft = useRef(draft);
  useEffect(() => {
    if (demo) return;
    const kind =
      c.stage === "new"
        ? "request"
        : c.stage === "final"
          ? "final"
          : c.stage === "scheduled" && !last.notice
            ? "notice"
            : null;
    if (!kind) return;
    const initial = template(c, kind);
    let active = true;
    firstDraft
      .current(kind)
      .then((body) => {
        if (!active) return;
        set((prev) => {
          const next = { ...prev };
          for (const k of kind === "request" ? ["uk", "omsu"] : ["body"])
            if (prev[k] === initial && !prev.reviewed) next[k] = body;
          return next;
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  function editor(k, label, kind) {
    return (
      <label>
        {label}
        <textarea
          value={values[k]}
          onChange={(e) =>
            set((prev) => ({ ...prev, [k]: e.target.value, reviewed: false }))
          }
        />
        {!demo && (
          <button
            type="button"
            onClick={async () => {
              try {
                field(k, await draft(kind));
              } catch (e) {
                fail(e.message);
              }
            }}
          >
            Обновить шаблон
          </button>
        )}
      </label>
    );
  }
  const check = (
    <label className="mrk-check">
      <input
        type="checkbox"
        checked={values.reviewed}
        onChange={(e) => field("reviewed", e.target.checked)}
      />
      Проверены текст и вложения. Персональные данные удалены.
    </label>
  );
  const submit = (label, type, extra = {}) => (
    <button
      className="primary"
      disabled={busy}
      onClick={() => act({ type, ...extra })}
    >
      {label}
    </button>
  );
  const waitActions =
    c.stage === "conflict" ||
    due.length > 0 ||
    ["uk", "omsu"].every((p) => latestReply(c, p)?.result === "no");
  const letter = (m) => (
    <article className="mrk-letter" key={m.id}>
      <strong>{parties[m.party]}</strong>
      <small>
        {m.direction === "in" ? "Входящее" : delivery[m.delivery]} ·{" "}
        {new Date(m.time).toLocaleString("ru-RU", {
          timeZone: "Europe/Kaliningrad",
        })}
      </small>
      {m.direction === "in" && (
        <b>
          {m.result === "yes"
            ? "Устранено"
            : m.result === "no"
              ? "Не устранено"
              : "Уточнить результат"}
        </b>
      )}
      <p>{m.body}</p>
      {m.direction === "out" && <small>Кому: {m.to}</small>}
      <Files files={m.files} />
      {admin && m.direction === "in" && (
        <details>
          <summary>Уточнить результат письма</summary>
          {["yes", "no"].map((r) => (
            <button
              key={r}
              disabled={busy || m.result === r}
              onClick={() => act({ type: "classify", id: m.id, result: r })}
            >
              {r === "yes" ? "Устранено" : "Не устранено"}
            </button>
          ))}
        </details>
      )}
      {admin &&
        (m.delivery === "unknown" ||
          (m.delivery === "processing" &&
            Date.parse(now) - Date.parse(m.claimedAt || m.time) > 900000)) && (
          <details>
            <summary>Сверить доставку с почтовым журналом</summary>
            {submit("Почта приняла письмо", "reconcile", {
              id: m.id,
              delivery: "sent",
            })}
            {submit("Подтверждена ошибка доставки", "reconcile", {
              id: m.id,
              delivery: "failed",
            })}
          </details>
        )}
      {m.delivery === "failed" &&
        admin &&
        (m.kind !== "final" || c.stage === "sending") &&
        submit("Повторить отправку", "retry", { id: m.id })}
    </article>
  );
  return (
    <div className="mrk-stack">
      <div>
        <button onClick={back}>← К списку</button>
        <h1>{c.topic || "Обращение"}</h1>
        <p>
          № {c.id} · {c.address || "Адрес уточняется"}
        </p>
        <b>{status(c, now)}</b> · Решить до {c.deadline || "уточнения даты"}
      </div>
      {c.stage === "conflict" && (
        <section className="mrk-warning">
          <h2>Ответы УК и ОМСУ расходятся</h2>
          <p>Дело открыто. Решение принимает администратор.</p>
          <div className="mrk-cols">
            {["uk", "omsu"]
              .map((p) => latestReply(c, p))
              .filter(Boolean)
              .map(letter)}
          </div>
        </section>
      )}
      <details className="mrk-panel">
        <summary>Исходное обращение и контакты</summary>
        <p>
          {c.applicant} · {c.received}
        </p>
        <p>{c.description}</p>
        {admin ? (
          <>
            <div className="mrk-cols">
              {Object.entries(parties).map(([k, label]) => (
                <label key={k}>
                  {label} · e-mail
                  <input
                    type="email"
                    value={values.contacts[k] || ""}
                    onChange={(e) =>
                      field("contacts", {
                        ...values.contacts,
                        [k]: e.target.value,
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <label>
              Территория
              <select
                value={values.area}
                onChange={(e) => field("area", e.target.value)}
              >
                <option value="">Выберите территорию</option>
                {directory.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            {submit("Сохранить контакты", "contacts", {
              contacts: values.contacts,
              area: values.area,
            })}
          </>
        ) : (
          <p>{c.contacts?.citizen}</p>
        )}
      </details>
      {admin && c.stage === "new" && (
        <section>
          <h2>Письма организациям</h2>
          <div className="mrk-cols">
            {["uk", "omsu"].map((k) => (
              <div key={k}>
                {editor(k, "Письмо в " + parties[k], "request")}
                <Files
                  files={values[k + "Files"]}
                  onError={fail}
                  onChange={(v) =>
                    set((p) => ({ ...p, [k + "Files"]: v, reviewed: false }))
                  }
                />
              </div>
            ))}
          </div>
          {check}
          {submit("Отправить в УК и ОМСУ", "dispatch", values)}
        </section>
      )}
      {admin && c.stage === "waiting" && (
        <section>
          <h2>Ответы организаций</h2>
          {["uk", "omsu"].map((p) => {
            const m = c.letters.find(
              (m) => m.kind === "request" && m.party === p,
            );
            return (
              <p key={p}>
                {parties[p]} ·{" "}
                {latestReply(c, p)
                  ? "Ответ получен"
                  : due.includes(p)
                    ? "Срок ответа истёк"
                    : m?.due
                      ? "Ждём до " + m.due.slice(0, 10)
                      : delivery[m?.delivery]}
              </p>
            );
          })}
        </section>
      )}
      {admin && ["waiting", "conflict"].includes(c.stage) && waitActions && (
        <section>
          <h2>Решение администратора</h2>
          {submit("Передать инспектору", "assign")}
          {c.stage === "conflict" && (
            <>
              <label>
                Основание решения
                <textarea
                  value={values.note}
                  onChange={(e) => field("note", e.target.value)}
                />
              </label>
              {submit("Подготовить ответ жителю", "decision", {
                note: values.note,
              })}
            </>
          )}
        </section>
      )}
      {mine && ["assigned", "repeat"].includes(c.stage) && (
        <section>
          <h2>
            {c.stage === "repeat" ? "Повторный выезд" : "Первичный выезд"}
          </h2>
          <label>
            Дата и время · Калининград
            <input
              type="datetime-local"
              value={values.start}
              onChange={(e) => field("start", e.target.value)}
            />
          </label>
          <div className="mrk-actions">
            <button
              onClick={async () => {
                try {
                  const s = demo
                    ? suggestSlot(c, visits, now)
                    : await smartSlot();
                  if (s) field("start", s);
                  else fail("Свободное время не найдено.");
                } catch (e) {
                  fail(e.message);
                }
              }}
            >
              Умное планирование
            </button>
            {submit("Назначить выезд", "plan", { start: values.start })}
          </div>
        </section>
      )}
      {mine && c.stage === "scheduled" && (
        <section>
          <h2>
            {last.repeat ? "Повторный осмотр" : "Выезд"} ·{" "}
            {last.start.replace("T", " ")}
          </h2>
          {!last.notice && (
            <details>
              <summary>Уведомить жителя о КНМ</summary>
              {editor("body", "Письмо жителю", "notice")}
              {submit("Отправить жителю", "notice", { body: values.body })}
            </details>
          )}
          <label>
            Результат осмотра
            <select
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
            >
              <option value="clear">
                {last.repeat ? "Нарушение устранено" : "Нарушение не выявлено"}
              </option>
              <option value={last.repeat ? "court" : "order"}>
                {last.repeat
                  ? "Не устранено · дальнейшее разбирательство"
                  : "Выдать предписание"}
              </option>
            </select>
          </label>
          <label>
            Заметка инспектора
            <textarea
              value={values.note}
              onChange={(e) => field("note", e.target.value)}
            />
          </label>
          {outcome === "order" && (
            <>
              <label>
                Срок устранения
                <input
                  type="date"
                  value={values.due}
                  onChange={(e) => field("due", e.target.value)}
                />
              </label>
              <label>
                Адресат
                <select
                  value={values.party}
                  onChange={(e) => field("party", e.target.value)}
                >
                  <option value="uk">УК</option>
                  <option value="omsu">ОМСУ</option>
                </select>
              </label>
              {editor("order", "Письмо с предписанием", "order")}
              <Files
                files={values.files}
                onError={fail}
                onChange={(v) =>
                  set((p) => ({ ...p, files: v, reviewed: false }))
                }
              />
              {check}
            </>
          )}
          {submit(
            outcome === "order"
              ? "Зафиксировать и отправить предписание"
              : "Зафиксировать результат",
            "finding",
            { ...values, result: outcome, body: values.order },
          )}
        </section>
      )}
      {admin && c.stage === "final" && (
        <section>
          <h2>Ответ жителю</h2>
          {editor("body", "Текст письма", "final")}
          {submit("Отправить ответ жителю", "final", { body: values.body })}
        </section>
      )}
      {c.letters.length > 0 && (
        <details
          className="mrk-panel"
          open={open}
          onToggle={(e) => setOpen(e.currentTarget.open)}
        >
          <summary>Переписка · {c.letters.length}</summary>
          {c.letters.map(letter)}
        </details>
      )}
      {demo && admin && c.stage === "waiting" && (
        <details className="mrk-panel">
          <summary>Демопочта · добавить ответ</summary>
          <label>
            Отправитель
            <select value={reply} onChange={(e) => setReply(e.target.value)}>
              <option value="uk">УК</option>
              <option value="omsu">ОМСУ</option>
            </select>
          </label>
          <label>
            Результат
            <select value={result} onChange={(e) => setResult(e.target.value)}>
              <option value="no">Не устранено</option>
              <option value="yes">Устранено</option>
            </select>
          </label>
          <label>
            Письмо
            <textarea
              value={replyBody}
              onChange={(e) => setReplyBody(e.target.value)}
            />
          </label>
          {submit("Получить учебный ответ", "received", {
            id: crypto.randomUUID(),
            party: reply,
            result,
            body:
              replyBody || (result === "yes" ? "Устранено" : "Не устранено"),
          })}
        </details>
      )}
      <details className="mrk-panel">
        <summary>История дела</summary>
        {c.events.map((e, i) => (
          <p key={i}>
            {new Date(e.time).toLocaleString("ru-RU", {
              timeZone: "Europe/Kaliningrad",
            })}{" "}
            · {e.message}
          </p>
        ))}
      </details>
    </div>
  );
}
