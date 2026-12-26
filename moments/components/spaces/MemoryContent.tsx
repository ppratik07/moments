'use client';

import { mediaUrl, type Hotspot } from '@/lib/spaces/api';

export const TYPE_LABELS = {
  text: 'A message',
  image: 'A photograph',
  audio: 'A recording',
  video: 'A video',
} as const;

export function MemoryContent({ hotspot, session }: { hotspot: Hotspot; session: string }) {
  const src = hotspot.assetId ? mediaUrl(hotspot.assetId, session) : null;
  return (
    <div className="flex flex-col gap-4">
      {src && hotspot.type === 'image' && (
        // Authorised, short-lived URL: next/image must not cache or re-host it.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={hotspot.title} className="max-h-[55dvh] w-full rounded-xl bg-[var(--color-surface-container)] object-contain" />
      )}
      {src && hotspot.type === 'video' && (
        <video key={src} src={src} controls playsInline preload="metadata" className="max-h-[55dvh] w-full rounded-xl bg-black">
          Your browser cannot play this video.
        </video>
      )}
      {src && hotspot.type === 'audio' && (
        <div className="rounded-xl bg-[var(--color-primary-fixed)] p-4">
          <audio key={src} src={src} controls preload="metadata" className="w-full">
            Your browser cannot play this recording.
          </audio>
        </div>
      )}
      {hotspot.body && (
        <p
          className={
            hotspot.type === 'text'
              ? 'font-title-editorial whitespace-pre-wrap break-words rounded-xl border border-[var(--color-outline-variant)]/60 bg-[var(--color-surface-container-lowest)] p-6 text-[var(--color-on-surface)]'
              : 'font-body-md whitespace-pre-wrap break-words text-[var(--color-on-surface-variant)]'
          }
        >
          {hotspot.body}
        </p>
      )}
    </div>
  );
}
