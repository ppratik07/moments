// Photo sorting: the endpoint against a fake Azure server, and the browser's
// sorting logic. Needs no database.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("ts-node").register({ transpileOnly: true, compilerOptions: { module: "commonjs" } });
const express = require("express");
const { createPhotoSortRouter } = require("../src/routes/photoSort.ts");
const { cleanScenes } = require("../src/services/photoScenes.ts");
const logic = require("../../moments/lib/photos/group.ts");
const { exifDate } = require("../../moments/lib/photos/exif.ts");

const AZURE = ["AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_DEPLOYMENT"];
const servers = [];
const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, "127.0.0.1", () => {
      resolve(`http://127.0.0.1:${server.address().port}`);
    });
    servers.push(server);
  });

let base;
let azure;
let requests = [];
let reply;

before(async () => {
  azure = await listen(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    requests.push({ url: req.url, key: req.headers["api-key"], body: JSON.parse(body) });
    const { status = 200, json } = reply;
    res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(json));
  });
  const app = express();
  app.use(express.json());
  app.use(
    createPhotoSortRouter({
      loginUser: { findUnique: async ({ where }) => (where.id.startsWith("book") ? { id: where.id } : null) },
    })
  );
  base = await listen(app);
});

beforeEach(() => {
  requests = [];
  Object.assign(process.env, {
    AZURE_OPENAI_ENDPOINT: azure + "/",
    AZURE_OPENAI_API_KEY: "test-key",
    AZURE_OPENAI_DEPLOYMENT: "vision",
  });
});

after(() => {
  AZURE.forEach((name) => delete process.env[name]);
  servers.forEach((server) => {
    server.closeAllConnections();
    server.close();
  });
});

const answer = (scenes) => ({
  json: { choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ scenes }) } }] },
});
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

let person = 0;
async function sort(photos, { book = "book", ip = `10.0.0.${++person}` } = {}) {
  const body = new FormData();
  for (const photo of photos) body.append("photos", new Blob([photo]), "photo.jpg");
  const res = await fetch(`${base}/api/projects/${book}/photo-sort`, {
    method: "POST",
    body,
    headers: { "X-Forwarded-For": ip },
  });
  return { status: res.status, data: await res.json() };
}

test("scene sorting is off while any Azure setting is empty", async () => {
  const available = async () => (await (await fetch(`${base}/api/photo-sort`)).json()).available;
  assert.equal(await available(), true);
  for (const name of AZURE) {
    const value = process.env[name];
    process.env[name] = "";
    assert.equal(await available(), false);
    assert.equal((await sort([JPEG, JPEG])).status, 503);
    process.env[name] = value;
  }
  assert.equal(requests.length, 0);
});

test("photos are sent inline and come back sorted", async () => {
  const scenes = [{ name: "Beach walk", pages: [{ photos: [3, 1], reason: "Same light." }] }, { name: "Cake", pages: [{ photos: [2], reason: "" }] }];
  reply = answer(scenes);
  const { status, data } = await sort([JPEG, JPEG, JPEG]);
  assert.equal(status, 200);
  assert.deepEqual(data.scenes, scenes);

  const [{ url, key, body }] = requests;
  assert.equal(url, "/openai/v1/chat/completions");
  assert.equal(key, "test-key");
  assert.equal(body.model, "vision");
  const images = body.messages[1].content.filter((part) => part.type === "image_url");
  assert.equal(images.length, 3);
  assert.equal(images[0].image_url.url, `data:image/jpeg;base64,${JPEG.toString("base64")}`);
});

test("every photo ends up on exactly one page, whatever the model answers", () => {
  const messy = {
    scenes: [
      { name: " A \n b ", pages: [{ photos: [1, 1, 2, 99, 0, "3", 4, 5, 6, 7], reason: 5 }] },
      { name: "", pages: [{ photos: [2, 8], reason: "x".repeat(500) }, null] },
      null,
    ],
  };
  const scenes = cleanScenes(messy, 10);
  assert.deepEqual(scenes.map((s) => s.name), ["A b", "Photos", "Other photos"]);
  const pages = scenes.flatMap((s) => s.pages);
  assert.ok(pages.every((p) => p.photos.length >= 1 && p.photos.length <= 4 && p.reason.length <= 200));
  assert.deepEqual(pages.flatMap((p) => p.photos).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  for (const nonsense of [null, {}, { scenes: "no" }, { scenes: [{ pages: 3 }] }]) {
    assert.equal(cleanScenes(nonsense, 5).flatMap((s) => s.pages.flatMap((p) => p.photos)).length, 5);
  }
});

test("bad requests are refused before reaching Azure", async () => {
  assert.equal((await sort([JPEG, JPEG], { book: "nope" })).status, 404);
  assert.equal((await sort([JPEG])).status, 400);
  assert.equal((await sort(Array(41).fill(JPEG))).status, 400);
  assert.equal((await sort([JPEG, Buffer.from("<svg onload=alert(1)>")])).status, 415);
  assert.equal((await sort([JPEG, Buffer.concat([JPEG, Buffer.alloc(100 * 1024)])])).status, 413);
  assert.equal((await sort([JPEG, Buffer.alloc(6 * 1024 * 1024)])).status, 413);
  const json = await fetch(`${base}/api/projects/book/photo-sort`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(json.status, 400);
  assert.equal(requests.length, 0);
});

test("Azure problems become readable errors", async () => {
  reply = { status: 500, json: { error: { code: "oops", message: "secret detail" } } };
  const failed = await sort([JPEG, JPEG]);
  assert.equal(failed.status, 502);
  assert.ok(!failed.data.error.includes("secret"));
  reply = { status: 400, json: { error: { code: "content_filter" } } };
  assert.equal((await sort([JPEG, JPEG])).status, 422);
  reply = { json: { choices: [{ finish_reason: "length", message: { content: '{"scenes": [' } }] } };
  assert.equal((await sort([JPEG, JPEG])).status, 502);
});

test("use is limited per person and per book", async () => {
  reply = answer([]);
  for (let i = 0; i < 20; i++) assert.equal((await sort([JPEG, JPEG], { book: "book-a", ip: "1.1.1.1" })).status, 200);
  assert.equal((await sort([JPEG, JPEG], { book: "book-a", ip: "1.1.1.1" })).status, 429);
  for (let i = 0; i < 80; i++) assert.equal((await sort([JPEG, JPEG], { book: "book-a" })).status, 200);
  assert.equal((await sort([JPEG, JPEG], { book: "book-a" })).status, 429);
  assert.equal((await sort([JPEG, JPEG], { book: "book-b" })).status, 200);
});

const photo = (id, more = {}) => ({
  id,
  takenAt: new Date(2025, 6, 1, 12),
  look: "0".repeat(32),
  color: [100, 100, 100],
  fingerprint: null,
  pixels: 100,
  ...more,
});

test("dates: one group per day, in order, split evenly", () => {
  const day = (d, h) => new Date(2025, 6, d, h);
  const photos = [
    photo("late", { takenAt: day(2, 9) }),
    ...[5, 4, 3, 2, 1].map((h) => photo(`h${h}`, { takenAt: day(1, h) })),
  ];
  const pages = logic.planByDate(photos);
  assert.deepEqual(pages.map((p) => p.photoIds), [["h1", "h2", "h3"], ["h4", "h5"], ["late"]]);
  assert.equal(pages[0].title, pages[1].title);
  assert.notEqual(pages[1].title, pages[2].title);
});

test("duplicates: exact and near copies are flagged, the largest is the original", () => {
  const f = "f".repeat(32);
  const found = logic.findDuplicates([
    photo("small", { look: "7" + "0".repeat(31), pixels: 50 }),
    photo("large", { pixels: 500 }),
    photo("different", { look: f }),
    photo("recoloured", { color: [200, 100, 100] }),
    photo("x1", { fingerprint: "same", look: "3".repeat(32), color: [0, 0, 0] }),
    photo("x2", { fingerprint: "same", look: "3".repeat(32), color: [0, 0, 0] }),
  ]);
  assert.deepEqual([...found].sort(), [["small", "large"], ["x2", "x1"]]);
});

test("moving photos never loses one or overfills a page", () => {
  const a = logic.newPage("A", ["1", "2", "3", "4"]);
  const b = logic.newPage("B", ["5"]);
  assert.deepEqual(logic.movePhoto([a, b], "5", a.id), [a, b]);
  assert.deepEqual(logic.movePhoto([a, b], "1", b.id).map((p) => p.photoIds), [["2", "3", "4"], ["5", "1"]]);
  assert.deepEqual(logic.movePhoto([a, b], "5", "out").map((p) => p.id), [a.id]);
  assert.deepEqual(logic.movePhoto([a, b], "1", "new").map((p) => p.photoIds), [["2", "3", "4"], ["5"], ["1"]]);
});

test("every page size has a layout with that many photo slots", () => {
  const { availableLayouts } = require("../../moments/components/contribute/availableLayouts.ts");
  for (const withMessage of [true, false]) {
    for (let n = 1; n <= logic.MAX_PER_PAGE; n++) {
      const layout = availableLayouts[logic.layoutIndexFor(availableLayouts, n, withMessage)];
      assert.equal(layout.components.filter((c) => c.type === "photo").length, n);
    }
  }
});

function jpegTaken(date, little) {
  const b = Buffer.alloc(80);
  const u16 = (v, at) => (little ? b.writeUInt16LE(v, at) : b.writeUInt16BE(v, at));
  const u32 = (v, at) => (little ? b.writeUInt32LE(v, at) : b.writeUInt32BE(v, at));
  b.write(little ? "II" : "MM", 0, "latin1");
  u16(42, 2);
  u32(8, 4);
  u16(1, 8); // Main directory: a pointer to the EXIF directory
  u16(0x8769, 10); u16(4, 12); u32(1, 14); u32(26, 18);
  u16(1, 26); // EXIF directory: DateTimeOriginal
  u16(0x9003, 28); u16(2, 30); u32(20, 32); u32(44, 36);
  b.write(date + "\0", 44, "latin1");
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xe1, 0, 88]);
  const file = Buffer.concat([head, Buffer.from("Exif\0\0", "latin1"), b]);
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
}

test("EXIF dates are read in both byte orders; damaged files give null", () => {
  for (const little of [true, false]) {
    const file = jpegTaken("2024:02:29 18:30:05", little);
    assert.equal(exifDate(file)?.getTime(), new Date(2024, 1, 29, 18, 30, 5).getTime());
    assert.equal(exifDate(file.slice(0, 60)), null);
    assert.equal(exifDate(jpegTaken("0000:00:00 00:00:00", little)), null);
  }
  assert.equal(exifDate(new ArrayBuffer(0)), null);
  assert.equal(exifDate(new TextEncoder().encode("not a photo").buffer), null);
});
