// Arranging the book: layouts, suggestions, and the AI request against a fake
// Azure server and a stub database.
//   node --test test/book-plan.test.mjs
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.USE_LOCAL_FILE_STORAGE = "true";
require("ts-node").register({ transpileOnly: true });
const express = require("express");
const jwt = require("jsonwebtoken");
const sharp = require("sharp");
const { layoutsFor, PAGE_WIDTH, PAGE_HEIGHT } = require("../src/services/bookLayouts.ts");
const { applyPlan, cleanPlan } = require("../src/services/bookPlan.ts");
const { cleanSuggestion, quickPlan } = require("../src/services/bookSuggestions.ts");
const { generateBookHtml } = require("../src/services/generateBookHtml.ts");

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.CLERK_JWT_PUBLIC_KEY = publicKey.export({ type: "spki", format: "pem" });
const tokenFor = (sub) => jwt.sign({ sub }, privateKey, { algorithm: "RS256", expiresIn: "1h" });

const photo = (url = "https://x.test/a.jpg") => ({ type: "photo", imageUrl: url, size: { width: 300, height: 200 } });
const words = (value) => ({ type: "paragraph", value, size: {} });
const rulePage = (id, contributionId, photoCount, message = "") => {
  const photos = Array.from({ length: photoCount }, () => photo());
  return { id, contributionId, photos, message, layouts: layoutsFor({ photos, message }) };
};

test("every layout stays on the page, without overlaps, and is offered only if the words fit", () => {
  const messages = ["", "Hi", "Word ".repeat(100), "W".repeat(507), "生日快乐".repeat(125), "Line\n".repeat(60)];
  for (let count = 0; count <= 6; count++) {
    for (const message of messages) {
      const layouts = layoutsFor({ photos: Array.from({ length: count }, () => photo()), message });
      assert.ok(layouts.classic);
      for (const [id, { photos, text }] of Object.entries(layouts)) {
        if (id === "classic") continue;
        assert.equal(photos.length, count);
        assert.equal(!!text, !!message, `${id} keeps the message`);
        const boxes = text ? [...photos, text] : photos;
        for (const [i, a] of boxes.entries()) {
          assert.ok(a.x >= 0 && a.y >= 0 && a.w > 0 && a.h > 0, id);
          assert.ok(a.x + a.w <= PAGE_WIDTH + 0.01 && a.y + a.h <= PAGE_HEIGHT + 0.01, `${id} ${count}`);
          for (const b of boxes.slice(i + 1)) {
            const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
            assert.ok(apart, `${id} with ${count} photos overlaps`);
          }
        }
      }
    }
  }
});

test("a saved plan sets the order; new pages go last; bad entries are ignored", () => {
  const plan = cleanPlan([
    { id: "c", layout: "grid", included: true },
    { id: "a", layout: "<script>", included: false },
    { id: "c", layout: "quote" },
    { id: "deleted" },
    null,
    { id: 4 },
  ]);
  const pages = applyPlan([{ id: "a" }, { id: "b" }, { id: "c" }], plan);
  assert.deepEqual(pages, [
    { id: "c", layout: "grid", included: true },
    { id: "a", layout: "classic", included: false },
    { id: "b", layout: "classic", included: true },
  ]);
  assert.deepEqual(cleanPlan(null), []);
});

test("quick arrange uses every page once and keeps each person's pages together", () => {
  const pages = [
    rulePage("note1", "A", 0, "Short note"),
    rulePage("note2", "B", 0, "Another"),
    rulePage("pic1", "C", 2),
    rulePage("pic2", "C", 1),
    rulePage("open", "D", 1, "Welcome!"),
    rulePage("long", "E", 0, "Dear Gran. ".repeat(30)),
    rulePage("pic3", "F", 3),
    rulePage("pic4", "G", 4),
  ];
  const plan = quickPlan(pages);
  const order = plan.map((p) => p.id);
  assert.deepEqual([...order].sort(), pages.map((p) => p.id).sort());
  assert.equal(order[0], "open");
  assert.equal(order.at(-1), "long");
  assert.equal(order.indexOf("pic2"), order.indexOf("pic1") + 1);
  assert.ok(Math.abs(order.indexOf("note1") - order.indexOf("note2")) > 1, "notes are spread out");
  for (const { id, layout } of plan) assert.ok(pages.find((p) => p.id === id).layouts[layout]);
  for (let n = 0; n < 12; n++) {
    const some = Array.from({ length: n }, (_, i) => rulePage(`p${i}`, `c${i}`, (i * 7) % 3, i % 2 ? "Hi" : ""));
    assert.equal(new Set(quickPlan(some).map((p) => p.id)).size, n);
  }
});

test("whatever the model answers, no page is lost, repeated or given an impossible layout", () => {
  const pages = [rulePage("a", "A", 0, "Hi"), rulePage("b", "B", 2), rulePage("c", "C", 1, "Yo")];
  const ids = (answer) => cleanSuggestion(answer, pages).map((p) => p.id);
  assert.deepEqual(ids({ pages: [{ page: 3 }, { page: 3 }, { page: 9 }, { page: "1" }, null] }).sort(), ["a", "b", "c"]);
  for (const bad of [null, {}, { pages: "x" }]) assert.deepEqual(ids(bad), ["a", "b", "c"]);
  const [first] = cleanSuggestion({ pages: [{ page: 1, layout: "grid", reason: "  So\nwarm " }] }, pages);
  assert.deepEqual(first, { id: "a", layout: "quote", reason: "So warm" });
});

test("the PDF draws the chosen layout and escapes its words", () => {
  const message = `<img src=x onerror=alert(1)> "hi"`;
  const { photos, layouts } = rulePage("a", "A", 2, message);
  const html = generateBookHtml({
    projectName: "x",
    frontCover: null,
    contributions: [{
      contributorName: "Sam",
      pages: [{ components: [...photos, words(message)], message, arrangement: layouts.grid }],
    }],
  });
  assert.ok(!html.includes("<img src=x"));
  assert.ok(html.includes("&lt;img src=x"));
  assert.equal(html.match(/alt="Contribution photo"/g).length, 2);
  assert.equal(html.match(/<div\b/g).length, html.match(/<\/div>/g).length);
});

// ---- the endpoint

const KEY = `${crypto.randomUUID()}.jpg`;
let azure, api, base, seen, next, saved;
const contribution = (id, fields, components) => ({
  id, signature: id, fromBooth: false, fillYourDetails: null, ...fields,
  pages: [{ id: `page-${id}`, components }],
});
const contributions = [
  contribution("one", {}, [photo(`http://localhost/uploads/${KEY}`), words("Happy birthday Gran")]),
  contribution("two", { fillYourDetails: { first_name: "Secretive", relationship: "Family", ExcludeFromOnlineVersion: true } },
    [photo(`http://localhost/uploads/${KEY}`), words("A private matter")]),
  contribution("three", {}, [photo("http://169.254.169.254/latest/meta-data"), words("Left out words")]),
  contribution("blank", {}, [words(" ")]),
];
const prisma = {
  loginUser: {
    findFirst: async ({ where }) => (where.id === "book" && where.userId === "alice" ? { id: "book" } : null),
    findUnique: async () => ({ projectName: "Gran 80", eventType: "Birthday", eventDescription: null, bookPlan: saved }),
    update: async ({ data }) => { saved = Array.isArray(data.bookPlan) ? data.bookPlan : null; },
  },
  contribution: { findMany: async () => contributions },
};
const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, "127.0.0.1", () => resolve(server));
  });

before(async () => {
  await mkdir("uploads", { recursive: true });
  await writeFile(`uploads/${KEY}`, await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "red" } })
    .withExif({ IFD0: { Copyright: "secret-place" } }).jpeg().toBuffer());
  azure = await listen(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    seen.push(JSON.parse(raw));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(next) } }] }));
  });
  const app = express();
  app.use(express.json());
  app.use(require("../src/routes/bookPlan.ts").createBookPlanRouter(prisma));
  api = await listen(app);
  base = `http://127.0.0.1:${api.address().port}/api/projects/book/book-plan`;
});
after(async () => {
  await rm(`uploads/${KEY}`, { force: true });
  for (const server of [azure, api]) {
    server?.closeAllConnections();
    server?.close();
  }
});
beforeEach(() => {
  seen = [];
  saved = null;
  next = { pages: [] };
  process.env.AZURE_OPENAI_ENDPOINT = `http://127.0.0.1:${azure.address().port}`;
  process.env.AZURE_OPENAI_API_KEY = "k";
  process.env.AZURE_OPENAI_DEPLOYMENT = "m";
});

async function call(method, path = "", body, user = "alice") {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(user && { Authorization: `Bearer ${tokenFor(user)}` }) },
    body: body && JSON.stringify(body),
  });
  const raw = await res.text();
  return { status: res.status, data: raw ? JSON.parse(raw) : null };
}

test("only the owner can see, change or get suggestions for a book", async () => {
  for (const [method, path] of [["GET", ""], ["PUT", ""], ["DELETE", ""], ["POST", "/suggest"]]) {
    assert.equal((await call(method, path, undefined, null)).status, 401);
    assert.equal((await call(method, path, undefined, "mallory")).status, 404);
  }
});

test("save, reload and reset an arrangement", async () => {
  const start = (await call("GET")).data;
  assert.equal(start.isArranged, false);
  assert.deepEqual(start.pages.map((p) => p.id), ["page-one", "page-two", "page-three"], "blank pages are not listed");
  const pages = [
    { id: "page-three", layout: "side", included: true },
    { id: "page-one", layout: "quote", included: false }, // Not possible with a photo
    { id: "someone-elses-page", layout: "classic", included: true },
  ];
  assert.equal((await call("PUT", "", { pages })).status, 204);
  assert.ok(!JSON.stringify(saved).includes("someone-elses-page"));
  const { data } = await call("GET");
  assert.equal(data.isArranged, true);
  assert.deepEqual(data.pages.map((p) => [p.id, p.layout, p.included]), [
    ["page-three", "side", true], ["page-one", "classic", false], ["page-two", "classic", true],
  ]);
  assert.equal((await call("PUT", "", {})).status, 400);
  assert.equal((await call("DELETE")).status, 204);
  assert.equal((await call("GET")).data.isArranged, false);
});

test("quick arrange works without AI; AI says when it is off", async () => {
  delete process.env.AZURE_OPENAI_API_KEY;
  assert.equal((await call("GET")).data.aiAvailable, false);
  assert.equal((await call("POST", "/suggest", { useAi: true })).status, 503);
  const quick = await call("POST", "/suggest", { useAi: false });
  assert.equal(quick.data.pages.length, 3);
  assert.equal(saved, null, "a suggestion saves nothing");
  assert.equal((await call("POST", "/suggest", { hidden: ["page-one", "page-two"] })).status, 400);
});

test("AI gets small photo copies, but not private or left-out content", async () => {
  next = { pages: [{ page: 2, layout: "side", reason: "A calm start" }, { page: 1, layout: "feature", reason: "Joyful" }] };
  const { status, data } = await call("POST", "/suggest", { useAi: true, hidden: ["page-three"] });
  assert.equal(status, 200);
  assert.deepEqual(data.pages.map((p) => [p.id, p.layout, p.reason]), [
    ["page-two", "side", "A calm start"], ["page-one", "feature", "Joyful"],
  ]);
  const sent = JSON.stringify(seen[0]);
  assert.ok(sent.includes("Happy birthday Gran"));
  for (const secret of ["A private matter", "Secretive", "Left out words", "169.254"]) assert.ok(!sent.includes(secret), secret);
  const images = seen[0].messages[1].content.filter((part) => part.type === "image_url");
  assert.equal(images.length, 1);
  const copy = Buffer.from(images[0].image_url.url.split(",")[1], "base64");
  const meta = await sharp(copy).metadata();
  assert.deepEqual([meta.width, meta.height, meta.exif], [384, 192, undefined]);
});

test("photo links that are not ours are never fetched", async () => {
  const { status } = await call("POST", "/suggest", { useAi: true });
  assert.equal(status, 200);
  assert.equal(seen[0].messages[1].content.filter((part) => part.type === "image_url").length, 1);
});
