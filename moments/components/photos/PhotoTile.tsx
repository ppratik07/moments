import { MAX_PER_PAGE, type PlannedPage } from '@/lib/photos/group';
import type { SortedPhoto } from '@/lib/photos/prepare';

type Props = {
  photo: SortedPhoto;
  number: number;
  duplicateOf: number | null;
  /** Null while the photo is not on any page. */
  pageId: string | null;
  pages: PlannedPage[];
  disabled: boolean;
  onMove: (target: string) => void;
};

export function PhotoTile({ photo, number, duplicateOf, pageId, pages, disabled, onMove }: Props) {
  return (
    <li className="min-w-0">
      <div className="relative">
        {/* A local preview, so next/image has nothing to optimise. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo.thumbnailUrl}
          alt={`Photo ${number}, ${photo.file.name}`}
          className="aspect-square w-full rounded-lg bg-[var(--color-surface-container)] object-cover"
        />
        <span aria-hidden className="absolute left-1.5 top-1.5 rounded-full bg-black/70 px-2 text-xs leading-5 text-white">
          {number}
        </span>
      </div>
      {duplicateOf !== null && (
        <p className="mt-1 rounded bg-[var(--color-secondary-fixed)] px-2 py-0.5 text-xs text-[var(--color-on-secondary-fixed)]">
          Looks like photo {duplicateOf}
        </p>
      )}
      <select
        aria-label={`Move photo ${number}`}
        value={pageId ?? 'out'}
        disabled={disabled}
        onChange={(e) => onMove(e.target.value)}
        className="mt-1 min-h-[44px] w-full rounded-lg border border-[var(--color-outline-variant)] bg-[var(--color-surface-container-low)] px-2 text-base sm:text-sm"
      >
        {pages.map((page, i) => {
          const full = page.id !== pageId && page.photoIds.length >= MAX_PER_PAGE;
          return (
            <option key={page.id} value={page.id} disabled={full}>
              Page {i + 1}
              {full ? ' (full)' : ''}
            </option>
          );
        })}
        <option value="new">New page</option>
        <option value="out">Not in the book</option>
      </select>
    </li>
  );
}
