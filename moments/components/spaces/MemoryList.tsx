'use client';

import type { Hotspot } from '@/lib/spaces/api';
import { TYPE_LABELS } from './MemoryContent';

/** Every memory in the space, for visitors who would rather not hunt. */
export function MemoryList({ hotspots, onSelect }: { hotspots: Hotspot[]; onSelect: (hotspot: Hotspot) => void }) {
  if (!hotspots.length) {
    return <p className="font-body-md text-[var(--color-on-surface-variant)]">No memories have been placed here yet.</p>;
  }
  return (
    <ul className="flex flex-col gap-2">
      {hotspots.map((hotspot) => (
        <li key={hotspot.id}>
          <button
            type="button"
            onClick={() => onSelect(hotspot)}
            className="w-full rounded-xl border border-[var(--color-outline-variant)]/60 bg-[var(--color-surface-container-lowest)] px-4 py-3 text-left transition-colors hover:border-[var(--color-primary)]"
          >
            <span className="font-label-lg block break-words text-[var(--color-on-surface)]">{hotspot.title}</span>
            <span className="font-body-sm text-[var(--color-on-surface-variant)]">{TYPE_LABELS[hotspot.type]}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
