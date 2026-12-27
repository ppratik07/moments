import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
Object.assign(process.env, {
  R2_ENDPOINT: "https://bucket.test", R2_ACCESS_KEY_ID: "a", R2_SECRET_ACCESS_KEY: "b", R2_BUCKET_NAME: "books",
});
require("ts-node").register({ transpileOnly: true });
const { signedImageUrl, withSignedPhoto } = require("../src/services/signedImages.ts");

test("local photos keep their own address", async () => {
  process.env.USE_LOCAL_FILE_STORAGE = "true";
  process.env.R2_PUBLIC_URL = "http://localhost:8080/uploads";
  const url = "http://localhost:8080/uploads/a.jpg";
  assert.equal(await signedImageUrl(url), url);
  assert.equal(await signedImageUrl("a.jpg"), url);
  assert.equal((await withSignedPhoto({ type: "photo", imageUrl: `${url}?old=1` })).imageUrl, url);
});

test("photos in the bucket get a signed link", async () => {
  process.env.USE_LOCAL_FILE_STORAGE = "false";
  const link = new URL(await signedImageUrl("https://pub.test/memorylane/a.jpg"));
  assert.match(link.host, /bucket\.test$/);
  assert.ok(link.pathname.endsWith("/a.jpg"));
  assert.ok(link.searchParams.has("X-Amz-Signature"));
});
