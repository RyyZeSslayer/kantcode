import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { pool, transaction, detail, persist, mutate } from "./store.js";

const env = process.env,
  actor = { login: "Почта МРК", role: "mail" };
for (const key of [
  "MRK_SMTP_HOST",
  "MRK_IMAP_HOST",
  "MRK_MAIL_USER",
  "MRK_MAIL_PASSWORD",
  "MRK_FROM",
])
  if (!env[key]) throw Error("Требуется " + key);
const auth = { user: env.MRK_MAIL_USER, pass: env.MRK_MAIL_PASSWORD };
const transport = nodemailer.createTransport({
  host: env.MRK_SMTP_HOST,
  port: Number(env.MRK_SMTP_PORT || 465),
  secure: Number(env.MRK_SMTP_PORT || 465) === 465,
  requireTLS: true,
  auth,
  disableFileAccess: true,
  disableUrlAccess: true,
  connectionTimeout: 15000,
  socketTimeout: 30000,
});
async function sendNext() {
  // Commit a durable claim before SMTP. After a process crash ambiguous deliveries require human reconciliation.
  const job = await transaction(async (db) => {
    const [[r]] = await db.query(
      "SELECT appeal_id AS id FROM mrk_cases WHERE has_mail=1 ORDER BY appeal_id LIMIT 1",
    );
    if (!r) return null;
    const c = await detail(r.id, db),
      m = c.letters.find((m) => m.delivery === "queued");
    if (!m) return null;
    m.delivery = "processing";
    m.claimedAt = new Date().toISOString();
    c.revision++;
    await persist(db, c);
    return { caseId: c.id, m };
  });
  if (!job) return false;
  const { caseId, m } = job;
  let delivery = "sent";
  const tag = "[MRK-" + caseId + "-" + m.id + "]";
  try {
    await transport.sendMail({
      from: env.MRK_FROM,
      to: { address: m.to, name: "" },
      subject: tag + " Обращение № " + caseId,
      text: m.body,
      messageId: "<" + m.id + "@" + env.MRK_FROM.split("@").at(-1) + ">",
      attachments: m.files.map((f) => ({
        filename: f.name,
        content: Buffer.from(f.data, "base64"),
        contentType: f.type,
      })),
    });
  } catch (e) {
    delivery =
      e.responseCode >= 400 || ["EDNS", "EAUTH", "ECONNECTION"].includes(e.code)
        ? "failed"
        : "unknown";
  }
  await mutate(caseId, { type: "delivery", id: m.id, delivery }, actor);
  return true;
}
async function receive() {
  const imap = new ImapFlow({
    host: env.MRK_IMAP_HOST,
    port: Number(env.MRK_IMAP_PORT || 993),
    secure: true,
    auth,
    logger: false,
  });
  await imap.connect();
  try {
    await imap.mailboxOpen("INBOX");
    const ids = await imap.search(
      { seen: false, subject: "[MRK-" },
      { uid: true },
    );
    for (const uid of ids || []) {
      const meta = await imap.fetchOne(
        String(uid),
        { size: true },
        { uid: true },
      );
      if (!meta || meta.size > 15_000_000) continue;
      const msg = await imap.fetchOne(
        String(uid),
        { source: true },
        { uid: true },
      );
      if (!msg) continue;
      const mail = await simpleParser(msg.source, {
        skipHtmlToText: false,
        skipImageLinks: true,
      });
      const match = /\[MRK-(\d+)-([a-f0-9-]{36})\]/i.exec(mail.subject || "");
      if (!match) continue;
      const c = await detail(match[1]),
        m = c.letters.find((m) => m.kind === "request" && m.id === match[2]);
      if (
        !m ||
        mail.from?.value.length !== 1 ||
        mail.from.value[0].address?.toLowerCase() !== m.to.toLowerCase()
      )
        continue;
      const content = (
        mail.text ||
        "Ответ содержит вложение. Проверьте оригинал письма в почтовом ящике."
      )
        .trim()
        .slice(0, 30000);
      const first = content.split(/\r?\n/)[0].trim();
      const result = /^(не решено|не устранено|проблема не решена)[.!]?$/i.test(
        first,
      )
        ? "no"
        : /^(решено|устранено|проблема решена)[.!]?$/i.test(first)
          ? "yes"
          : null;
      await mutate(
        c.id,
        {
          type: "received",
          id: "imap-" + imap.mailbox.uidValidity + "-" + uid,
          party: m.party,
          body: content,
          result,
          files: (mail.attachments || [])
            .filter(
              (f) =>
                ["application/pdf", "image/jpeg", "image/png"].includes(
                  f.contentType,
                ) && f.size <= 2_000_000,
            )
            .slice(0, 3)
            .map((f) => ({
              name: f.filename || "Вложение",
              type: f.contentType,
              data: f.content.toString("base64"),
            })),
        },
        actor,
      );
      await imap.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
    }
  } finally {
    await imap.logout();
  }
}
do {
  try {
    while (await sendNext()) {}
  } catch {
    console.error("Не удалось обработать очередь исходящих.");
  }
  try {
    await receive();
  } catch {
    console.error("Не удалось завершить приём входящей почты.");
  }
  if (process.argv.includes("--once")) break;
  await new Promise((resolve) => setTimeout(resolve, 30000));
} while (true);
transport.close();
await pool.end();
