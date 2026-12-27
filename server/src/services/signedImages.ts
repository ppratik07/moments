import { publicImageUrlForKey, signedDownloadUrl, useLocalFileStorage } from "../storage";
import { stripQueryParams } from "../utils/stripQueryParams";

/**
 * A temporary link to a stored photo, given its public URL or its key. Files
 * kept on this computer are served as they are; there is nothing to sign.
 */
export async function signedImageUrl(url: string): Promise<string> {
  if (useLocalFileStorage()) return /^https?:\/\//i.test(url) ? url : publicImageUrlForKey(url);
  const keyMatch = url.match(/memorylane\/(.+)$/);
  return signedDownloadUrl(keyMatch ? keyMatch[1] : url);
}

/** Swaps a photo component's URL for a signed one; blank if that fails. */
export async function withSignedPhoto<T extends { type: string; imageUrl: string | null }>(
  component: T
): Promise<T> {
  if (component.type !== "photo" || !component.imageUrl) return component;
  const url = stripQueryParams(component.imageUrl);
  try {
    return { ...component, imageUrl: await signedImageUrl(url) };
  } catch (error) {
    console.error("Error generating signed URL for", url, ":", error);
    return { ...component, imageUrl: "" };
  }
}
