import { template, suggestedSlots } from "../../src/mrk/workflow.js";

async function generate(instruction, facts) {
  if (
    !process.env.MRK_AI_URL ||
    !process.env.MRK_AI_KEY ||
    !process.env.MRK_AI_MODEL
  )
    return null;
  try {
    const url = new URL(process.env.MRK_AI_URL);
    if (url.protocol !== "https:") return null;
    const res = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(9000),
      headers: {
        Authorization: "Bearer " + process.env.MRK_AI_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.MRK_AI_MODEL,
        messages: [
          { role: "system", content: instruction },
          { role: "user", content: JSON.stringify(facts) },
        ],
      }),
    });
    if (!res.ok) return null;
    const value = (await res.json()).choices?.[0]?.message?.content;
    return typeof value === "string" ? value.trim() : null;
  } catch {
    return null;
  }
}
export async function makeDraft(c, kind) {
  const base = template(c, kind);
  const event = {
    request:
      "Запрос в организацию. Просить проверить объект и ответить за три рабочих дня.",
    notice: "Сообщение о планируемом осмотре.",
    order: "Сопроводительное письмо к выданному предписанию.",
    final: "Ответ жителю о рассмотрении его обращения.",
  }[kind];
  if (!event) throw Error("Неизвестный шаблон.");
  // The model receives only a controlled event and role; case facts are inserted locally.
  const intro = await generate(
    "Подготовь одно краткое вводное предложение для официального письма на русском. Не добавляй имена, сроки, решения, адреса, номера, приветствия или подпись.",
    { event },
  );
  return {
    body: intro ? intro.slice(0, 500) + "\n\n" + base : base,
    generated: !!intro,
  };
}
export async function planSlot(c, visits, now) {
  const options = suggestedSlots(c, visits, now);
  if (!options.length) return { start: "" };
  const context = options.map((o) => ({
    start: o.start,
    score: o.score,
    sameArea: visits.some(
      (v) => v.area === c.area && v.start.slice(0, 10) === o.start.slice(0, 10),
    ),
  }));
  const pick = await generate(
    "Выбери одно доступное время для инспектора. Предпочитай меньшую оценку нагрузки, ближайший день и выезды на том же участке. Верни только значение start.",
    context,
  );
  return {
    start: options.find((o) => o.start === pick)?.start || options[0].start,
  };
}
