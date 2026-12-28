// End-to-end API tests: boots the real server against a disposable database.
//   TEST_DATABASE_URL=postgresql://... npm test
// The database is migrated and written to, so never point this at real data.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import crypto from "node:crypto";

const require = createRequire(import.meta.url);
const jwt = require("jsonwebtoken");

const DATABASE_URL = process.env.TEST_DATABASE_URL;
if (!DATABASE_URL) throw new Error("Set TEST_DATABASE_URL to a disposable database");

const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const tokenFor = (sub) => jwt.sign({ sub }, privateKey, { algorithm: "RS256", expiresIn: "1h" });
const alice = tokenFor(`alice-${Date.now()}`);
const mallory = tokenFor("mallory");

const env = {
  ...process.env,
  PORT: String(PORT),
  DATABASE_URL,
  FRONTEND_URL: "http://localhost:3000",
  CLERK_JWT_PUBLIC_KEY: publicKey.export({ type: "spki", format: "pem" }),
  NODE_ENV: "test",
  USE_LOCAL_FILE_STORAGE: "true",
  R2_PUBLIC_URL: `${BASE}/uploads`,
  RAZORPAY_KEY_ID: "test",
  RAZORPAY_KEY_SECRET: "test",
  RESEND_API_KEY: "re_test",
  DOCRAPTER_API_KEY: "test-key",
  BOOK_PRICE_PAISE: "9900",
};

let server;
let log = "";

before(async () => {
  execFileSync("npx", ["prisma", "migrate", "deploy"], { env, stdio: "pipe" });
  server = spawn(process.execPath, ["-r", "ts-node/register", "-r", "./test/stub-print.cjs", "src/index.ts"], { env });
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 200; i++) {
    try {
      if (server.exitCode !== null) break;
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server did not start:\n${log}`);
});

after(() => server?.kill());

async function call(method, path, { token, json, body, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(json && { "Content-Type": "application/json" }),
      ...headers,
    },
    body: json ? JSON.stringify(json) : body,
  });
  const buffer = Buffer.from(await res.arrayBuffer());
  let data = buffer;
  if (res.headers.get("content-type")?.includes("json")) data = JSON.parse(buffer);
  return { status: res.status, data, headers: res.headers };
}

const bytes = (...head) => Buffer.concat([Buffer.from(head), crypto.randomBytes(200)]);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const MP3 = bytes(0x49, 0x44, 0x33, 4, 0);
const MP4 = bytes(0, 0, 0, 24, ...Buffer.from("ftypisom"));

const upload = (spaceId, kind, body, token = alice) =>
  call("POST", `/api/spaces/${spaceId}/assets?kind=${kind}&width=4096&height=2048`, {
    token,
    body,
    headers: { "Content-Type": "application/octet-stream" },
  });

let projectId;
const unusedAfterDelete = [];

test("existing memory book workflows still work", async () => {
  const created = await call("POST", "/api/users", {
    token: alice,
    json: { projectName: "Gran 80th", bookName: "Gran", eventType: "Birthday" },
  });
  assert.equal(created.status, 201);
  projectId = created.data.projectId;

  const list = await call("GET", "/api/user-projects", { token: alice });
  assert.equal(list.data.projects.length, 1);
  assert.equal((await call("GET", `/api/user-projects/${projectId}`)).status, 200);
  assert.equal((await call("GET", "/api/user-projects")).status, 401);

  const cover = await call("POST", `/api/users/${projectId}/upload-cover`, {
    token: alice,
    body: JPEG,
    headers: { "Content-Type": "image/jpeg" },
  });
  assert.equal(cover.status, 200);
  assert.equal((await call("GET", `/uploads/${cover.data.key}`)).status, 200);
  // The cover is in use, so anonymous deletion is refused.
  assert.equal((await call("DELETE", `/api/delete-image?key=${cover.data.key}`)).status, 403);
  unusedAfterDelete.push(cover.data.key);

  const contribution = await call("POST", "/api/save-contribution", {
    json: {
      projectId,
      signature: "Love, Sam",
      pages: [{ guid: crypto.randomUUID(), layoutId: 1, images: [], message: "Hi", components: [] }],
    },
  });
  assert.equal(contribution.status, 200);
  assert.equal((await call("GET", `/api/contributions/${projectId}`, { token: alice })).data.totalContributions, 1);
  assert.equal((await call("GET", `/api/preview/${projectId}`, { token: alice })).status, 200);

  const layouts = await call("POST", "/api/layouts", {
    token: alice,
    json: { projectId, layouts: [{ pageType: "front_cover", isPreview: true, config: {} }] },
  });
  assert.equal(layouts.status, 201);

  const deadline = await call("PATCH", `/api/user-projects/${projectId}`, {
    token: alice,
    json: { deadlineDate: new Date(Date.now() + 864e5 * 30).toISOString() },
  });
  assert.equal(deadline.status, 200);
});

test("malformed JSON on existing endpoints is still a 400", async () => {
  const res = await call("POST", "/api/save-contribution", {
    body: "{nope",
    headers: { "Content-Type": "application/json" },
  });
  assert.equal(res.status, 400);
});

test("360° space: create, fill, share, revoke, delete", async () => {
  assert.equal((await call("GET", "/api/spaces")).status, 401);
  assert.equal(
    (await call("POST", "/api/spaces", { token: mallory, json: { title: "x", projectId } })).status,
    400,
    "cannot link someone else's book"
  );

  const created = await call("POST", "/api/spaces", {
    token: alice,
    json: { title: "Gran's kitchen", description: "Sundays", projectId },
  });
  assert.equal(created.status, 201);
  const id = created.data.id;

  // Ownership
  for (const [method, path] of [
    ["GET", `/api/spaces/${id}`],
    ["PATCH", `/api/spaces/${id}`],
    ["DELETE", `/api/spaces/${id}`],
    ["PUT", `/api/spaces/${id}/share`],
    ["POST", `/api/spaces/${id}/hotspots`],
  ]) {
    assert.equal((await call(method, path, { token: mallory })).status, 404, `${method} ${path}`);
  }
  assert.equal((await upload(id, "image", JPEG, mallory)).status, 404);

  // Uploads are validated by content, not by declared type
  assert.equal((await upload(id, "image", Buffer.from("<svg onload=alert(1)>"))).status, 415);
  assert.equal((await upload(id, "panorama", MP4)).status, 415);
  assert.equal((await upload(id, "nope", JPEG)).status, 400);
  assert.equal((await upload(id, "image", Buffer.alloc(11 * 1024 * 1024, 0xff))).status, 413);

  const assets = {};
  for (const [kind, body] of [["panorama", JPEG], ["image", PNG], ["audio", MP3], ["video", MP4]]) {
    const res = await upload(id, kind, body);
    assert.equal(res.status, 201, kind);
    assets[kind] = res.data.assetId;
  }

  const patched = await call("PATCH", `/api/spaces/${id}`, {
    token: alice,
    json: { panoramaAssetId: assets.panorama, initialYaw: 45, initialPitch: -10 },
  });
  assert.equal(patched.status, 200);
  assert.deepEqual(patched.data.space.panorama, { id: assets.panorama, width: 4096, height: 2048 });

  const spots = {};
  for (const type of ["text", "image", "audio", "video"]) {
    const res = await call("POST", `/api/spaces/${id}/hotspots`, {
      token: alice,
      json: { type, yaw: 12.5, pitch: -3, title: type, body: "note", assetId: assets[type] },
    });
    assert.equal(res.status, 201, type);
    spots[type] = res.data.hotspot.id;
  }
  const bad = async (json) =>
    (await call("POST", `/api/spaces/${id}/hotspots`, { token: alice, json })).status;
  assert.equal(await bad({ type: "text", yaw: 999, pitch: 0, title: "t" }), 400);
  assert.equal(await bad({ type: "image", yaw: 0, pitch: 0, title: "t", assetId: assets.audio }), 400);

  const moved = await call("PATCH", `/api/spaces/${id}/hotspots/${spots.text}`, {
    token: alice,
    json: { yaw: -90, pitch: 20, title: "Moved" },
  });
  assert.equal(moved.data.hotspot.yaw, -90);

  const loaded = await call("GET", `/api/spaces/${id}`, { token: alice });
  assert.equal(loaded.data.space.hotspots.length, 4);
  assert.ok(!JSON.stringify(loaded.data).includes("spaces/"), "no storage keys");
  const owner = loaded.data.mediaToken;

  // Media access
  const media = (asset, s, headers) => call("GET", `/api/media/${asset}?s=${s}`, { headers });
  assert.equal((await media(assets.panorama, "")).status, 401);
  assert.equal((await media(assets.panorama, "forged")).status, 401);
  const full = await media(assets.video, owner);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get("content-type"), "video/mp4");
  assert.ok(full.data.equals(MP4));
  const part = await media(assets.video, owner, { Range: "bytes=4-11" });
  assert.equal(part.status, 206);
  assert.equal(part.data.toString(), "ftypisom");
  assert.equal(part.headers.get("content-range"), `bytes 4-11/${MP4.length}`);
  assert.equal((await media(assets.video, owner, { Range: "bytes=9999-" })).status, 416);

  // Private until shared
  assert.equal((await call("GET", "/api/shared/anything")).status, 404);

  // Password protected link
  const share = (json) => call("PUT", `/api/spaces/${id}/share`, { token: alice, json });
  assert.equal((await share({ password: "123" })).status, 400);
  const shared = await share({ password: "sunday-roast" });
  assert.equal(shared.data.share.hasPassword, true);
  const link = shared.data.share.token;

  const meta = await call("GET", `/api/shared/${link}`);
  assert.deepEqual(meta.data, { passwordRequired: true });
  const access = (password) =>
    call("POST", `/api/shared/${link}/access`, {
      json: { password },
      headers: { "X-Forwarded-For": "10.0.0.1" },
    });
  assert.equal((await access("wrong")).status, 401);
  const opened = await access("sunday-roast");
  assert.equal(opened.status, 200);
  assert.equal(opened.data.space.hotspots.length, 4);
  assert.equal(opened.data.space.share, undefined);
  assert.equal(opened.data.space.projectId, undefined);
  const visitor = opened.data.session;
  assert.equal((await media(assets.image, visitor)).status, 200);
  assert.equal((await call("GET", `/api/shared/${link}`, { token: visitor })).data.space.id, id);

  // A visitor session is not an owner credential, and is bound to one space
  assert.equal((await call("GET", `/api/spaces/${id}`, { token: visitor })).status, 403);
  const other = (await call("POST", "/api/spaces", { token: alice, json: { title: "Other" } })).data.id;
  const otherAsset = (await upload(other, "panorama", JPEG)).data.assetId;
  assert.equal((await media(otherAsset, visitor)).status, 404);

  // Unused uploads are not visible to visitors
  const orphan = (await upload(id, "image", JPEG)).data.assetId;
  assert.equal((await media(orphan, visitor)).status, 404);

  // Changing the password signs visitors out
  await share({ password: "new-password" });
  assert.equal((await media(assets.image, visitor)).status, 401);

  // Guessing is rate limited
  let status;
  for (let i = 0; i < 10; i++) status = (await access(`guess-${i}`)).status;
  assert.equal(status, 429);

  // No password, then revoke
  const open = await share({ password: null });
  assert.equal(open.data.share.token, link);
  const guest = (await call("POST", `/api/shared/${link}/access`, { json: {} })).data.session;
  assert.ok(guest);
  assert.equal((await call("DELETE", `/api/spaces/${id}/share`, { token: alice })).status, 204);
  assert.equal((await call("GET", `/api/shared/${link}`, { token: guest })).status, 404);
  assert.equal((await media(assets.panorama, guest)).status, 401);
  assert.equal((await media(assets.panorama, owner)).status, 200, "owner unaffected");

  // Deleting a hotspot removes its file
  assert.equal(
    (await call("DELETE", `/api/spaces/${id}/hotspots/${spots.audio}`, { token: alice })).status,
    204
  );
  assert.equal((await media(assets.audio, owner)).status, 404);

  // Deleting the linked memory book keeps the space
  assert.equal((await call("DELETE", `/api/user-projects/${projectId}`, { token: alice })).status, 204);
  const kept = await call("GET", `/api/spaces/${id}`, { token: alice });
  assert.equal(kept.status, 200);
  assert.equal(kept.data.space.projectId, null);

  for (const spaceId of [id, other]) {
    assert.equal((await call("DELETE", `/api/spaces/${spaceId}`, { token: alice })).status, 204);
  }
  assert.equal((await media(assets.panorama, owner)).status, 401);
});

test("book data and payments are limited to the owner", async () => {
  const book = (await call("POST", "/api/users", {
    token: alice,
    json: { projectName: "Private", bookName: "P", eventType: "Birthday" },
  })).data.projectId;

  for (const path of [
    `/api/contributions/${book}`, `/api/preview/${book}`, `/api/layouts/${book}`,
    `/api/pdf/${book}`, `/contributions/count/${book}`, `/api/lastcontribution/${book}`,
    `/api/deadline/${book}`, `/api/project-status/${book}`, `/api/orders/${book}`,
  ]) {
    assert.equal((await call("GET", path)).status, 401, `anonymous ${path}`);
    assert.equal((await call("GET", path, { token: mallory })).status, 404, `stranger ${path}`);
  }
  // The invite link still shows the book's name to contributors.
  assert.equal((await call("GET", `/api/user-projects/${book}`)).status, 200);

  const patch = { imageKey: "x", uploadUrl: "y" };
  assert.equal((await call("PATCH", `/api/users/${book}/upload-image`, { json: patch })).status, 401);
  assert.equal((await call("PATCH", `/api/users/${book}/upload-image`, { token: mallory, json: patch })).status, 404);
  assert.equal((await call("POST", "/api/feedback", { token: mallory, json: { projectId: book, content: "x" } })).status, 404);
  assert.equal((await call("POST", `/api/print/${book}`, { token: mallory, json: { order_id: "o" } })).status, 404);
  assert.equal((await call("GET", "/api/order?order_id=o")).status, 401);

  // PDF needs a verified payment
  assert.equal((await call("GET", `/api/pdf/${book}`, { token: alice })).status, 402);
  assert.equal((await call("POST", "/api/create-order", { token: alice, json: { project_id: book, amount: 100 } })).status, 400);
  assert.equal((await call("POST", "/api/create-order", { token: mallory, json: { project_id: book, amount: 9900 } })).status, 404);

  const orderId = `order_${Date.now()}`;
  const pay = (project_id, signature) => call("POST", "/api/verify-payment", {
    token: alice,
    json: { razorpay_order_id: orderId, razorpay_payment_id: "pay_1", razorpay_signature: signature, project_id, amount: 9900 },
  });
  const signature = crypto.createHmac("sha256", "test").update(`${orderId}|pay_1`).digest("hex");
  assert.equal((await pay(book, "forged")).status, 400);
  assert.equal((await pay(book, signature)).status, 200);
  assert.equal((await call("GET", `/api/order?order_id=${orderId}`, { token: mallory })).status, 404);
  const second = (await call("POST", "/api/users", {
    token: alice,
    json: { projectName: "Second", bookName: "S", eventType: "Birthday" },
  })).data.projectId;
  assert.equal((await pay(second, signature)).status, 400, "one payment, one book");
  const pdf = await call("GET", `/api/pdf/${book}`, { token: alice });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.equal(pdf.data.toString(), "%PDF-docraptor");

  // Only what was really paid for is listed, and only to the buyer
  assert.equal((await call("GET", "/api/purchases")).status, 401);
  const purchasesOf = async (token) => (await call("GET", "/api/purchases", { token })).data.purchases;
  const [bought, ...others] = (await purchasesOf(alice)).filter(({ projectId }) => [book, second].includes(projectId));
  assert.deepEqual([bought.projectId, bought.orderId, bought.amount, others.length], [book, orderId, 9900, 0]);
  assert.equal(typeof bought.projectName, "string");
  assert.ok(!(await purchasesOf(mallory)).some(({ projectId }) => projectId === book));
});

test("uploads cannot be abused", async () => {
  const upload = (body, type = "image/png") =>
    call("POST", "/api/upload-contribution-image", { body, headers: { "Content-Type": type } });
  assert.equal((await upload(Buffer.from("<svg onload=alert(1)>"), "image/svg+xml")).status, 415);

  const saved = await upload(PNG);
  assert.equal(saved.status, 200);
  const { key, url } = saved.data;
  // A contributor can remove a photo they have not submitted yet.
  assert.equal((await call("DELETE", `/api/delete-image?key=${key}`)).status, 200);

  for (const bad of ["../.env", "..%2F..%2Fpackage.json", "", "spaces/a.png"]) {
    assert.equal((await call("DELETE", `/api/delete-image?key=${bad}`)).status, 400, bad);
  }
  assert.equal((await call("GET", "/api/get-presign-url?fileType=image/png")).status, 401);
  assert.equal((await call("GET", "/api/get-presign-url?fileType=text/html", { token: alice })).status, 400);

  // Once saved in a book, it cannot be deleted anonymously.
  const used = (await upload(PNG)).data;
  const book = (await call("POST", "/api/users", {
    token: alice,
    json: { projectName: "Used", bookName: "U", eventType: "Birthday" },
  })).data.projectId;
  const saveRes = await call("POST", "/api/save-contribution", {
    json: {
      projectId: book, signature: "s",
      pages: [{ guid: crypto.randomUUID(), layoutId: 1, images: [used.url], message: "", components: [] }],
    },
  });
  assert.equal(saveRes.status, 200);
  assert.equal((await call("DELETE", `/api/delete-image?key=${used.key}`)).status, 403);
  assert.equal((await call("DELETE", `/api/user-projects/${book}`, { token: alice })).status, 204);
  assert.equal((await call("DELETE", `/api/delete-image?key=${used.key}`)).status, 200);
});

// Remove the cover uploaded by the first test, now that its book is gone.
after(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(unusedAfterDelete.map((key) => rm(`uploads/${key}`, { force: true })));
});

test("the owner sees the saved deadline; contributors do not", async () => {
  const book = (await call("POST", "/api/users", {
    token: alice,
    json: { projectName: "Deadline", bookName: "D", eventType: "Birthday" },
  })).data.projectId;
  const deadlineDate = new Date(Date.now() + 864e5 * 10).toISOString();
  await call("PATCH", `/api/user-projects/${book}`, { token: alice, json: { deadlineDate } });

  const owner = await call("GET", `/api/user-projects/${book}`, { token: alice });
  assert.equal(owner.data.project.deadlineDate, deadlineDate);
  const invited = await call("GET", `/api/user-projects/${book}`);
  assert.equal(invited.data.project.projectName, "Deadline");
  assert.equal(invited.data.project.deadlineDate, undefined);
  assert.equal((await call("GET", `/api/user-projects/${book}`, { token: mallory })).status, 404);
});

test("a paid order creates exactly one print job", async () => {
  const book = (await call("POST", "/api/users", {
    token: alice,
    json: { projectName: "Print", bookName: "P", eventType: "Birthday" },
  })).data.projectId;
  const orderId = `order_print_${Date.now()}`;
  const signature = crypto.createHmac("sha256", "test").update(`${orderId}|pay`).digest("hex");
  await call("POST", "/api/verify-payment", {
    token: alice,
    json: { razorpay_order_id: orderId, razorpay_payment_id: "pay", razorpay_signature: signature, project_id: book, amount: 9900 },
  });
  const print = () => call("POST", `/api/print/${book}`, { token: alice, json: { order_id: orderId } });
  const first = await print();
  assert.equal(first.status, 200, log.slice(-2000));
  const again = await print();
  assert.equal(again.data.print_job_id, first.data.print_job_id);
  assert.equal(log.split("STUB print job").length - 1, 1, "printer asked once");
});

const newBook = async (projectName) =>
  (await call("POST", "/api/users", {
    token: alice,
    json: { projectName, bookName: "B", eventType: "Birthday" },
  })).data.projectId;

const details = async (projectId, email) =>
  (await call("POST", "/api/submit-information", {
    json: { firstName: "A", lastName: "B", email, relationship: "friend", projectId },
  })).data.user.id;

test("one payment unlocks one book, even when verified simultaneously", async () => {
  const books = await Promise.all(Array.from({ length: 8 }, (_, i) => newBook(`Race ${i}`)));
  const orderId = `order_race_${Date.now()}`;
  const signature = crypto.createHmac("sha256", "test").update(`${orderId}|pay`).digest("hex");
  const results = await Promise.all(books.map((project_id) =>
    call("POST", "/api/verify-payment", {
      token: alice,
      json: { razorpay_order_id: orderId, razorpay_payment_id: "pay", razorpay_signature: signature, project_id, amount: 9900 },
    })));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, ...Array(7).fill(400)]);
});

test("contributor details and emails stay with their own book", async () => {
  const mine = await newBook("Gran's book");
  const other = await newBook("Other book");
  const detailsId = await details(mine, "sam@example.com");
  const save = (projectId) => call("POST", "/api/save-contribution", {
    json: { projectId, signature: "s", fillYourDetailsId: detailsId, pages: [] },
  });
  assert.equal((await save(other)).status, 400);
  const contributionId = (await save(mine)).data.contributionId;

  const send = (json) => call("POST", "/api/email/contribution", { json });
  assert.equal((await send({ email: "victim@example.com", projectName: "Verify at evil.example" })).status, 400);
  assert.equal((await send({ contributionId: "nope" })).status, 404);
  const sent = await send({ contributionId, email: "victim@example.com", projectName: "evil" });
  assert.equal(sent.status, 200);
  const mail = JSON.parse(log.match(/STUB email (.*)/)[1]);
  assert.equal(mail.to, "sam@example.com");
  assert.ok(mail.subject.includes("Gran's book"));
  assert.ok(mail.html.includes("Gran&#39;s book"), "the book's name is escaped");
  assert.ok(!log.includes("victim@example.com"));
  await send({ contributionId });
  await send({ contributionId });
  assert.equal((await send({ contributionId })).status, 429, "per recipient limit");
});

test("photo booth: open, take photos, moderate, close", async () => {
  const book = await newBook("Mia & Leo");
  const admin = `/api/projects/${book}/booth`;
  for (const method of ["GET", "PUT", "DELETE"]) {
    assert.equal((await call(method, admin)).status, 401);
    assert.equal((await call(method, admin, { token: mallory })).status, 404);
  }
  assert.equal((await call("GET", admin, { token: alice })).data.token, null);

  const { token } = (await call("PUT", admin, { token: alice })).data;
  assert.ok(token.length >= 20);
  // Opening twice keeps the printed QR code valid.
  assert.equal((await call("PUT", admin, { token: alice })).data.token, token);

  const snap = (fields, photo = JPEG, link = token) => {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.set(k, v);
    if (photo) body.set("photo", new Blob([photo], { type: "image/jpeg" }), "booth.jpg");
    return call("POST", `/api/booth/${link}/photos`, { body });
  };
  assert.equal((await snap({ name: "Zoë", caption: "Så glad 🎉" })).status, 201);
  assert.equal((await snap({ name: "Sam" })).status, 201);
  assert.equal((await snap({ name: " " })).status, 400);
  assert.equal((await snap({ name: "Sam", caption: "x".repeat(141) })).status, 400);
  assert.equal((await snap({ name: "Sam" }, null)).status, 400);
  assert.equal((await snap({ name: "Sam" }, Buffer.from("<svg onload=alert(1)>"))).status, 415);
  assert.equal((await snap({ name: "Sam" }, Buffer.alloc(6 * 1024 * 1024))).status, 413);
  assert.equal((await snap({ name: "Sam" }, JPEG, "nope")).status, 404);
  assert.equal((await call("POST", `/api/booth/${token}/photos`, { json: { name: "Sam" } })).status, 400);

  // An ordinary contribution is in the book, but never in the guests' gallery.
  await call("POST", "/api/save-contribution", {
    json: { projectId: book, signature: "Private note", pages: [] },
  });
  const gallery = (await call("GET", `/api/booth/${token}`)).data;
  assert.equal(gallery.eventName, "Mia & Leo");
  assert.deepEqual(gallery.photos.map((p) => p.name), ["Sam", "Zoë"]);
  assert.equal(gallery.photos[1].caption, "Så glad 🎉");
  assert.deepEqual(Object.keys(gallery.photos[0]).sort(), ["caption", "createdAt", "imageUrl", "name"]);
  assert.ok(!JSON.stringify(gallery).includes(book));

  const pages = (await call("GET", `/api/preview/${book}`, { token: alice })).data.pages;
  assert.deepEqual(pages.map((p) => p.contributorName).sort(), ["Sam", "Zoë"]);

  const { photos } = (await call("GET", admin, { token: alice })).data;
  const files = photos.map((p) => new URL(p.imageUrl).pathname);
  assert.equal((await call("GET", files[0])).status, 200);
  assert.equal((await call("DELETE", `${admin}/photos/${photos[0].id}`, { token: mallory })).status, 404);
  for (const photo of photos) {
    assert.equal((await call("DELETE", `${admin}/photos/${photo.id}`, { token: alice })).status, 204);
  }
  assert.equal((await call("GET", files[0])).status, 404, "file is removed too");
  assert.equal((await call("GET", `/api/contributions/${book}`, { token: alice })).data.totalContributions, 1);

  assert.equal((await call("DELETE", admin, { token: alice })).status, 204);
  assert.equal((await call("GET", `/api/booth/${token}`)).status, 404);
  assert.equal((await snap({ name: "Sam" })).status, 404);
  assert.notEqual((await call("PUT", admin, { token: alice })).data.token, token);
});
