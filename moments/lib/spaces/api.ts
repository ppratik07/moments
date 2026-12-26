import axios from 'axios';
import { HTTP_BACKEND } from '@/utils/config';

export type HotspotType = 'text' | 'image' | 'audio' | 'video';

export type Hotspot = {
  id: string;
  type: HotspotType;
  yaw: number;
  pitch: number;
  title: string;
  body: string | null;
  assetId: string | null;
};

export type Space = {
  id: string;
  title: string;
  description: string | null;
  initialYaw: number;
  initialPitch: number;
  panorama: { id: string; width: number | null; height: number | null } | null;
  hotspots: Hotspot[];
};

export type ShareState = { token: string; hasPassword: boolean } | null;
export type OwnedSpace = Space & { projectId: string | null; share: ShareState };

export type SpaceSummary = {
  id: string;
  title: string;
  description: string | null;
  createdAt: string;
  hotspotCount: number;
  shared: boolean;
  thumbnailAssetId: string | null;
  mediaToken: string | null;
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const mediaUrl = (assetId: string, session: string) =>
  `${HTTP_BACKEND}/api/media/${assetId}?s=${encodeURIComponent(session)}`;

export async function api<T>(
  path: string,
  options: { method?: string; token?: string | null; body?: unknown } = {}
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${HTTP_BACKEND}${path}`, {
      method: options.method ?? 'GET',
      cache: 'no-store',
      headers: {
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Could not reach MemoryLane. Check your connection and try again.');
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(response.status, data.error || data.message || 'Something went wrong');
  }
  return data as T;
}

export async function uploadAsset(
  spaceId: string,
  kind: 'panorama' | 'image' | 'audio' | 'video',
  file: Blob,
  token: string,
  options: { width?: number; height?: number; onProgress?: (percent: number) => void } = {}
): Promise<string> {
  try {
    const response = await axios.post(`${HTTP_BACKEND}/api/spaces/${spaceId}/assets`, file, {
      params: { kind, width: options.width, height: options.height },
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
      },
      onUploadProgress: (e) => {
        if (e.total) options.onProgress?.(Math.round((e.loaded / e.total) * 100));
      },
    });
    return response.data.assetId;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      throw new ApiError(
        error.response?.status ?? 0,
        error.response?.data?.error || 'Upload failed. Please try again.'
      );
    }
    throw error;
  }
}
