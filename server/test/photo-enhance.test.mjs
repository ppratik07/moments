// The browser's photo corrections, on generated pixels.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("ts-node").register({ transpileOnly: true, compilerOptions: { module: "commonjs" } });
const { enhance, NO_CHANGES, personShare, refineMask } = require("../../moments/lib/photos/enhance.ts");

const W = 120, H = 90;
// Like the browser's ImageData, whose fields are getters and vanish in a spread.
class ImageDataLike {
  #data;
  constructor(data) { this.#data = data; }
  get data() { return this.#data; }
  get width() { return W; }
  get height() { return H; }
}
const make = (colorAt) => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...colorAt(x, y), 255], (y * W + x) * 4);
  return new ImageDataLike(data);
};
const at = (photo, x, y) => [...photo.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)];
const ramp = (from, to) => (x) => { const v = from + ((to - from) * x) / (W - 1); return [v, v, v]; };
const run = (photo, settings, mask = null) => enhance(photo, { ...NO_CHANGES, ...settings }, mask);
const mean = ({ data }) => { let s = 0; for (let i = 0; i < data.length; i += 4) s += data[i]; return s / (data.length / 4); };

test("nothing selected changes nothing, and the source is never modified", () => {
  const photo = make(ramp(20, 90));
  const before = photo.data.slice();
  assert.deepEqual(run(photo, {}).photo.data, before);
  run(photo, { light: 1, color: 1, dust: true });
  assert.deepEqual(photo.data, before);
});

test("dark and washed-out photos are corrected; a good one is left alone", () => {
  const dark = run(make(ramp(5, 90)), { light: 1 });
  assert.ok(dark.changed.light && mean(dark.photo) > 75);
  const flat = run(make(ramp(90, 170)), { light: 1 }).photo;
  assert.ok(at(flat, W - 1, 0)[0] - at(flat, 0, 0)[0] > 110);
  assert.equal(run(make(ramp(0, 255)), { light: 1 }).changed.light, false);
  const half = run(make(ramp(5, 90)), { light: 0.5 }).photo;
  assert.ok(mean(half) < mean(dark.photo) && mean(half) > 48);
});

test("a night photo gets lighter but not turned into day", () => {
  const night = run(make((x, y) => (x < 4 && y < 40 ? [250, 250, 250] : [12, 12, 14])), { light: 1 }).photo;
  assert.ok(at(night, 60, 50)[0] < 60);
});

test("yellowed greys become neutral", () => {
  const faded = make((x) => { const t = x / (W - 1); return [90 + 140 * t, 75 + 125 * t, 50 + 90 * t]; });
  const { photo, changed } = run(faded, { color: 1 });
  assert.ok(changed.color);
  const [r, , b] = at(photo, 60, 40);
  assert.ok(Math.abs(r - b) < 8, `${r} ${b}`);
});

test("specks and thin scratches go; edges and texture stay", () => {
  const scene = (x, y) => (x < 60 ? [100, 110, 120] : [180, 170, 160]);
  const { photo, changed } = run(make((x, y) => (x === 30 || (x === 90 && y === 45) ? [255, 255, 255] : scene(x, y))), { dust: true });
  assert.ok(changed.dust);
  for (const [x, y] of [[30, 10], [30, 70], [90, 45], [59, 40], [60, 40]]) {
    at(photo, x, y).forEach((v, c) => assert.ok(Math.abs(v - scene(x, y)[c]) <= 2, `${x},${y}`));
  }
  const texture = make((x, y) => ((x * 7 + y * 13) % 5 < 2 ? [90, 90, 90] : [150, 150, 150]));
  assert.deepEqual(run(texture, { dust: true }).photo.data, texture.data);
});

test("the background changes, the person does not, and their colour does not leak", () => {
  const inside = (x) => x >= 40 && x < 80;
  const photo = make((x, y) => (inside(x) ? [220, 20, 20] : (x + y) % 2 ? [0, 0, 60] : [0, 0, 160]));
  const mask = { data: Float32Array.from({ length: W * H }, (_, i) => (inside(i % W) ? 1 : 0)), width: W, height: H };
  assert.ok(Math.abs(personShare(mask) - 1 / 3) < 0.01);
  const blurred = run(photo, { background: "blur" }, mask).photo;
  assert.deepEqual(at(blurred, 60, 45), [220, 20, 20]);
  const near = at(blurred, 34, 45);
  assert.ok(near[0] < 12 && Math.abs(near[2] - 110) < 15, String(near));
  assert.deepEqual(at(run(photo, { background: "plain" }, mask).photo, 5, 5), [244, 241, 236]);
});

test("tiny photos do not break anything", () => {
  for (const [width, height] of [[1, 1], [1, 7], [3, 2]]) {
    const photo = { data: new Uint8ClampedArray(width * height * 4).fill(120), width, height };
    const mask = { data: new Float32Array([0.5]), width: 1, height: 1 };
    const out = run(photo, { light: 1, color: 1, dust: true, background: "blur" }, mask).photo;
    assert.equal(out.data.length, photo.data.length);
  }
});

test("a rough cut-out follows the photo's edges and loses stray patches", () => {
  const person = (x) => x >= 40 && x < 80;
  const photo = make((x) => (person(x) ? [40, 40, 40] : [210, 210, 210]));
  // One pixel too wide, with a stray patch near the corner
  const rough = Float32Array.from({ length: W * H }, (_, i) => {
    const x = i % W, y = Math.floor(i / W);
    return (x >= 39 && x < 81) || (x > 100 && x < 108 && y < 8) ? 1 : 0;
  });
  const { data } = refineMask(photo, { data: rough, width: W, height: H });
  assert.ok(data[45 * W + 60] > 0.9);
  assert.ok(data[45 * W + 81] < 0.3, String(data[45 * W + 81]));
  assert.ok(data[4 * W + 104] < 0.05);
  assert.equal(refineMask(photo, { data: new Float32Array(1), width: 1, height: 1 }).data.some(Boolean), false);
});
