import { HTTP_BACKEND } from '@/utils/config';
import { ApiError } from '@/lib/spaces/api';

export type BoothPhoto = { name: string; caption: string; imageUrl: string; createdAt: string };
export type OwnedBoothPhoto = BoothPhoto & { id: string };
export type Booth = { eventName: string; photos: BoothPhoto[] };
export type OwnedBooth = { eventName: string; token: string | null; photos: OwnedBoothPhoto[] };

export async function submitPhoto(
  token: string,
  photo: Blob,
  name: string,
  caption: string
): Promise<BoothPhoto> {
  const body = new FormData();
  body.set('name', name);
  body.set('caption', caption);
  body.set('photo', photo, 'booth.jpg');
  let response: Response;
  try {
    response = await fetch(`${HTTP_BACKEND}/api/booth/${encodeURIComponent(token)}/photos`, {
      method: 'POST',
      body,
    });
  } catch {
    throw new ApiError(0, 'Could not send your photo. Check your connection and try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error || 'Something went wrong');
  return data.photo;
}
