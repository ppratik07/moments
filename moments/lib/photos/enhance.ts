/**
 * Photo corrections on raw pixels. They only adjust what is in the photo and
 * never invent detail, so faces stay the faces they were.
 */
export type Pixels = { data: Uint8ClampedArray; width: number; height: number };
/** How likely each point is to be a person, 0 to 1. Can be smaller than the photo. */
export type Mask = { data: Float32Array; width: number; height: number };

export type Settings = {
  /** Strengths from 0 (off) to 1. */
  light: number;
  color: number;
  dust: boolean;
  background: 'keep' | 'blur' | 'plain';
};
export const NO_CHANGES: Settings = { light: 0, color: 0, dust: false, background: 'keep' };

type Curve = Uint8ClampedArray;
const PLAIN = [244, 241, 236]; // Soft paper white
const NOTICEABLE = 4; // Out of 255

const luma = (data: Uint8ClampedArray, i: number) => data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;

/** Darkest, middle and brightest level, ignoring stray pixels at the ends. */
function levels(count: number, valueAt: (pixel: number) => number) {
  const histogram = new Uint32Array(256);
  for (let i = 0; i < count; i++) histogram[Math.round(valueAt(i))]++;
  const at = (share: number) => {
    let left = share * count;
    let level = 0;
    while (level < 255 && (left -= histogram[level]) > 0) level++;
    return level;
  };
  return { low: at(0.005), middle: at(0.5), high: at(0.995) };
}

function curve(low: number, high: number, gamma: number, strength: number): Curve {
  const result = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    const stretched = Math.min(Math.max((v - low) / (high - low), 0), 1) ** gamma * 255;
    result[v] = v + (stretched - v) * strength;
  }
  return result;
}

/** Applies one curve per channel. Returns false if the change would not be seen. */
function applyCurves({ data }: Pixels, curves: [Curve, Curve, Curve]): boolean {
  if (curves.every((c) => c.every((to, from) => Math.abs(to - from) <= NOTICEABLE))) return false;
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) data[i + c] = curves[c][data[i + c]];
  }
  return true;
}

/**
 * Uses the full range from dark to bright. The middle only moves when a photo
 * is clearly under- or overexposed, so skin is not lightened as a side effect.
 */
function fixLight(photo: Pixels, strength: number): boolean {
  const { low, middle, high } = levels(photo.data.length / 4, (i) => luma(photo.data, i * 4));
  const black = Math.min(low, 60);
  const white = Math.max(high, 130, black + 100);
  const now = Math.min(Math.max((middle - black) / (white - black), 0.02), 0.98);
  const wanted = Math.min(Math.max(now, 0.33), 0.68);
  const gamma = Math.min(Math.max(Math.log(wanted) / Math.log(now), 0.55), 1.6);
  const fix = curve(black, white, gamma, strength);
  return applyCurves(photo, [fix, fix, fix]);
}

/** Old prints fade unevenly by colour. Stretching each one removes the tint. */
function reviveColor(photo: Pixels, strength: number): boolean {
  const curves = [0, 1, 2].map((c) => {
    const { low, high } = levels(photo.data.length / 4, (i) => photo.data[i * 4 + c]);
    const black = Math.min(low, 110);
    return curve(black, Math.max(high, black + 90), 1, strength);
  });
  return applyCurves(photo, curves as [Curve, Curve, Curve]);
}

/** Average over a square around every point, at the same cost for any radius. */
function boxBlur(source: Float32Array, width: number, height: number, radius: number): Float32Array {
  const pass = (from: Float32Array, lines: number, length: number, lineStep: number, step: number) => {
    const to = new Float32Array(from.length);
    for (let line = 0; line < lines; line++) {
      const start = line * lineStep;
      let sum = 0;
      let n = 0;
      for (let i = 0; i < Math.min(radius, length); i++, n++) sum += from[start + i * step];
      for (let i = 0; i < length; i++) {
        if (i + radius < length) {
          sum += from[start + (i + radius) * step];
          n++;
        }
        if (i > radius) {
          sum -= from[start + (i - radius - 1) * step];
          n--;
        }
        to[start + i * step] = sum / n;
      }
    }
    return to;
  };
  return pass(pass(source, height, width, width, 1), width, height, 1, width);
}

/** Median brightness around every pixel, with a sliding histogram. */
function medianLuma(light: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const result = new Uint8Array(light.length);
  const histogram = new Uint16Array(256);
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius);
    const bottom = Math.min(height - 1, y + radius);
    histogram.fill(0);
    let median = 0;
    let below = 0; // Pixels darker than the median
    let count = 0;
    const column = (x: number, change: 1 | -1) => {
      for (let row = top; row <= bottom; row++) {
        const value = light[row * width + x];
        histogram[value] += change;
        if (value < median) below += change;
        count += change;
      }
    };
    for (let x = 0; x < Math.min(radius, width); x++) column(x, 1);
    for (let x = 0; x < width; x++) {
      if (x + radius < width) column(x + radius, 1);
      if (x > radius) column(x - radius - 1, -1);
      const half = count >> 1;
      while (below > half) below -= histogram[--median];
      while (below + histogram[median] <= half) below += histogram[median++];
      result[y * width + x] = median;
    }
  }
  return result;
}

/** Fills specks and thin lines that stand out from smooth surroundings. */
function removeDust(photo: Pixels): boolean {
  const { data, width, height } = photo;
  const count = width * height;
  const radius = Math.max(1, Math.round(Math.max(width, height) / 600));
  const light = new Uint8Array(count);
  for (let i = 0; i < count; i++) light[i] = Math.round(luma(data, i * 4));
  const median = medianLuma(light, width, height, radius);
  const difference = new Float32Array(count);
  for (let i = 0; i < count; i++) difference[i] = Math.abs(light[i] - median[i]);
  // Grass, hair and fabric differ everywhere, so they need far more to count as dust.
  const texture = boxBlur(difference, width, height, radius * 5);
  const core = new Uint8Array(count);
  let found = 0;
  for (let i = 0; i < count; i++) {
    if (difference[i] <= 24 + texture[i] * 3) continue;
    core[i] = 1;
    found++;
  }
  if (!found) return false;

  // Include the soft rim around each speck.
  const marked = new Uint8Array(count);
  const rim = Math.ceil(radius / 2);
  for (let i = 0; i < count; i++) {
    if (!core[i]) continue;
    const x = i % width;
    const y = (i - x) / width;
    for (let v = Math.max(0, y - rim); v <= Math.min(height - 1, y + rim); v++) {
      for (let u = Math.max(0, x - rim); u <= Math.min(width - 1, x + rim); u++) marked[v * width + u] = 1;
    }
  }
  const original = data.slice();
  const reach = radius * 2 + 1;
  for (let i = 0; i < count; i++) {
    if (!marked[i]) continue;
    const x = i % width;
    const y = (i - x) / width;
    const near: number[] = [];
    for (let v = Math.max(0, y - reach); v <= Math.min(height - 1, y + reach); v++) {
      for (let u = Math.max(0, x - reach); u <= Math.min(width - 1, x + reach); u++) {
        const at = v * width + u;
        if (!marked[at]) near.push(at);
      }
    }
    if (!near.length) continue;
    near.sort((a, b) => light[a] - light[b]);
    const middle = near.slice(near.length >> 2, Math.ceil(near.length * 0.75));
    for (let c = 0; c < 3; c++) {
      data[i * 4 + c] = middle.reduce((sum, at) => sum + original[at * 4 + c], 0) / middle.length;
    }
  }
  return true;
}

/** Reads a small grid at any size, smoothly. */
function sampler(grid: { data: Float32Array; width: number; height: number }, width: number, height: number) {
  const { data, width: w, height: h } = grid;
  return (x: number, y: number) => {
    const gx = Math.min(Math.max(((x + 0.5) * w) / width - 0.5, 0), w - 1);
    const gy = Math.min(Math.max(((y + 0.5) * h) / height - 0.5, 0), h - 1);
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = Math.min(x0 + 1, w - 1);
    const y1 = Math.min(y0 + 1, h - 1);
    const fx = gx - x0;
    const fy = gy - y0;
    return (
      (data[y0 * w + x0] * (1 - fx) + data[y0 * w + x1] * fx) * (1 - fy) +
      (data[y1 * w + x0] * (1 - fx) + data[y1 * w + x1] * fx) * fy
    );
  };
}

/** Share of the photo covered by people. */
export const personShare = (mask: Mask) =>
  mask.data.reduce((sum, value) => sum + (value > 0.5 ? 1 : 0), 0) / mask.data.length;

/**
 * Cleans up a rough cut-out: drops stray patches, then makes its outline follow
 * edges in the photo (a guided filter).
 */
export function refineMask(photo: Pixels, rough: Mask): Mask {
  const { width, height } = photo;
  const count = width * height;
  const roughAt = sampler(rough, width, height);
  const mask = new Float32Array(count);
  for (let i = 0; i < count; i++) mask[i] = roughAt(i % width, Math.floor(i / width));

  // Patches much smaller than the largest person are mistakes, not people.
  const patch = new Int32Array(count).fill(-1);
  const sizes: number[] = [];
  const queue = new Int32Array(count);
  for (let start = 0; start < count; start++) {
    if (patch[start] >= 0 || mask[start] < 0.5) continue;
    let end = 1;
    queue[0] = start;
    patch[start] = sizes.length;
    for (let next = 0; next < end; next++) {
      const i = queue[next];
      const x = i % width;
      for (const to of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (to < 0 || to >= count || patch[to] >= 0 || mask[to] < 0.5) continue;
        patch[to] = sizes.length;
        queue[end++] = to;
      }
    }
    sizes.push(end);
  }
  const largest = sizes.reduce((a, b) => Math.max(a, b), 0);
  for (let i = 0; i < count; i++) {
    if (patch[i] >= 0 && sizes[patch[i]] < largest * 0.05) mask[i] = 0;
  }

  const guide = new Float32Array(count);
  for (let i = 0; i < count; i++) guide[i] = luma(photo.data, i * 4) / 255;
  const radius = Math.max(1, Math.round(Math.max(width, height) / 130));
  const average = (values: Float32Array) => boxBlur(values, width, height, radius);
  const meanGuide = average(guide);
  const meanMask = average(mask);
  const both = average(guide.map((g, i) => g * mask[i]));
  const squared = average(guide.map((g) => g * g));
  const slope = both.map((v, i) => (v - meanGuide[i] * meanMask[i]) / (squared[i] - meanGuide[i] ** 2 + 0.002));
  const offset = meanMask.map((m, i) => m - slope[i] * meanGuide[i]);
  const slopes = average(slope);
  const offsets = average(offset);
  return {
    data: guide.map((g, i) => Math.min(Math.max(slopes[i] * g + offsets[i], 0), 1)),
    width,
    height,
  };
}

function cleanBackground(photo: Pixels, mask: Mask, style: 'blur' | 'plain') {
  const { data, width, height } = photo;
  const personAt = sampler(mask, width, height);
  let backdrop: ((x: number, y: number) => number)[] | null = null;

  if (style === 'blur') {
    // A blur has no detail, so a small copy will do. People are weighted out,
    // or their colours would glow around them.
    const scale = Math.min(1, 320 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const weight = new Float32Array(w * h);
    const colors = [0, 1, 2].map(() => new Float32Array(w * h));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = Math.min(h - 1, Math.floor((y * h) / height)) * w + Math.min(w - 1, Math.floor((x * w) / width));
        const share = (1 - personAt(x, y)) ** 2 + 0.0001;
        weight[at] += share;
        for (let c = 0; c < 3; c++) colors[c][at] += data[(y * width + x) * 4 + c] * share;
      }
    }
    const soften = (grid: Float32Array) => {
      let result = grid;
      for (let i = 0; i < 3; i++) result = boxBlur(result, w, h, Math.max(1, Math.round(Math.max(w, h) / 64)));
      return result;
    };
    const weights = soften(weight);
    backdrop = colors.map((color) => {
      const soft = soften(color);
      return sampler({ data: soft.map((sum, i) => sum / weights[i]), width: w, height: h }, width, height);
    });
  }

  // Leftovers show up on a plain background, but hardly on a blurred one.
  const [from, to] = style === 'plain' ? [0.5, 0.85] : [0.3, 0.8];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = Math.min(Math.max((personAt(x, y) - from) / (to - from), 0), 1);
      const keep = edge * edge * (3 - 2 * edge);
      if (keep === 1) continue;
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const behind = backdrop ? backdrop[c](x, y) : PLAIN[c];
        data[i + c] = behind + (data[i + c] - behind) * keep;
      }
    }
  }
}

export type Result = { photo: Pixels; changed: { light: boolean; color: boolean; dust: boolean } };

/** A corrected copy. The mask is needed only to change the background. */
export function enhance(source: Pixels, settings: Settings, mask: Mask | null): Result {
  // Not a spread: the browser's ImageData would lose its width and height.
  const photo = { data: source.data.slice(), width: source.width, height: source.height };
  // Dust first: a white speck would otherwise count as the brightest point.
  const dust = settings.dust && removeDust(photo);
  const color = settings.color > 0 && reviveColor(photo, settings.color);
  const light = settings.light > 0 && fixLight(photo, settings.light);
  if (settings.background !== 'keep' && mask) cleanBackground(photo, mask, settings.background);
  return { photo, changed: { light, color, dust } };
}
