'use client';

import { useState } from 'react';
import { ImageIcon, Mic, Type, Video } from 'lucide-react';
import { api, uploadAsset, type Hotspot, type HotspotType } from '@/lib/spaces/api';
import { studioFieldClassName, studioLabelClassName } from '@/components/dashboard/StudioAppHeader';
import { WritingHelp } from '@/components/writing/WritingHelp';
import { cn } from '@/lib/utils';
import type { View } from './PanoramaViewer';

const TYPES = [
  { type: 'text', label: 'Message', icon: Type },
  { type: 'image', label: 'Photo', icon: ImageIcon },
  { type: 'audio', label: 'Audio', icon: Mic },
  { type: 'video', label: 'Video', icon: Video },
] as const;

const FILES = {
  image: { label: 'Photograph', accept: 'image/jpeg,image/png,image/webp,image/gif', maxMb: 10 },
  audio: { label: 'Audio recording', accept: 'audio/*', maxMb: 25 },
  video: { label: 'Video', accept: 'video/mp4,video/quicktime,video/webm', maxMb: 100 },
};

type Props = {
  spaceId: string;
  /** Existing memory being edited, or the position for a new one. */
  hotspot?: Hotspot;
  position?: View;
  getToken: () => Promise<string | null>;
  onSaved: (hotspot: Hotspot) => void;
};

export function HotspotForm({ spaceId, hotspot, position, getToken, onSaved }: Props) {
  const [type, setType] = useState<HotspotType>(hotspot?.type ?? 'image');
  const [title, setTitle] = useState(hotspot?.title ?? '');
  const [body, setBody] = useState(hotspot?.body ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const media = type === 'text' ? null : FILES[type];

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!title.trim()) return setError('Please give this memory a title.');
    if (media && !file && !hotspot?.assetId) return setError(`Please choose a file for the ${media.label.toLowerCase()}.`);
    if (media && file && file.size > media.maxMb * 1024 * 1024) {
      return setError(`That file is too large. The limit is ${media.maxMb} MB.`);
    }

    setSaving(true);
    try {
      let assetId: string | undefined;
      if (media && file) {
        setProgress(0);
        assetId = await uploadAsset(spaceId, type as 'image' | 'audio' | 'video', file, (await getToken()) ?? '', {
          onProgress: setProgress,
        });
      }
      const result = await api<{ hotspot: Hotspot }>(
        `/api/spaces/${spaceId}/hotspots${hotspot ? `/${hotspot.id}` : ''}`,
        {
          method: hotspot ? 'PATCH' : 'POST',
          token: await getToken(),
          body: { type, title, body, assetId, ...(hotspot ? {} : position) },
        }
      );
      onSaved(result.hotspot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this memory.');
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      {!hotspot && (
        <fieldset>
          <legend className={studioLabelClassName()}>What would you like to leave here?</legend>
          <div className="grid grid-cols-4 gap-2">
            {TYPES.map(({ type: value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={type === value}
                onClick={() => {
                  setType(value);
                  setFile(null);
                  setError(null);
                }}
                className={cn(
                  'flex flex-col items-center gap-1.5 rounded-xl border py-3 font-label-md transition-colors',
                  type === value
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary-fixed)] text-[var(--color-primary)]'
                    : 'border-[var(--color-outline-variant)] text-[var(--color-on-surface-variant)] hover:bg-[var(--color-surface-container-low)]'
                )}
              >
                <Icon className="h-5 w-5" aria-hidden />
                {label}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {media && (
        <label>
          <span className={studioLabelClassName()}>
            {hotspot?.assetId ? `Replace ${media.label.toLowerCase()} (optional)` : media.label}
          </span>
          <input
            key={type}
            type="file"
            accept={media.accept}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className={cn(studioFieldClassName(), 'file:mr-3 file:rounded-md file:border-0 file:bg-[var(--color-primary-fixed)] file:px-3 file:py-1 file:text-[var(--color-primary)]')}
          />
          <span className="font-body-sm mt-1 block text-[var(--color-on-surface-variant)]">Up to {media.maxMb} MB</span>
        </label>
      )}

      <label>
        <span className={studioLabelClassName()}>Title</span>
        <input className={studioFieldClassName()} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Sunday mornings" />
      </label>

      <label>
        <span className={studioLabelClassName()}>
          {type === 'text' ? 'Your message' : type === 'image' ? 'Caption' : 'Description'}
        </span>
        <textarea
          className={studioFieldClassName()}
          rows={type === 'text' ? 7 : 3}
          value={body}
          maxLength={5000}
          onChange={(e) => setBody(e.target.value)}
          placeholder={type === 'text' ? 'Do you remember…' : 'A few words about this moment'}
        />
      </label>
      <WritingHelp
        key={`writing-${type}`}
        target={{ spaceId, getToken }}
        value={body}
        onChange={setBody}
        maxLength={5000}
        initialTask={type === 'text' ? 'note' : 'caption'}
      />

      {error && (
        <p role="alert" className="font-body-sm rounded-lg bg-[var(--color-error-container)] px-3 py-2 text-[var(--color-on-error-container)]">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={saving}
        className="rounded-lg bg-[var(--color-primary)] py-3 font-label-lg text-[var(--color-on-primary)] transition-colors hover:bg-[var(--color-primary-container)] disabled:opacity-60"
      >
        {progress !== null && progress < 100 ? `Uploading… ${progress}%` : saving ? 'Saving…' : 'Save memory'}
      </button>
    </form>
  );
}
