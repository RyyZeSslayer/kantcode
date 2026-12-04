import { workingDue, localInput } from "../serviceTimes.js";

export const parties = { uk: "УК", omsu: "ОМСУ", citizen: "Заявитель" };
export const stages = {
  new: "Подготовить письма",
  waiting: "Ждём ответы",
  conflict: "Ответы расходятся",
  assigned: "Назначить выезд",
  scheduled: "Выезд запланирован",
  repeat: "Назначить повторный выезд",
  final: "Ответить жителю",
  sending: "Ответ в отправке",
  closed: "Завершено",
  court: "Не устранено после предписания",
};
export const dateOf = (time) => localInput(time).slice(0, 10);
export function plusDays(date, days) {
  return new Date(Date.parse(date + "T00:00:00Z") + days * 86400000)
    .toISOString()
    .slice(0, 10);
}
function requireThat(condition, message) {
  if (!condition) throw Error(message);
}
export function createCase(row) {
  return {
    ...row,
    stage: "new",
    revision: 0,
    letters: [],
    visits: [],
    events: [],
    inspector: null,
    deadline: row.received ? plusDays(row.received, 30) : null,
  };
}
export function latestReply(c, party) {
  return c.letters
    .filter((m) => m.direction === "in" && m.party === party)
    .at(-1);
}
export function overdueParties(c, now) {
  return ["uk", "omsu"].filter(
    (p) =>
      !latestReply(c, p) &&
      c.letters.some(
        (m) => m.kind === "request" && m.party === p && m.due && m.due < now,
      ),
  );
}
export function status(c, now) {
  if (c.stage === "waiting") {
    if (overdueParties(c, now).length) return "Истёк срок ответа";
    if (["uk", "omsu"].every((p) => latestReply(c, p)?.result === "no"))
      return "Требуется инспектор";
    if (c.letters.some((m) => m.direction === "in" && !m.result))
      return "Уточнить ответ";
  }
  return stages[c.stage];
}
// Only a service category and a street/house reference may originate in an external draft.
function publicTopic(c) {
  const subject = (c.topic || "").toLowerCase();
  const categories = [
    [/освещ|фонар/, "Освещение"],
    [/кровл|крыш/, "Состояние кровли"],
    [/отоплен/, "Отопление"],
    [/водосток/, "Состояние водостока"],
    [/канализац/, "Канализация"],
    [/вод[а-яё]*\b|водоснабж|горячей вод/, "Водоснабжение"],
    [/мусор|свалк/, "Обращение с отходами"],
    [/двер/, "Состояние двери"],
    [/лифт/, "Работа лифта"],
    [/двор|благоустрой/, "Благоустройство"],
    [/сырость|протечк/, "Протечка"],
    [/дорог/, "Содержание дороги"],
  ];
  return (
    categories.find(([pattern]) => pattern.test(subject))?.[1] ||
    "Содержание территории или объекта ЖКХ"
  );
}
function publicAddress(c) {
  const address = (c.address || "")
    .split(
      /(?:,?\s+(?:кв(?:артира)?\.?|помещение|телефон|подъезд)\s*\d|[;\n@])/i,
    )[0]
    .trim();
  return /^(?:(?:ул(?:ица)?\.?|проспект|пр-т|пер(?:еулок)?\.?|набережная|шоссе|площадь)\s+)[а-яё .-]{2,65}(?:,?\s+(?:д(?:ом)?\.?\s*)?\d{1,4}[а-яё]?(?:[/-]\d{1,3})?)?$/iu.test(
    address,
  ) && !privateText(c, address)
    ? address
    : "";
}
export function template(c, kind) {
  const ref = `По обращению № ${c.id}`;
  if (kind === "request")
    return `${ref} просим проверить состояние объекта и сообщить, устранена ли проблема.\n\nТема: ${publicTopic(c)}.\nАдрес объекта: ${publicAddress(c) || "уточните адрес объекта"}.\n\nПросим ответить в течение трёх рабочих дней, сохранив тему письма. В первой строке укажите «Устранено» или «Не устранено», затем опишите результат.`;
  if (kind === "notice") {
    const v = c.visits.at(-1);
    return `${ref} запланировано контрольное (надзорное) мероприятие. Дата и время по Калининграду: ${v?.start.replace("T", " ")}. Адрес: ${c.address}.`;
  }
  if (kind === "order")
    return `${ref} при осмотре выявлено нарушение. Просим устранить его в срок, указанный в приложенном предписании, и сообщить об исполнении.`;
  return `${ref} сообщаем: ${c.finding || "УК и орган местного самоуправления сообщили об устранении проблемы."}`;
}
export function validSlot(c, start, visits, now) {
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(start) ||
    start <= localInput(now)
  )
    return false;
  const [day, hm] = start.split("T");
  const ms = Date.parse(start + ":00+02:00");
  if (!Number.isFinite(ms) || localInput(new Date(ms).toISOString()) !== start)
    return false;
  const prev = new Date(ms - 86400000).toISOString();
  const due = workingDue(prev, 1);
  if (
    !due ||
    dateOf(due) !== day ||
    hm < "09:00" ||
    hm > "16:30" ||
    (c.stage === "repeat" && day < c.orderDue)
  )
    return false;
  const daily = visits.filter(
    (v) => v.inspector === c.inspector && v.start.startsWith(day),
  );
  return (
    daily.length < 3 &&
    daily.every(
      (v) => Math.abs(Date.parse(v.start + ":00+02:00") - ms) >= 2 * 3600000,
    )
  );
}
export function suggestedSlots(c, visits, now) {
  const today = dateOf(now),
    first = c.stage === "repeat" && c.orderDue > today ? c.orderDue : today;
  const options = [];
  for (let i = 0; i < 60; i++) {
    const day = plusDays(first, i);
    for (const hm of ["09:00", "12:00", "15:00"]) {
      const start = day + "T" + hm;
      if (!validSlot(c, start, visits, now)) continue;
      const sameDay = visits.filter(
        (v) => v.inspector === c.inspector && v.start.startsWith(day),
      );
      const street = (address) =>
        String(address || "")
          .split(/,|\s+д\.?(?=\s|\d)|\s+\d/iu)[0]
          .toLowerCase()
          .trim();
      const sameStreet =
        c.address &&
        sameDay.some((v) => street(v.address) === street(c.address));
      const nearby = sameDay.some((v) => v.area === c.area);
      const late = c.deadline && day > c.deadline ? 1000 : 0;
      options.push({
        start,
        score:
          late +
          i * 2 +
          (sameDay.length >= 2 ? 4 : 0) -
          (sameStreet ? 5 : nearby ? 3 : 0),
      });
    }
    if (options.length && i >= 3) break;
  }
  return options
    .sort((a, b) => a.score - b.score || a.start.localeCompare(b.start))
    .slice(0, 6);
}
export function suggestSlot(c, visits, now) {
  return suggestedSlots(c, visits, now)[0]?.start || "";
}
export function assignee(area, directory, loads) {
  const home = directory.find((d) => d.id === area);
  if (!home?.inspector) return null;
  const own = loads[home.inspector] || 0;
  const neighbors = directory.filter(
    (d) =>
      home.neighbors?.includes(d.id) &&
      d.inspector &&
      d.inspector !== home.inspector,
  );
  neighbors.sort(
    (a, b) => (loads[a.inspector] || 0) - (loads[b.inspector] || 0),
  );
  const helper = neighbors[0],
    other = loads[helper?.inspector] || 0;
  return helper && own >= other + 2 && own / (own + other + 1) >= 0.6
    ? helper.inspector
    : home.inspector;
}
function text(value) {
  requireThat(
    typeof value === "string" && value.trim() && value.length <= 30000,
    "Проверьте текст письма или заметки.",
  );
  return value.trim();
}
export function privateText(c, body) {
  const words = (c.applicant || "")
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  return (
    words.some((w) => body.toLocaleLowerCase().includes(w)) ||
    /[\w.%+-]+@[\w.-]+\.[a-zа-я]{2,}|(?:\+7|\b8)[ ()\d-]{9,}\d|\b\d{3}-\d{3}-\d{3}\b/i.test(
      body,
    )
  );
}
export function applyAction(original, a, ctx) {
  const c = structuredClone(original),
    { role, login, now, directory = [], loads = {}, visits = [] } = ctx;
  const admin = role === "admin",
    inspector = role === "inspector" && c.inspector === login;
  const gate = (ok) =>
    requireThat(
      ok,
      "Действие недоступно для этой роли или этапа. Обновите дело.",
    );
  const log = (message) => c.events.push({ time: now, message, actor: login });
  function outgoing(kind, party, body, files = []) {
    const to = c.contacts?.[party];
    requireThat(
      typeof to === "string" &&
        /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(to),
      `Укажите электронную почту: ${parties[party]}.`,
    );
    body = text(body);
    requireThat(
      Array.isArray(files) && files.length <= 3,
      "Допустимо до трёх вложений.",
    );
    for (const f of files)
      requireThat(
        typeof f.name === "string" &&
          f.name.length <= 180 &&
          /^(image\/(png|jpeg)|application\/pdf)$/.test(f.type) &&
          typeof f.data === "string" &&
          f.data.length <= 2_800_000 &&
          /^[A-Za-z0-9+/]+={0,2}$/.test(f.data),
        "Используйте PNG, JPEG или PDF размером до 2 МБ.",
      );
    if (kind === "request")
      requireThat(
        !body.includes("уточните адрес объекта"),
        "Внесите в письмо проверенный адрес объекта.",
      );
    if (party !== "citizen")
      requireThat(
        a.reviewed &&
          !privateText(c, [body, ...files.map((f) => f.name)].join(" ")),
        "Проверьте обезличивание текста и каждого вложения.",
      );
    c.letters.push({
      id: ctx.uid(),
      direction: "out",
      kind,
      party,
      to,
      body,
      files,
      time: now,
      delivery: "queued",
    });
  }
  switch (a.type) {
    case "contacts":
      gate(admin);
      c.contacts = Object.fromEntries(
        Object.keys(parties).map((p) => [
          p,
          String(a.contacts?.[p] || "").trim(),
        ]),
      );
      requireThat(
        directory.some((d) => d.id === a.area),
        "Выберите территорию.",
      );
      c.area = a.area;
      log("Уточнены контакты и территория");
      break;
    case "dispatch":
      gate(admin && c.stage === "new");
      outgoing("request", "uk", a.uk, a.ukFiles);
      outgoing("request", "omsu", a.omsu, a.omsuFiles);
      c.stage = "waiting";
      log("Два письма поставлены в отправку");
      break;
    case "received": {
      gate(
        role === "mail" &&
          ["uk", "omsu"].includes(a.party) &&
          c.letters.some((m) => m.kind === "request" && m.party === a.party),
      );
      if (c.letters.some((m) => m.id === a.id)) return original;
      c.letters.push({
        id: a.id,
        direction: "in",
        party: a.party,
        body: text(a.body),
        files: a.files || [],
        time: now,
        result: a.result || null,
      });
      log(`Получено письмо: ${parties[a.party]}`);
      break;
    }
    case "classify": {
      gate(admin);
      const m = c.letters.find((m) => m.id === a.id && m.direction === "in");
      gate(m && ["yes", "no"].includes(a.result));
      m.result = a.result;
      log(`Уточнён результат ответа ${parties[m.party]}`);
      break;
    }
    case "assign": {
      gate(admin && ["waiting", "conflict"].includes(c.stage));
      gate(
        c.stage === "conflict" ||
          overdueParties(c, now).length ||
          ["uk", "omsu"].every((p) => latestReply(c, p)?.result === "no"),
      );
      if (
        c.inspector &&
        ["assigned", "scheduled", "repeat"].includes(c.heldStage)
      ) {
        c.stage = c.heldStage;
        delete c.heldStage;
        log("Администратор вернул дело назначенному инспектору");
        break;
      }
      const home = directory.find((d) => d.id === c.area)?.inspector;
      c.inspector = assignee(c.area, directory, loads);
      requireThat(
        c.inspector,
        "Для территории требуется подтверждённое назначение инспектора.",
      );
      c.homeInspector = home;
      c.stage = "assigned";
      log(
        home !== c.inspector
          ? "Назначена помощь соседнего участка"
          : "Дело передано участковому инспектору",
      );
      break;
    }
    case "decision":
      gate(admin && c.stage === "conflict");
      c.finding = text(a.note);
      c.stage = "final";
      log("Администратор принял решение по расхождению: " + c.finding);
      break;
    case "plan":
      gate(inspector && ["assigned", "repeat"].includes(c.stage));
      requireThat(
        validSlot(c, a.start, visits, now),
        "Время занято или вне рабочего графика.",
      );
      c.visits.push({
        start: a.start,
        inspector: login,
        area: c.area,
        repeat: c.stage === "repeat",
      });
      c.stage = "scheduled";
      log("Назначен выезд " + a.start.replace("T", " "));
      break;
    case "notice":
      gate(inspector && c.stage === "scheduled" && !c.visits.at(-1).notice);
      outgoing("notice", "citizen", a.body);
      c.visits.at(-1).notice = true;
      log("Подготовлено уведомление жителю о выезде");
      break;
    case "finding": {
      gate(
        inspector &&
          c.stage === "scheduled" &&
          c.visits.at(-1).start <= localInput(now),
      );
      const v = c.visits.at(-1);
      v.note = text(a.note);
      v.result = a.result;
      if (a.result === "clear") {
        c.finding =
          (v.repeat
            ? "Устранение нарушения подтверждено. "
            : "При осмотре нарушение не выявлено. ") + v.note;
        c.stage = "final";
      } else if (a.result === "order" && !v.repeat) {
        gate(["uk", "omsu"].includes(a.party));
        requireThat(
          /^\d{4}-\d{2}-\d{2}$/.test(a.due) &&
            a.due >= dateOf(now) &&
            a.files?.length,
          "Укажите срок и приложите предписание.",
        );
        outgoing("order", a.party, a.body, a.files);
        c.orderDue = a.due;
        c.stage = "repeat";
      } else if (a.result === "court" && v.repeat) {
        c.stage = "court";
        c.finding = v.note;
      } else gate(false);
      log("Зафиксирован результат выезда: " + v.note);
      break;
    }
    case "final":
      gate(admin && c.stage === "final");
      outgoing("final", "citizen", a.body);
      c.stage = "sending";
      log("Ответ жителю поставлен в отправку");
      break;
    case "delivery": {
      gate(role === "mail");
      const m = c.letters.find((m) => m.id === a.id && m.direction === "out");
      gate(m && ["queued", "processing"].includes(m.delivery));
      m.delivery = a.delivery;
      if (a.delivery === "sent") {
        m.sent = now;
        if (m.kind === "request") m.due = workingDue(now, 3);
        if (m.kind === "final" && c.stage === "sending") c.stage = "closed";
      }
      log(
        `${parties[m.party]}: ${a.delivery === "sent" ? "письмо принято почтовым сервером" : "доставка требует проверки"}`,
      );
      break;
    }
    case "reconcile": {
      gate(admin);
      const m = c.letters.find((m) => m.id === a.id && m.direction === "out");
      gate(
        m &&
          (m.delivery === "unknown" ||
            (m.delivery === "processing" &&
              Date.parse(now) - Date.parse(m.claimedAt || m.time) > 900000)),
      );
      gate(["sent", "failed"].includes(a.delivery));
      m.delivery = a.delivery;
      if (a.delivery === "sent") {
        m.sent = m.claimedAt || m.time;
        if (m.kind === "request") m.due = workingDue(m.sent, 3);
        if (m.kind === "final" && c.stage === "sending") c.stage = "closed";
      }
      log(
        "Администратор сверил письмо с почтовым журналом: " + parties[m.party],
      );
      break;
    }
    case "retry": {
      gate(admin);
      const m = c.letters.find((m) => m.id === a.id);
      gate(
        m &&
          m.delivery === "failed" &&
          (m.kind !== "final" || c.stage === "sending"),
      );
      m.delivery = "queued";
      log("Повторная отправка письма");
      break;
    }
    default:
      gate(false);
  }
  if (["received", "classify"].includes(a.type)) {
    const uk = latestReply(c, "uk"),
      omsu = latestReply(c, "omsu");
    if (uk?.result && omsu?.result && uk.result !== omsu.result) {
      if (c.stage !== "conflict") c.heldStage = c.stage;
      c.stage = "conflict";
      c.finding = null;
      for (const m of c.letters)
        if (m.kind === "final" && m.delivery === "queued")
          m.delivery = "cancelled";
      log("Ответы УК и ОМСУ расходятся. Требуется решение администратора.");
    } else if (
      ["waiting", "final", "sending"].includes(c.stage) &&
      !c.finding
    ) {
      if (uk?.result === "yes" && omsu?.result === "yes") {
        if (c.stage === "waiting") c.stage = "final";
      } else {
        c.stage = "waiting";
        for (const m of c.letters)
          if (m.kind === "final" && m.delivery === "queued")
            m.delivery = "cancelled";
      }
    }
  }
  c.revision++;
  return c;
}
export function summary(c) {
  const {
    id,
    topic,
    address,
    area,
    stage,
    deadline,
    received,
    inspector,
    homeInspector,
    visits,
    revision,
  } = c;
  return {
    id,
    topic,
    address,
    area,
    stage,
    deadline,
    received,
    inspector,
    homeInspector,
    visits,
    revision,
    letters: c.letters.map(
      ({ id, direction, party, result, kind, due, delivery }) => ({
        id,
        direction,
        party,
        result,
        kind,
        due,
        delivery,
      }),
    ),
  };
}
