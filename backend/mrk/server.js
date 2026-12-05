import { transfer, assignmentHistory } from "./assignments.js";
import http from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { migrate, pool, directory, detail, lists, mutate } from "./store.js";
import { makeDraft, planSlot } from "./intelligence.js";

import { inspectorSession, inspectors, removeInspector, retiredInspector, saveInspector } from "./inspectors.js";

const accounts = JSON.parse(process.env.MRK_ACCOUNTS || "{}");
const allowed = new Set(
  (process.env.FRONTEND_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);
const fail = (status, message) => Object.assign(Error(message), { status });
async function session(req) {
  const match = /^Basic ([\w+/=]+)$/.exec(req.headers.authorization || "");
  const raw = match ? Buffer.from(match[1], "base64").toString("utf8") : "";
  const sep = raw.indexOf(":"),
    login = raw.slice(0, sep),
    secret = raw.slice(sep + 1);
  const account = Object.hasOwn(accounts, login) ? accounts[login] : null;
  if (!account && sep > 0) {
    const inspector = await inspectorSession(login, secret);
    if (inspector) return inspector;
  }
  const digest = (s) => createHash("sha256").update(s).digest();
  if (
    !account ||
    !["admin", "inspector"].includes(account.role) ||
    !account.secret ||
    account.secret.length < 8 ||
    !timingSafeEqual(digest(secret), digest(account.secret))
  )
    throw fail(401, "Проверьте рабочий логин и пароль.");
  if (account.role === "inspector" && await retiredInspector(login)) throw fail(401, "Проверьте рабочий логин и пароль.");
  return { login, role: account.role };
}
async function body(req) {
  let chunks = [],
    size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > 18_000_000) throw fail(413, "Вложения слишком велики.");
    chunks.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw fail(400, "Некорректный запрос.");
  }
}
const server = http.createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  function send(data) {
    res.end(JSON.stringify(data));
  }
  try {
    if (req.headers.origin && allowed.has(req.headers.origin)) {
      res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
      res.setHeader("Vary", "Origin");
    }
    if (req.method === "OPTIONS") {
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Authorization,Content-Type",
      );
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.writeHead(204);
      return res.end();
    }
    const url = new URL(req.url, "http://localhost"),
      path = url.pathname;
    if (path === "/api/mrk/territories" && req.method === "GET")
      return send(
        (await directory()).map(({ id, name, inspectorName }) => ({
          id,
          name,
          inspectorName,
        })),
      );
    const actor = await session(req);
    if (path === "/api/mrk/assignments" && req.method === "POST") {
      if (actor.role !== "admin") throw fail(403, "Только для администратора.");
      return send(await transfer(await body(req), accounts, actor));
    }
    if (path === "/api/mrk/inspectors") {
      if (actor.role !== "admin") throw fail(403, "Только для администратора.");
      if (req.method === "GET") return send({ people: await inspectors(accounts), directory: await directory() });
      if (req.method === "POST") {
        const input = await body(req);
        if (input.action === "remove") return send(await removeInspector(input.login, accounts, actor.login));
        return send(await saveInspector(input, accounts, actor.login));
      }
      throw fail(405, "Метод недоступен.");
    }
    if (path === "/api/mrk/cases" && req.method === "GET")
      return send({
        ...(await lists(actor, Number(url.searchParams.get("before")) || 0)),
        actor,
        assignmentHistory: await assignmentHistory(actor),
        directory: await directory(),
      });
    const match = /^\/api\/mrk\/cases\/(\d+)(\/draft|\/slot)?$/.exec(path);
    if (!match) throw fail(404, "Страница не найдена.");
    const id = match[1],
      c = await detail(id);
    if (actor.role === "inspector" && actor.login !== c.inspector)
      throw fail(404, "Дело не найдено.");
    if (req.method === "GET" && !match[2]) return send(c);
    if (req.method !== "POST") throw fail(405, "Метод недоступен.");
    const data = await body(req);
    if (match[2] === "/draft") return send(await makeDraft(c, data.kind));
    if (match[2] === "/slot") {
      if (actor.role !== "inspector") throw fail(403, "Только для инспектора");
      return send(
        await planSlot(
          c,
          (await lists(actor)).visits,
          new Date().toISOString(),
        ),
      );
    }
    if (
      ["received", "delivery"].includes(data.type) ||
      !Number.isInteger(data.revision)
    )
      throw fail(400, "Недопустимая операция.");
    return send(await mutate(id, data, actor, data.revision));
  } catch (e) {
    const dbError = e.sqlState || e.code;
    res.statusCode = e.status || (dbError ? 503 : 400);
    send({ error: dbError ? "Сервис временно недоступен." : e.message });
  }
});
if (process.argv.includes("--migrate")) {
  await migrate();
  await pool.end();
} else server.listen(Number(process.env.MRK_PORT || 8011), "127.0.0.1");
