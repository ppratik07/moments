import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("ts-node/register");
const { generateBookHtml } = require("../src/services/generateBookHtml.ts");

const { layoutsFor } = require("../src/services/bookLayouts.ts");

const attack = `"'><iframe src=x></iframe></style><script>1</script>`;

test("nothing a contributor or owner types becomes markup in the PDF", () => {
  const html = generateBookHtml({
    projectName: attack,
    frontCover: {
      title: attack,
      description: attack,
      imageUrl: `https://img.example/a.png?${attack}`,
      titleStyle: { fontSize: attack, color: "red;}body{display:none" },
      imageStyle: { width: attack, shadow: "url(https://attacker.example)" },
      descriptionStyle: { color: attack },
      containerStyle: {},
      hoverEffects: {},
    },
    contributions: [
      {
        contributorName: attack,
        pages: [
          {
            components: [
              { type: "photo", imageUrl: "file:///etc/passwd", size: {} },
              { type: "paragraph", value: `hello ${attack}`, size: { width: attack } },
            ],
          },
        ],
      },
    ],
  });
  for (const bad of ["<iframe", "<script", "onerror", "file:///", "attacker.example", "display:none"]) {
    assert.ok(!html.includes(bad), bad);
  }
  assert.equal(html.split("</style>").length, 2, "only the real closing style tag");
  assert.ok(html.includes("hello &quot;&#39;&gt;&lt;iframe"), "text is still shown");
});

test("ordinary content and styles are unchanged", () => {
  const html = generateBookHtml({
    projectName: "Gran's 80th",
    frontCover: {
      title: "Happy birthday",
      description: "",
      imageUrl: "https://img.example/a.png",
      titleStyle: { fontSize: "24pt" },
      imageStyle: { width: 300, shadow: "0 4px 6px rgba(0, 0, 0, 0.1)" },
      descriptionStyle: {},
      containerStyle: {},
      hoverEffects: {},
    },
    contributions: [],
  });
  for (const good of ["Happy birthday", 'src="https://img.example/a.png"', "font-size: 24pt", "width: 300px", "rgba(0, 0, 0, 0.1)"]) {
    assert.ok(html.includes(good), good);
  }
});

test("every contribution page gets its own sheet", () => {
  const page = { components: [{ type: "photo", imageUrl: "https://x.test/a.jpg", size: { width: 250, height: 250 } }] };
  for (const count of [0, 1, 2, 3]) {
    const html = generateBookHtml({
      projectName: "x",
      frontCover: null,
      contributions: Array.from({ length: count }, () => ({ contributorName: "Sam", pages: [page] })),
    });
    // Plus the front cover and "The End".
    assert.equal(html.match(/<div class="page[ "](?!-)/g).length, count + 2);
    assert.equal(html.match(/<div\b/g).length, html.match(/<\/div>/g).length, "balanced markup");
  }
});

test("captions sit directly under the photos", () => {
  const photo = { type: "photo", imageUrl: "https://x.test/a.jpg", size: { width: 250, height: 250 } };
  const html = generateBookHtml({
    projectName: "x",
    frontCover: null,
    contributions: [{
      contributorName: "Sam",
      pages: [{ components: [photo, photo, photo, { type: "paragraph", value: "Hi", size: { width: 400 } }] }],
    }],
  });
  // Rows already take up their own height, so nothing is offset by it again.
  assert.deepEqual([...html.matchAll(/^\s+top: (\d+)px;/gm)].map((m) => m[1]), ["0", "0", "0"]);
  assert.match(html, /<p class="paragraph" style="[^"]*margin-top: 0;/);
});

const placed = (x, width) => ({
  type: "photo", imageUrl: "https://x.test/a.jpg", size: { width, height: 200 }, position: { x_coordinate: x, y_coordinate: 50 },
});
const htmlOf = (components) =>
  generateBookHtml({ projectName: "x", frontCover: null, contributions: [{ contributorName: "Sam", pages: [{ components }] }] });
const leftsOf = (html) => [...html.matchAll(/^\s+left: ([\d.]+)px;/gm)].map((m) => Number(m[1]));

test("photos never overlap or get pushed to the edge, in the PDF or on the arranging screen", () => {
  for (const [photos, expected] of [
    [[placed(50, 300), placed(400, 300)], [0, 270]], // the two-photo layouts
    [[placed(50, 200), placed(300, 200)], [50, 300]], // already apart: left alone
    [[placed(100, 100), placed(120, 250)], [75, 195]],
    [[placed(300, 200), placed(50, 200)], [300, 50]],
    [[placed(50, 200), placed(300, 200), placed(550, 200)], [50, 300, 160]], // third is centred
    [[placed(50, 300)], [50]], // fits where it was put
  ]) {
    assert.deepEqual(leftsOf(htmlOf(photos)), expected);
    assert.deepEqual(layoutsFor({ photos, message: "" }).classic.photos.map((box) => box.x), expected);
  }
});

test("captions print under the photos and headings above them", () => {
  const photos = [placed(50, 200), placed(300, 200), placed(550, 200)];
  const caption = htmlOf([{ type: "caption", value: "By the <sea>" }, ...photos]);
  assert.ok(caption.indexOf("By the &lt;sea&gt;") > caption.lastIndexOf("<img"));
  const heading = htmlOf([{ type: "heading", value: "Summer <1999>" }, ...photos]);
  const at = heading.indexOf("Summer &lt;1999&gt;");
  assert.ok(at > 0 && at < heading.indexOf("<img"));
  assert.equal(heading.split("Summer &lt;1999&gt;").length, 2, "printed once");

  const { classic } = layoutsFor({ photos, message: "Summer", headingOnly: true });
  assert.ok(classic.text.y + classic.text.h <= classic.photos[0].y);
});

test("a page with only a caption or heading is kept", () => {
  for (const type of ["caption", "heading"]) assert.ok(htmlOf([{ type, value: "Just words" }]).includes("Just words"));
});
