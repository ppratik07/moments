/**
 * Draws a booth photo. The on-screen preview and the submitted file use the
 * same code, so guests get exactly what they saw.
 *
 * Filters are applied per pixel: canvas `ctx.filter` does not work in Safari.
 */
export const OUTPUT_SIZE = 1200;

// Rows of r, g, b multipliers and an offset, for each output channel.
type Matrix = [number, number, number, number][];

export const FILTERS = [
  { id: 'none', label: 'Original', matrix: null },
  {
    id: 'mono',
    label: 'Mono',
    matrix: [[0.33, 0.65, 0.12, -10], [0.33, 0.65, 0.12, -10], [0.33, 0.65, 0.12, -10]],
  },
  {
    id: 'warm',
    label: 'Warm',
    matrix: [[1.1, 0.04, 0, 8], [0.02, 1.02, 0, 3], [0, 0, 0.86, 0]],
  },
  {
    id: 'cool',
    label: 'Cool',
    matrix: [[0.9, 0, 0, 0], [0, 1, 0.03, 2], [0, 0.04, 1.1, 8]],
  },
  {
    id: 'vintage',
    label: 'Vintage',
    matrix: [[0.6, 0.35, 0.1, 22], [0.2, 0.7, 0.08, 14], [0.16, 0.3, 0.46, 12]],
  },
  {
    id: 'vivid',
    label: 'Vivid',
    matrix: [[1.35, -0.22, -0.06, -4], [-0.1, 1.24, -0.06, -4], [-0.1, -0.22, 1.4, -4]],
  },
] as const satisfies readonly { id: string; label: string; matrix: Matrix | null }[];

export const FRAMES = [
  { id: 'none', label: 'No frame' },
  { id: 'classic', label: 'Classic' },
  { id: 'polaroid', label: 'Polaroid' },
  { id: 'gold', label: 'Gold' },
  { id: 'film', label: 'Film' },
  { id: 'party', label: 'Party' },
] as const;

export type FilterId = (typeof FILTERS)[number]['id'];
export type FrameId = (typeof FRAMES)[number]['id'];

/** Centre-crops a video frame or image to a square canvas. */
export function toSquare(source: CanvasImageSource, width: number, height: number) {
  const side = Math.min(width, height);
  if (!side) throw new Error('That photo could not be read.');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(side, OUTPUT_SIZE);
  canvas
    .getContext('2d')!
    .drawImage(source, (width - side) / 2, (height - side) / 2, side, side, 0, 0, canvas.width, canvas.width);
  return canvas;
}

export async function fileToSquare(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    // Browsers apply the photo's rotation here, and the canvas drops its GPS data.
    return toSquare(image, image.naturalWidth, image.naturalHeight);
  } catch {
    throw new Error('That photo could not be opened. Please try a JPEG or PNG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function applyFilter(ctx: CanvasRenderingContext2D, size: number, id: FilterId) {
  const matrix = FILTERS.find((f) => f.id === id)?.matrix;
  if (!matrix) return;
  const image = ctx.getImageData(0, 0, size, size);
  const { data } = image; // Clamps to 0-255 on write
  const [r, g, b] = matrix;
  for (let i = 0; i < data.length; i += 4) {
    const red = data[i];
    const green = data[i + 1];
    const blue = data[i + 2];
    data[i] = red * r[0] + green * r[1] + blue * r[2] + r[3];
    data[i + 1] = red * g[0] + green * g[1] + blue * g[2] + g[3];
    data[i + 2] = red * b[0] + green * b[1] + blue * b[2] + b[3];
  }
  ctx.putImageData(image, 0, 0);
}

function border(ctx: CanvasRenderingContext2D, size: number, inset: number, width: number, color: string) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width * size;
  const edge = (inset + width / 2) * size;
  ctx.strokeRect(edge, edge, size - 2 * edge, size - 2 * edge);
}

function label(ctx: CanvasRenderingContext2D, size: number, text: string, y: number, color: string) {
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let fontSize = 0.06 * size;
  const font = () => (ctx.font = `italic ${fontSize}px Georgia, "Times New Roman", serif`);
  font();
  const available = 0.84 * size;
  const width = ctx.measureText(text).width;
  if (width > available) {
    fontSize = Math.max(fontSize * (available / width), 0.03 * size);
    font();
  }
  ctx.fillText(text, size / 2, y * size, available);
}

function drawFrame(ctx: CanvasRenderingContext2D, size: number, id: FrameId, eventName: string) {
  switch (id) {
    case 'classic':
      border(ctx, size, 0, 0.045, '#ffffff');
      border(ctx, size, 0.045, 0.004, '#cfc6bf');
      break;
    case 'polaroid':
      border(ctx, size, 0, 0.05, '#fffdf8');
      ctx.fillStyle = '#fffdf8';
      ctx.fillRect(0, 0.84 * size, size, 0.16 * size);
      label(ctx, size, eventName, 0.915, '#3d312b');
      break;
    case 'gold': {
      const gold = ctx.createLinearGradient(0, 0, size, size);
      ['#8a6417', '#f3d98b', '#b8862b', '#f8e7ae', '#8a6417'].forEach((color, i) =>
        gold.addColorStop(i / 4, color)
      );
      ctx.fillStyle = gold;
      const w = 0.04 * size;
      ctx.fillRect(0, 0, size, w);
      ctx.fillRect(0, size - w, size, w);
      ctx.fillRect(0, 0, w, size);
      ctx.fillRect(size - w, 0, w, size);
      border(ctx, size, 0.055, 0.005, '#f3d98b');
      break;
    }
    case 'film': {
      const band = 0.1 * size;
      ctx.fillStyle = '#161412';
      ctx.fillRect(0, 0, size, band);
      ctx.fillRect(0, size - band, size, band);
      ctx.fillStyle = '#f4efe6';
      for (let i = 0; i < 12; i++) {
        const x = ((i + 0.25) / 12) * size;
        ctx.fillRect(x, 0.03 * size, 0.042 * size, 0.04 * size);
        ctx.fillRect(x, size - 0.07 * size, 0.042 * size, 0.04 * size);
      }
      break;
    }
    case 'party': {
      const colors = ['#e4572e', '#f3a712', '#2a9d8f', '#577590', '#d264b6'];
      border(ctx, size, 0, 0.075, '#fff6ec');
      // Fixed pattern, so the preview and the final photo match.
      for (let i = 0; i < 112; i++) {
        const along = ((i % 28) + 0.5) / 28;
        const across = 0.018 + ((i * 37) % 41) / 1000;
        const [x, y] = [[along, across], [along, 1 - across], [across, along], [1 - across, along]][Math.floor(i / 28)];
        ctx.fillStyle = colors[(i * 3) % colors.length];
        ctx.beginPath();
        ctx.arc(x * size, y * size, (0.005 + ((i * 7) % 5) / 1000) * size, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }
}

export function renderPhoto(
  target: HTMLCanvasElement,
  source: HTMLCanvasElement,
  options: { size: number; filter: FilterId; frame: FrameId; eventName: string }
) {
  const { size, filter, frame, eventName } = options;
  target.width = target.height = size;
  const ctx = target.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, size, size);
  applyFilter(ctx, size, filter);
  drawFrame(ctx, size, frame, eventName);
}

export const toJpeg = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not save your photo. Please try again.'))),
      'image/jpeg',
      0.9
    )
  );
