// Introduction, timeline and highlights: the rules, and the endpoint against a
// fake Azure server and a stub database.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("ts-node").register({ transpileOnly: true });
const express = require("express");
const jwt = require("jsonwebtoken");
const { emptyMemoryPages, findQuote, memorySheets, parseMemoryPages } = require("../src/services/memoryPages.ts");
const { cleanHighlights, cleanMoments, datedMoments, pickHighlights, sentencesOf, starterIntroduction } = require("../src/services/memorySuggestions.ts");
const { generateBookHtml } = require("../src/services/generateBookHtml.ts");

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.CLERK_JWT_PUBLIC_KEY = publicKey.export({ type: "spki", format: "pem" });
const tokenFor = (sub) => jwt.sign({ sub }, privateKey, { algorithm: "RS256", expiresIn: "1h" });

const note = (id, message, contributorName = id) => ({ id, contributionId: id, contributorName, message, included: true });

test("quotes must be word for word", () => {
  const message = "I’ve always loved\nyour “famous” cakes. She said (maybe) $5!";
  assert.equal(findQuote(message, `I've always loved your "famous" cakes.`), "I’ve always loved your “famous” cakes.");
  assert.equal(findQuote(message, "She said (maybe) $5!"), "She said (maybe) $5!");
  for (const wrong of ["I've always hated your cakes", "I've always love", "", "   ", "cakes. She laughed"]) {
    assert.equal(findQuote(message, wrong), null, wrong);
  }
  assert.equal(findQuote("我永远记得那个夏天。谢谢你", "我永远记得"), "我永远记得");
  assert.equal(findQuote("a".repeat(5000), "a ".repeat(140)), null);
});

test("sentences keep every word", () => {
  const message = "We met in 1984. It cost 3.50 then! Really?\nDr Who... yes\n生日快乐。谢谢";
  const sentences = sentencesOf(message);
  assert.equal(sentences[0], "We met in 1984.");
  assert.ok(sentences.includes("It cost 3.50 then!"));
  assert.equal(sentences.join("").replace(/\s/g, ""), message.replace(/\s/g, ""));
  for (const sentence of sentences) assert.ok(findQuote(message, sentence), sentence);
});

test("without AI: years in order, one highlight per person, a neutral introduction", () => {
  const pages = [
    note("Bo", "We moved to Leeds in 1991. I will always love our long walks by the river."),
    note("Ann", "In 1984 we met at school. It cost $2000. Hi."),
  ];
  assert.deepEqual(datedMoments(pages).map((m) => m.when), ["1984", "1991"]);
  assert.ok(!datedMoments([note("x", "It cost $2000. Room 12345.")]).length);
  const quotes = pickHighlights(pages);
  assert.equal(quotes.length, 2);
  assert.equal(quotes[0].quote, "I will always love our long walks by the river.");
  const many = Array.from({ length: 9 }, (_, i) => note(`P${i}`, ""));
  assert.match(starterIntroduction({ projectName: "Gran at 80", occasion: "" }, many), /^“Gran at 80” brings .* P4 and 4 others\./);
  assert.match(starterIntroduction({ projectName: "x", occasion: "" }, [note("a", "", "Anonymous")]), /from family and friends\./);
});

test("AI cannot misquote anyone or make up a date", () => {
  const pages = [note("Ann", "We met in 1984 at school."), note("Bo", "You taught me to swim.")];
  const quotes = cleanHighlights({ highlights: [
    { note: 2, quote: "You taught me to swim." }, { note: 2, quote: "You taught me to swim." },
    { note: 1, quote: "You taught me to swim." }, { note: 2, quote: "You taught me to dance." }, { note: 9, quote: "x" }, null,
  ] }, pages);
  assert.deepEqual(quotes, [{ pageId: "Bo", quote: "You taught me to swim." }]);
  const moments = cleanMoments({ moments: [
    { note: 1, when: "1984", title: "First meeting", text: "Ann remembers meeting at school." },
    { note: 1, when: "1985", title: "Wedding", text: "" }, { note: 2, when: "1984", title: "Swimming", text: "" },
    { note: 1, when: "1984", title: "", text: "40 years ago" }, { note: 1, when: "", title: "x", text: "" }, 7,
  ] }, pages);
  assert.deepEqual(moments.map((m) => m.title), ["First meeting"]);
  for (const bad of [null, {}, { moments: 1, highlights: "x" }]) {
    assert.deepEqual(cleanMoments(bad, pages), []);
    assert.deepEqual(cleanHighlights(bad, pages), []);
  }
});

test("long lists continue on another page, and stale highlights disappear", () => {
  const saved = emptyMemoryPages();
  assert.deepEqual(memorySheets(null, []), { front: [], back: [] });
  assert.deepEqual(memorySheets(saved, []), { front: [], back: [] });
  saved.introduction.text = "Welcome";
  saved.timeline.moments = Array.from({ length: 30 }, (_, i) => ({ when: `${1980 + i}`, title: "T", text: "word ".repeat(40).trim() }));
  saved.highlights.quotes = [{ pageId: "a", quote: "Kept words" }, { pageId: "b", quote: "Left out" }, { pageId: "a", quote: "Edited away" }];
  const { front, back } = memorySheets(saved, [note("a", "Kept words here"), { ...note("b", "Left out"), included: false }]);
  assert.equal(front[0].kind, "introduction");
  assert.ok(front.length > 3);
  assert.equal(front.slice(1).flatMap((s) => s.moments).length, 30);
  assert.deepEqual(back.map((s) => s.quotes), [[{ quote: "Kept words", by: "a" }]]);
  saved.timeline.included = false;
  assert.equal(memorySheets(saved, []).front.length, 1);
});

test("the PDF puts the pages in place and escapes them", () => {
  const bad = "<img src=x onerror=1>";
  const html = generateBookHtml({
    projectName: "x", frontCover: null,
    contributions: [{ contributorName: "Sam", pages: [{ components: [{ type: "paragraph", value: "The note" }] }] }],
    memorySheets: {
      front: [{ kind: "introduction", title: bad, text: bad, size: 16 }, { kind: "timeline", title: "T", moments: [{ when: bad, title: bad, text: bad }] }],
      back: [{ kind: "highlights", title: "H", quotes: [{ quote: bad, by: bad }] }],
    },
  });
  assert.ok(!html.includes("<img src=x"));
  assert.ok(html.indexOf('class="moment"') < html.indexOf("The note") && html.indexOf("The note") < html.indexOf('class="highlight"'));
  assert.ok(html.indexOf('class="highlight"') < html.indexOf("The End"));
  assert.equal(html.match(/<div\b/g).length, html.match(/<\/div>/g).length);
});

test("saving is checked", () => {
  const notes = [note("a", "Real words")];
  const body = () => structuredClone(emptyMemoryPages());
  const ok = body();
  ok.timeline.moments = [{ when: " 1984 ", title: "Met\nup", text: "" }];
  ok.highlights.quotes = [{ pageId: "a", quote: "Real words" }, { pageId: "a", quote: "Fake words" }, { pageId: "z", quote: "Real words" }];
  const parsed = parseMemoryPages(ok, notes);
  assert.deepEqual(parsed.timeline.moments, [{ when: "1984", title: "Met up", text: "" }]);
  assert.deepEqual(parsed.highlights.quotes, [{ pageId: "a", quote: "Real words" }]);
  for (const spoil of [
    (b) => delete b.timeline, (b) => (b.introduction.text = "x".repeat(1201)), (b) => (b.introduction.text = "a\n".repeat(500)),
    (b) => (b.timeline.moments = [{ when: "", title: "x", text: "" }]), (b) => (b.timeline.moments = [{ when: "1984", title: "", text: "" }]),
    (b) => (b.timeline.moments = Array(31).fill({ when: "1", title: "x", text: "" })), (b) => (b.highlights.quotes = "x"), (b) => (b.highlights.title = 4),
  ]) {
    const b = body();
    spoil(b);
    assert.throws(() => parseMemoryPages(b, notes), (err) => err.status === 400);
  }
});

// ---- the endpoint

let azure, api, base, seen, next, saved;
const contribution = (id, value, priv = false) => ({
  id, signature: id, fromBooth: false,
  fillYourDetails: { first_name: id, relationship: "Friend", ExcludeFromOnlineVersion: priv },
  pages: [{ id: `page-${id}`, components: [{ type: "paragraph", value }] }],
});
const prisma = {
  loginUser: {
    findFirst: async ({ where }) => (where.id === "book" && where.userId === "alice" ? { id: "book" } : null),
    findUnique: async () => ({ projectName: "Gran 80", eventType: "Birthday", eventDescription: null, memoryPages: saved,
      bookPlan: [{ id: "page-Cy", layout: "classic", included: false }] }),
    update: async ({ data }) => { saved = data.memoryPages; },
  },
  contribution: { findMany: async () => [contribution("Ann", "We met in 1984 at school."), contribution("Secretive", "Hidden matter of 1999.", true), contribution("Cy", "Left out in 1970.")] },
};
const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler).listen(0, "127.0.0.1", () => resolve(server));
});
before(async () => {
  azure = await listen(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    seen.push(raw);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(next) } }] }));
  });
  const app = express();
  app.use(express.json());
  app.use(require("../src/routes/memoryPages.ts").createMemoryPagesRouter(prisma));
  api = await listen(app);
  base = `http://127.0.0.1:${api.address().port}/api/projects/book/memory-pages`;
});
after(() => {
  for (const server of [azure, api]) {
    server?.closeAllConnections();
    server?.close();
  }
});
beforeEach(() => {
  seen = [];
  saved = null;
  process.env.AZURE_OPENAI_ENDPOINT = `http://127.0.0.1:${azure.address().port}`;
  process.env.AZURE_OPENAI_API_KEY = "k";
  process.env.AZURE_OPENAI_DEPLOYMENT = "m";
});
async function call(method, path = "", body, user = "alice") {
  const res = await fetch(base + path, {
    method, headers: { "Content-Type": "application/json", ...(user && { Authorization: `Bearer ${tokenFor(user)}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

test("only the owner gets in; saving and reloading works", async () => {
  for (const [method, path] of [["GET", ""], ["PUT", ""], ["POST", "/suggest"]]) {
    assert.equal((await call(method, path, undefined, null)).status, 401);
    assert.equal((await call(method, path, undefined, "mallory")).status, 404);
  }
  const { data } = await call("GET");
  assert.deepEqual(data.notes.map((n) => n.contributorName).sort(), ["Ann", "Secretive"]);
  data.memoryPages.introduction.text = "Hello";
  assert.equal((await call("PUT", "", data.memoryPages)).status, 200);
  assert.equal((await call("GET")).data.memoryPages.introduction.text, "Hello");
  assert.equal((await call("PUT", "", {})).status, 400);
});

test("AI drafts are checked, save nothing, and never see private or left-out notes", async () => {
  next = { introduction: " Welcome. " };
  assert.equal((await call("POST", "/suggest", { part: "introduction", useAi: true })).data.text, "Welcome.");
  next = { moments: [{ note: 1, when: "1984", title: "Met", text: "" }, { note: 1, when: "1990", title: "Fake", text: "" }] };
  assert.equal((await call("POST", "/suggest", { part: "timeline", useAi: true })).data.moments.length, 1);
  next = { highlights: [{ note: 1, quote: "We met in 1984 at school." }, { note: 1, quote: "We never met." }] };
  assert.equal((await call("POST", "/suggest", { part: "highlights", useAi: true })).data.quotes.length, 1);
  assert.equal(seen.length, 3);
  for (const raw of seen) {
    assert.ok(raw.includes("We met in 1984"));
    for (const secret of ["Hidden matter", "Secretive", "Left out in"]) assert.ok(!raw.includes(secret), secret);
  }
  assert.equal(saved, null);
  assert.equal((await call("POST", "/suggest", { part: "other" })).status, 400);
});

test("drafts work while AI is off", async () => {
  delete process.env.AZURE_OPENAI_API_KEY;
  assert.equal((await call("GET")).data.aiAvailable, false);
  assert.equal((await call("POST", "/suggest", { part: "timeline", useAi: true })).status, 503);
  assert.deepEqual((await call("POST", "/suggest", { part: "timeline" })).data.moments.map((m) => m.when), ["1984"]);
  assert.match((await call("POST", "/suggest", { part: "introduction" })).data.text, /from Ann\./);
});
