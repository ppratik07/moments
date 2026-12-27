import { exifDate } from './exif';
import type { SortablePhoto } from './group';

export type SortedPhoto = SortablePhoto & {
  file: File;
  /** False if only the file's own date was available, which may be a download date. */
  dateIsFromCamera: boolean;
  /** Small JPEG copy, shown on screen and used for scene sorting. */
  thumbnail: Blob;
  thumbnailUrl: string;
};

const THUMBNAIL_SIDE = 384;
const UPLOAD_LIMIT = 5 * 1024 * 1024; // Set by the server
const UPLOAD_SIDE = 2400;
const HASH_SIDE = 9;

async function withImage<T>(file: Blob, read: (image: HTMLImageElement) => T | Promise<T>): Promise<T> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return await read(image);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function draw(source: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff'; // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

export const fit = (image: HTMLImageElement, side: number) => {
  const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight));
  return draw(image, image.naturalWidth * scale, image.naturalHeight * scale);
};

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not read photo'))), 'image/jpeg', quality)
  );

/** Difference hash: is each point brighter than its neighbour to the right, and below? */
function describe(source: HTMLCanvasElement): Pick<SortablePhoto, 'look' | 'color'> {
  const { data } = draw(source, HASH_SIDE, HASH_SIDE).ctx.getImageData(0, 0, HASH_SIDE, HASH_SIDE);
  const total = [0, 0, 0];
  const light: number[] = [];
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) total[c] += data[i + c];
    light.push(data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11);
  }
  let bits = '';
  for (const step of [1, HASH_SIDE]) {
    for (let y = 0; y < HASH_SIDE - 1; y++) {
      for (let x = 0; x < HASH_SIDE - 1; x++) {
        const at = y * HASH_SIDE + x;
        bits += light[at] > light[at + step] ? '1' : '0';
      }
    }
  }
  return {
    look: bits.replace(/.{4}/g, (four) => parseInt(four, 2).toString(16)),
    color: total.map((sum) => sum / light.length) as [number, number, number],
  };
}

async function fingerprint(buffer: ArrayBuffer): Promise<string | null> {
  if (!crypto.subtle) return null; // Only available over HTTPS and on localhost
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

let nextId = 0;

/** Reads one photo in the browser. Nothing is sent anywhere. */
export async function preparePhoto(file: File): Promise<SortedPhoto> {
  const buffer = await file.arrayBuffer();
  const taken = exifDate(buffer);
  return withImage(file, async (image) => {
    const { canvas } = fit(image, THUMBNAIL_SIDE);
    const thumbnail = await toJpeg(canvas, 0.7);
    return {
      id: `photo-${++nextId}`,
      file,
      takenAt: taken ?? new Date(file.lastModified),
      dateIsFromCamera: taken !== null,
      ...describe(canvas),
      fingerprint: await fingerprint(buffer),
      pixels: image.naturalWidth * image.naturalHeight,
      thumbnail,
      thumbnailUrl: URL.createObjectURL(thumbnail),
    };
  });
}

/** Opens an uploaded photo so that its pixels can be read. */
export async function openPhoto(url: string): Promise<HTMLImageElement> {
  const load = async (address: string) => {
    const response = await fetch(address);
    if (!response.ok) throw new Error('Could not open photo');
    // The pixels stay readable because the photo now comes from this page.
    return withImage(await response.blob(), (image) => image);
  };
  try {
    return await load(url);
  } catch {
    // The photo store may not let other sites read it. This site's image proxy can.
    return load(`/_next/image?url=${encodeURIComponent(url)}&w=2048&q=90`);
  }
}

/** A JPEG small enough for the server to accept. */
export async function toUploadJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  for (const quality of [0.92, 0.85, 0.75]) {
    const photo = await toJpeg(canvas, quality);
    if (photo.size <= UPLOAD_LIMIT) return photo;
  }
  return toJpeg(canvas, 0.6);
}

/** The original file, or a smaller JPEG if it is too large or not shown by every browser. */
export async function toUploadable(file: File): Promise<Blob> {
  if (file.size <= UPLOAD_LIMIT && /^image\/(jpeg|png|webp|gif)$/.test(file.type)) return file;
  return withImage(file, (image) => toJpeg(fit(image, UPLOAD_SIDE).canvas, 0.88));
}
