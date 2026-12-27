import { getImageUrl } from '@/helpers/getImageUrl';
import { ApiError } from '@/lib/spaces/api';
import { HTTP_BACKEND } from '@/utils/config';
import { newPage, type PlannedPage } from './group';
import { toUploadable, type SortedPhoto } from './prepare';

export const MAX_PHOTOS = 40; // Same as the server

async function send<T>(path: string, body: BodyInit, headers?: HeadersInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${HTTP_BACKEND}${path}`, { method: 'POST', body, headers });
  } catch {
    throw new ApiError(0, 'Could not reach MemoryLane. Check your connection and try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error || 'Something went wrong');
  return data as T;
}

export async function planByScene(projectId: string, photos: SortedPhoto[]): Promise<PlannedPage[]> {
  const body = new FormData();
  photos.forEach((photo) => body.append('photos', photo.thumbnail, 'photo.jpg'));
  const { scenes } = await send<{
    scenes: { name: string; pages: { photos: number[]; reason: string }[] }[];
  }>(`/api/projects/${encodeURIComponent(projectId)}/photo-sort`, body);
  return scenes.flatMap((scene) =>
    scene.pages.map((page) =>
      newPage(scene.name, page.photos.map((number) => photos[number - 1].id), page.reason)
    )
  );
}

export async function uploadPhoto(file: File): Promise<string> {
  const photo = await toUploadable(file);
  const { key, url } = await send<{ key: string; url?: string }>(
    '/api/upload-contribution-image',
    photo,
    { 'Content-Type': photo.type }
  );
  const imageUrl = url || getImageUrl(key);
  if (!imageUrl) throw new Error('Something went wrong');
  return imageUrl;
}
