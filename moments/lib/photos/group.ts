/** Sorting logic with no browser dependencies, so it can be tested on its own. */
export const MAX_PER_PAGE = 4;

export type SortablePhoto = {
  id: string;
  takenAt: Date;
  /** 128-bit perceptual hash as 32 hex digits. */
  look: string;
  /** Average red, green and blue, 0-255. */
  color: [number, number, number];
  /** SHA-256 of the file, when the browser can compute it. */
  fingerprint: string | null;
  pixels: number;
};

export type PlannedPage = { id: string; title: string; reason: string; photoIds: string[] };

let nextId = 0;
export const newPage = (title: string, photoIds: string[], reason = ''): PlannedPage => ({
  id: `plan-${++nextId}`,
  title,
  reason,
  photoIds,
});

/** Splits evenly, so five photos become 3 + 2 and not 4 + 1. */
export function splitIntoPages<T>(items: T[]): T[][] {
  const pages: T[][] = [];
  const count = Math.ceil(items.length / MAX_PER_PAGE);
  let start = 0;
  for (let i = 0; i < count; i++) {
    const end = start + Math.ceil((items.length - start) / (count - i));
    pages.push(items.slice(start, end));
    start = end;
  }
  return pages;
}

export function planByDate(photos: SortablePhoto[]): PlannedPage[] {
  const days = new Map<string, SortablePhoto[]>();
  for (const photo of [...photos].sort((a, b) => a.takenAt.getTime() - b.takenAt.getTime())) {
    const day = photo.takenAt.toDateString();
    days.set(day, [...(days.get(day) ?? []), photo]);
  }
  return [...days.values()].flatMap((day) => {
    const title = day[0].takenAt.toLocaleDateString(undefined, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return splitIntoPages(day).map((page) => newPage(title, page.map((p) => p.id)));
  });
}

function differentBits(a: string, b: string): number {
  let count = 0;
  for (let i = 0; i < a.length; i++) {
    let bits = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    for (; bits; bits >>= 1) count += bits & 1;
  }
  return count;
}

const MAX_DIFFERENT_BITS = 12;
const MAX_COLOR_DIFFERENCE = 20;

export function looksSame(a: SortablePhoto, b: SortablePhoto): boolean {
  if (a.fingerprint && a.fingerprint === b.fingerprint) return true;
  return (
    a.color.every((value, i) => Math.abs(value - b.color[i]) <= MAX_COLOR_DIFFERENCE) &&
    differentBits(a.look, b.look) <= MAX_DIFFERENT_BITS
  );
}

/**
 * Maps each likely duplicate to the photo it repeats. The largest copy counts
 * as the original. Photos are compared with originals only, so a slow burst
 * cannot chain into one big group.
 */
export function findDuplicates(photos: SortablePhoto[]): Map<string, string> {
  const originals: SortablePhoto[] = [];
  const duplicates = new Map<string, string>();
  for (const photo of [...photos].sort((a, b) => b.pixels - a.pixels)) {
    const original = originals.find((other) => looksSame(other, photo));
    if (original) duplicates.set(photo.id, original.id);
    else originals.push(photo);
  }
  return duplicates;
}

/** Moves a photo to a page, to a new page ('new') or off every page ('out'). */
export function movePhoto(pages: PlannedPage[], photoId: string, target: string): PlannedPage[] {
  const from = pages.find((page) => page.photoIds.includes(photoId));
  if (from?.id === target) return pages;
  const to = pages.find((page) => page.id === target);
  if (to && to.photoIds.length >= MAX_PER_PAGE) return pages;
  const moved = pages.map((page) => {
    const photoIds = page.photoIds.filter((id) => id !== photoId);
    return { ...page, photoIds: page.id === target ? [...photoIds, photoId] : photoIds };
  });
  if (target === 'new') moved.push(newPage('Your own page', [photoId]));
  return moved.filter((page) => page.photoIds.length > 0);
}

type LayoutLike = { components: { type: string }[] };

/** The layout with exactly this many photos, with or without room for a message. */
export function layoutIndexFor(layouts: LayoutLike[], photoCount: number, withMessage: boolean): number {
  const matches = (message: boolean) =>
    layouts.findIndex(
      ({ components }) =>
        components.filter((c) => c.type === 'photo').length === photoCount &&
        (message
          ? components.some((c) => c.type === 'paragraph')
          : components.every((c) => c.type === 'photo'))
    );
  const preferred = matches(withMessage);
  // There is no photo-only layout for a single photo.
  return preferred >= 0 ? preferred : matches(true);
}
