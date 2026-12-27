// AI writing help, against a fake Azure server and a stub database.
//   node --test test/writing.test.mjs
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("ts-node").register({ transpileOnly: true });
const express = require("express");
const jwt = require("jsonwebtoken");

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.CLERK_JWT_PUBLIC_KEY = publicKey.export({ type: "spki", format: "pem" });
const tokenFor = (sub) => jwt.sign({ sub }, privateKey, { algorithm: "RS256", expiresIn: "1h" });

const book = { id: "book-1", boothToken: "booth-1", projectName: "Gran 80th", eventType: "Birthday" };
const prisma = {
  loginUser: {
    findUnique: async ({ where }) =>
      where.id === book.id || where.boothToken === book.boothToken ? book : null,
  },
  memorySpace: {
    findFirst: async ({ where }) =>
      where.id === "space-1" && where.userId === "alice" ? { id: "space-1", title: "Beach house" } : null,
  },
};

const reply = (suggestions) => ({
  body: { choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ suggestions }) } }] },
});
let azure, api, azureUrl, base, seen, next;

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, "127.0.0.1", () => resolve(server));
  });

before(async () => {
  azure = await listen(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    seen.push({ url: req.url, key: req.headers["api-key"], body: JSON.parse(raw) });
    res.writeHead(next.status ?? 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(next.body));
  });
  azureUrl = `http://127.0.0.1:${azure.address().port}`;
  const app = express();
  app.use(express.json());
  app.use(require("../src/routes/writing.ts").createWritingRouter(prisma));
  api = await listen(app);
  base = `http://127.0.0.1:${api.address().port}/api/writing`;
});

after(() => {
  for (const server of [azure, api]) {
    server?.closeAllConnections();
    server?.close();
  }
});

beforeEach(() => {
  seen = [];
  next = reply(["One", "Two", "Three"]);
  process.env.AZURE_OPENAI_ENDPOINT = `${azureUrl}/`;
  process.env.AZURE_OPENAI_API_KEY = "secret-key";
  process.env.AZURE_OPENAI_DEPLOYMENT = "my-model";
});

let client = 0;
async function ask(json, { token, ip = `10.0.0.${++client}` } = {}) {
  const res = await fetch(base, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": ip,
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify({ maxLength: 140, ...json }),
  });
  return { status: res.status, data: await res.json() };
}
const caption = { task: "caption", about: "Cake on the beach", projectId: book.id };

test("stays off until every Azure setting is filled in", async () => {
  assert.deepEqual(await (await fetch(base)).json(), { available: true });
  for (const name of ["ENDPOINT", "API_KEY", "DEPLOYMENT"]) {
    const saved = process.env[`AZURE_OPENAI_${name}`];
    process.env[`AZURE_OPENAI_${name}`] = "";
    assert.deepEqual(await (await fetch(base)).json(), { available: false });
    assert.equal((await ask(caption)).status, 503);
    process.env[`AZURE_OPENAI_${name}`] = saved;
  }
  assert.equal(seen.length, 0);
});

test("captions, polish and notes reach Azure with the book's context", async () => {
  assert.deepEqual(await ask(caption), { status: 200, data: { suggestions: ["One", "Two", "Three"] } });
  assert.equal(seen[0].url, "/openai/v1/chat/completions");
  assert.equal(seen[0].key, "secret-key");
  assert.equal(seen[0].body.model, "my-model");
  const sent = JSON.parse(seen[0].body.messages[1].content);
  assert.equal(sent.whatIsInThePhoto, "Cake on the beach");
  assert.equal(sent.occasion, "Birthday");

  const polish = await ask({ task: "polish", text: "happy bday", boothToken: book.boothToken });
  assert.equal(polish.data.suggestions.length, 2);
  assert.equal((await ask({ task: "note", recipient: "Gran", projectId: book.id })).status, 200);
});

test("rejects bad input before spending anything", async () => {
  for (const bad of [
    { ...caption, task: "poem" },
    { ...caption, task: "constructor" },
    { ...caption, tone: "rude" },
    { ...caption, about: " " },
    { ...caption, about: "x".repeat(501) },
    { ...caption, about: { a: 1 } },
    { ...caption, maxLength: 1e9 },
    { ...caption, projectId: undefined },
    { ...caption, projectId: { not: "" } },
    { task: "polish", projectId: book.id },
    { task: "note", projectId: book.id },
  ]) {
    assert.equal((await ask(bad)).status, 400, JSON.stringify(bad).slice(0, 80));
  }
  assert.equal((await ask({ ...caption, projectId: "nope" })).status, 404);
  assert.equal(seen.length, 0);
});

test("spaces are only for their owner", async () => {
  const space = { task: "caption", about: "The porch", spaceId: "space-1" };
  assert.equal((await ask(space)).status, 401);
  assert.equal((await ask(space, { token: tokenFor("mallory") })).status, 404);
  assert.equal((await ask(space, { token: tokenFor("alice") })).status, 200);
  assert.equal(seen.length, 1);
});

test("suggestions always fit the field", async () => {
  next = reply(["word ".repeat(100), "  Short  ", "Short", ""]);
  const { suggestions } = (await ask(caption)).data;
  assert.equal(suggestions.length, 2);
  assert.ok(suggestions[0].length <= 140 && suggestions[0].endsWith("word…"));
  assert.equal(suggestions[1], "Short");
});

test("Azure failures become clear, safe messages", async () => {
  const error = (status, code) => ({ status, body: { error: { code, message: "internal detail" } } });
  for (const [response, status] of [
    [error(401, "bad_key"), 502],
    [error(429, "slow"), 429],
    [error(400, "content_filter"), 422],
    [{ body: { choices: [{ finish_reason: "length", message: { content: '{"sugg' } }] } }, 502],
    [reply([]), 502],
  ]) {
    next = response;
    const result = await ask(caption);
    assert.equal(result.status, status);
    assert.ok(!JSON.stringify(result.data).includes("internal detail"));
  }
});

test("one address cannot run up the bill", async () => {
  const statuses = [];
  for (let i = 0; i < 61; i++) statuses.push((await ask(caption, { ip: "9.9.9.9" })).status);
  assert.equal(statuses.filter((s) => s === 200).length, 60);
  assert.equal(statuses[60], 429);
});
