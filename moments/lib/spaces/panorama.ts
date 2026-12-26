import { uploadAsset, api } from './api';

// Widest texture that current phones can display.
const MAX_WIDTH = 8192;
const MAX_BYTES = 25 * 1024 * 1024;

function toJpeg(source: ImageBitmap, width: number, quality: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round((source.height * width) / source.width);
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not process that image'))),
      'image/jpeg',
      quality
    )
  );
}

async function preparePanorama(file: File) {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('That image could not be read. Please use a JPEG, PNG or WebP panorama.');
  }
  try {
    const keep =
      /^image\/(jpeg|png|webp)$/.test(file.type) &&
      bitmap.width <= MAX_WIDTH &&
      file.size <= MAX_BYTES;
    const width = Math.min(bitmap.width, MAX_WIDTH);
    return {
      image: keep ? (file as Blob) : await toJpeg(bitmap, width, 0.9),
      width,
      height: Math.round((bitmap.height * width) / bitmap.width),
      thumbnail: await toJpeg(bitmap, Math.min(bitmap.width, 800), 0.8),
    };
  } finally {
    bitmap.close();
  }
}

/** Uploads a panorama plus its card thumbnail and attaches both to the space. */
export async function setPanorama<T>(
  spaceId: string,
  file: File,
  getToken: () => Promise<string | null>,
  onProgress: (percent: number) => void
): Promise<T> {
  const prepared = await preparePanorama(file);
  // Fetched per request: Clerk tokens expire in about a minute.
  const fresh = async () => (await getToken()) ?? '';
  const panoramaAssetId = await uploadAsset(spaceId, 'panorama', prepared.image, await fresh(), {
    width: prepared.width,
    height: prepared.height,
    onProgress,
  });
  const thumbnailAssetId = await uploadAsset(spaceId, 'image', prepared.thumbnail, await fresh());
  return api<T>(`/api/spaces/${spaceId}`, {
    method: 'PATCH',
    token: await fresh(),
    body: { panoramaAssetId, thumbnailAssetId },
  });
}
