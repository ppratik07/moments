/**
 * Page layouts of the finished book. Positions are worked out here only: the
 * PDF, the preview and the arranging screen all draw these same boxes.
 */
export const LAYOUT_IDS = ["classic", "feature", "grid", "side", "message-first", "quote"] as const;
export type LayoutId = (typeof LAYOUT_IDS)[number];

/** The area under the contributor's name, in PDF pixels. */
export const PAGE_WIDTH = 520;
export const PAGE_HEIGHT = 700;
const GAP = 20;
const HALF = (PAGE_WIDTH - GAP) / 2;
const MAX_PHOTOS = 4;
export const LINE_HEIGHT = 1.5;

type Box = { x: number; y: number; w: number; h: number };
export type PhotoBox = Box & { fit: "cover" | "contain" };
export type TextBox = Box & { size: number; align: "left" | "center"; middle?: boolean; bold?: boolean };
export type Arrangement = { photos: PhotoBox[]; text: TextBox | null };

type Component = { type: string; size?: unknown; position?: unknown };
/**
 * headingOnly: the page's words are a heading, which goes above its photos.
 * texts: the components holding the words, if their places are known.
 */
export type PageContent = { photos: Component[]; message: string; headingOnly?: boolean; texts?: Component[] };

/** Headings longer than a line or two are set like a message, to leave room for the photos. */
export const headingSize = (text: string): number => (text.length > 100 ? 16 : 24);

/**
 * Left edges for a row of one or two photos. Contributors place photos on a
 * wider canvas, so spots that collide on the page are centred side by side, and
 * a photo alone in its row is centred if its spot is off the page.
 */
export function rowLefts(row: { w: number; wantedX: number }[]): number[] {
  let next = (PAGE_WIDTH - row.reduce((sum, { w }) => sum + w, 0) - GAP * (row.length - 1)) / 2;
  const centred = row.map(({ w }) => {
    const left = next;
    next += w + GAP;
    return left;
  });
  const wanted = row.map(({ w, wantedX }, i) =>
    wantedX ? Math.min(Math.max(wantedX, 0), PAGE_WIDTH - w) : centred[i]
  );
  const collide = row.length === 2 && wanted[0] < wanted[1] + row[1].w && wanted[1] < wanted[0] + row[0].w;
  const offPage = row.length === 1 && row[0].wantedX > PAGE_WIDTH - row[0].w;
  return collide || offPage ? centred : wanted;
}

/** Lines the text needs, erring on the high side. Wide scripts take a full em. */
export function linesNeeded(message: string, width: number, size: number): number {
  return message.split("\n").reduce((lines, paragraph) => {
    let ems = 0;
    for (const char of paragraph) ems += char.codePointAt(0)! >= 0x2e80 ? 1 : /[A-Z@%&MWmw]/.test(char) ? 0.8 : 0.54;
    return lines + Math.max(1, Math.ceil((ems * size * 1.06) / width));
  }, 0);
}

/** The largest type that fits the box, or null if even small type does not. */
function fitText(message: string, box: Box, largest: number, align: TextBox["align"], middle = false): TextBox | null {
  for (let size = largest; size >= 11; size--) {
    if (linesNeeded(message, box.w, size) * size * LINE_HEIGHT <= box.h) return { ...box, size, align, middle };
  }
  return null;
}

/** Tiles in two columns; an odd last photo takes the full width. */
function tiles(count: number, top: number, height: number): PhotoBox[] {
  if (count === 1) return [{ x: 0, y: top, w: PAGE_WIDTH, h: Math.min(height, 420), fit: "contain" }];
  const rows = Math.ceil(count / 2);
  const h = Math.min(Math.floor((height - GAP * (rows - 1)) / rows), 300);
  return Array.from({ length: count }, (_, i) => ({
    x: (i % 2) * (HALF + GAP),
    y: top + Math.floor(i / 2) * (h + GAP),
    w: i === count - 1 && count % 2 ? PAGE_WIDTH : HALF,
    h,
    fit: "cover",
  }));
}

const bottom = (boxes: Box[]) => Math.max(...boxes.map((box) => box.y + box.h));

const number = (value: unknown, key: string): number => {
  const found = value && typeof value === "object" ? Number((value as Record<string, unknown>)[key]) : 0;
  return Number.isFinite(found) ? found : 0;
};

/** Where the contributor put something on the editor's canvas, if that was saved. */
function placeOf({ position, size }: Component): Box | null {
  const has = (value: unknown, key: string) =>
    !!value && typeof value === "object" && Number.isFinite((value as Record<string, unknown>)[key]);
  const axis = (name: "x" | "y") => [`${name}_coordinate`, `${name}_position`].find((key) => has(position, key));
  const [x, y] = [axis("x"), axis("y")];
  if (!x || !y) return null;
  const place = { x: number(position, x), y: number(position, y), w: number(size, "width"), h: number(size, "height") };
  return place.w > 0 && place.h > 0 ? place : null;
}

const apartAcross = (a: Box, b: Box) => a.x + a.w <= b.x || b.x + b.w <= a.x;
const apartDown = (a: Box, b: Box) => a.y + a.h <= b.y || b.y + b.h <= a.y;

/**
 * The page as its contributor laid it out, scaled to the book. The words may
 * need more room than their box had, so whatever is below them moves down.
 * Null if the places are unknown, overlap, or leave too little room for the words.
 */
export function contributorLayout({ photos, message, headingOnly, texts }: PageContent): Arrangement | null {
  if (!photos.length || !texts || texts.length !== (message ? 1 : 0)) return null;
  const places = photos.map(placeOf);
  if (!places.every((place): place is Box => place !== null)) return null;
  if (places.some((a, i) => places.slice(i + 1).some((b) => !apartAcross(a, b) && !apartDown(a, b)))) return null;
  const words = message ? placeOf(texts[0]) : null;
  if (message && !words) return null;
  const beside = !!words && places.some((photo) => !apartDown(photo, words));
  if (beside && !places.every((photo) => apartAcross(photo, words!))) return null;

  // Words above or below the photos can use the full width, so only the photos set the scale.
  const across = beside ? [...places, words!] : places;
  const all = words ? [...places, words] : places;
  const left = Math.min(...across.map(({ x }) => x));
  const width = Math.max(...across.map(({ x, w }) => x + w)) - left;
  const top = Math.min(...all.map(({ y }) => y));
  const scale = Math.min(1, PAGE_WIDTH / width);
  const margin = (PAGE_WIDTH - width * scale) / 2;
  const fitted = ({ x, y, w, h }: Box): Box => ({
    x: margin + (x - left) * scale,
    y: (y - top) * scale,
    w: w * scale,
    h: h * scale,
  });
  const boxes = places.map((place): PhotoBox => ({ ...fitted(place), fit: "cover" }));
  if (!words) return bottom(boxes) <= PAGE_HEIGHT ? { photos: boxes, text: null } : null;

  const box = beside ? fitted(words) : { ...fitted(words), x: 0, w: PAGE_WIDTH };
  for (let size = headingOnly ? headingSize(message) : 16; size >= 11; size--) {
    const h = Math.max(box.h, linesNeeded(message, box.w, size) * size * LINE_HEIGHT);
    const moved = boxes.map((photo) => (photo.y >= box.y + box.h ? { ...photo, y: photo.y + h - box.h } : photo));
    const text: TextBox = { ...box, h, size, align: beside ? "left" : "center", bold: headingOnly };
    if (bottom([...moved, text]) <= PAGE_HEIGHT) return { photos: moved, text };
  }
  return null;
}

/** Rows of two photos with the words below, or above if they are a heading. */
function stacked({ photos, message, headingOnly }: PageContent): Arrangement {
  const boxes: PhotoBox[] = [];
  let y = 0;
  let heading: TextBox | null = null;
  if (headingOnly && message && photos.length) {
    const size = headingSize(message);
    const h = linesNeeded(message, PAGE_WIDTH, size) * size * LINE_HEIGHT;
    heading = { x: 0, y: 0, w: PAGE_WIDTH, h, size, align: "center", bold: true };
    y = h + GAP;
  }
  for (let i = 0; i < photos.length; i += 2) {
    const row = photos.slice(i, i + 2).map((photo) => ({
      w: Math.min(number(photo.size, "width") || 250, 250),
      h: Math.min(number(photo.size, "height") || 180, 300),
      wantedX: number(photo.position, "x_coordinate"),
    }));
    const height = Math.max(...row.map((photo) => photo.h));
    const lefts = rowLefts(row);
    row.forEach(({ w, h }, column) => boxes.push({ x: lefts[column], y, w, h, fit: "cover" }));
    y += height + GAP;
  }
  if (heading) return { photos: boxes, text: heading };
  const width = photos.length ? 448 : PAGE_WIDTH;
  return {
    photos: boxes,
    text: message
      ? { x: (PAGE_WIDTH - width) / 2, y, w: width, h: Math.max(PAGE_HEIGHT - y, 0), size: 16, align: "center" }
      : null,
  };
}

/** Every layout that suits this page. "classic" is always there. */
export function layoutsFor(page: PageContent): Partial<Record<LayoutId, Arrangement>> & { classic: Arrangement } {
  const { message } = page;
  const count = page.photos.length;
  const result: Partial<Record<LayoutId, Arrangement>> & { classic: Arrangement } = {
    classic: contributorLayout(page) ?? stacked(page),
  };
  /** Adds a layout, unless its message would not fit. */
  const add = (id: LayoutId, photos: PhotoBox[], text: TextBox | null) => {
    if (message && !text) return;
    result[id] = { photos, text };
  };
  const below = (photos: PhotoBox[]) => {
    const y = bottom(photos) + GAP;
    return message
      ? fitText(message, { x: 0, y, w: PAGE_WIDTH, h: PAGE_HEIGHT - y }, 18, "center")
      : null;
  };

  if (count === 0) {
    if (message) add("quote", [], fitText(message, { x: 30, y: 60, w: 460, h: 560 }, 30, "center", true));
    return result;
  }
  if (count > MAX_PHOTOS) return result;

  const small = count - 1;
  const mainHeight = (message ? 480 : PAGE_HEIGHT) - (small ? 140 + GAP : 0);
  const main: PhotoBox = { x: 0, y: 0, w: PAGE_WIDTH, h: Math.min(mainHeight, 520), fit: "contain" };
  const smallWidth = (PAGE_WIDTH - GAP * (small - 1)) / small;
  const feature: PhotoBox[] = [
    main,
    ...Array.from({ length: small }, (_, i): PhotoBox => ({
      x: i * (smallWidth + GAP),
      y: main.h + GAP,
      w: smallWidth,
      h: 140,
      fit: "cover",
    })),
  ];
  add("feature", feature, below(feature));

  if (count >= 2) {
    const grid = tiles(count, 0, message ? 480 : PAGE_HEIGHT);
    add("grid", grid, below(grid));
  }

  if (message) {
    const height = Math.min(Math.floor((PAGE_HEIGHT - GAP * (count - 1)) / count), 300);
    const column = page.photos.map((_, i): PhotoBox => ({
      x: 0,
      y: i * (height + GAP),
      w: HALF,
      h: height,
      fit: count === 1 ? "contain" : "cover",
    }));
    add("side", column, fitText(message, { x: HALF + GAP, y: 0, w: HALF, h: PAGE_HEIGHT }, 18, "left"));

    const top = fitText(message, { x: 0, y: 0, w: PAGE_WIDTH, h: 220 }, 18, "center");
    if (top) {
      const used = Math.ceil(linesNeeded(message, top.w, top.size) * top.size * LINE_HEIGHT);
      add("message-first", tiles(count, used + GAP, PAGE_HEIGHT - used - GAP), { ...top, h: used });
    }
  }
  return result;
}
