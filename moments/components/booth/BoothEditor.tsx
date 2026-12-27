'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { studioFieldClassName, studioLabelClassName } from '@/components/dashboard/StudioAppHeader';
import {
  FILTERS,
  FRAMES,
  OUTPUT_SIZE,
  renderPhoto,
  toJpeg,
  type FilterId,
  type FrameId,
} from '@/lib/booth/render';
import { WritingHelp } from '@/components/writing/WritingHelp';
import { primaryButton, secondaryButton } from './styles';

const MAX_CAPTION = 140;

type CanvasProps = {
  source: HTMLCanvasElement;
  size: number;
  filter: FilterId;
  frame: FrameId;
  eventName: string;
  className?: string;
  label?: string;
};

function PhotoCanvas({ source, size, filter, frame, eventName, className, label }: CanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) renderPhoto(ref.current, source, { size, filter, frame, eventName });
  }, [source, size, filter, frame, eventName]);
  return <canvas ref={ref} role={label ? 'img' : undefined} aria-label={label} aria-hidden={!label} className={className} />;
}

function Choices<T extends string>({
  title,
  options,
  value,
  onChange,
  thumbnail,
}: {
  title: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  thumbnail: (id: T) => React.ReactNode;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className={studioLabelClassName()}>{title}</legend>
      <div className="flex gap-3 overflow-x-auto p-1">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={value === option.id}
            onClick={() => onChange(option.id)}
            className="shrink-0 text-center text-sm"
          >
            <span
              className={`block h-16 w-16 overflow-hidden rounded-lg ring-offset-2 ${
                value === option.id ? 'ring-2 ring-[var(--color-primary)]' : ''
              }`}
            >
              {thumbnail(option.id)}
            </span>
            <span className={value === option.id ? 'font-semibold' : ''}>{option.label}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

type Props = {
  boothToken: string;
  photo: HTMLCanvasElement;
  eventName: string;
  name: string;
  onNameChange: (name: string) => void;
  onRetake: () => void;
  onSubmit: (photo: Blob, caption: string) => Promise<void>;
};

export function BoothEditor({ boothToken, photo, eventName, name, onNameChange, onRetake, onSubmit }: Props) {
  const [filter, setFilter] = useState<FilterId>('none');
  const [frame, setFrame] = useState<FrameId>('none');
  const [caption, setCaption] = useState('');
  const [sending, setSending] = useState(false);
  const shared = { source: photo, eventName };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      toast.error('Please add your name.');
      return;
    }
    setSending(true);
    try {
      const canvas = document.createElement('canvas');
      renderPhoto(canvas, photo, { size: OUTPUT_SIZE, filter, frame, eventName });
      await onSubmit(await toJpeg(canvas), caption.trim());
    } catch (err) {
      toast.error((err as Error).message);
      setSending(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <PhotoCanvas
        {...shared}
        size={800}
        filter={filter}
        frame={frame}
        label="Your photo"
        className="aspect-square w-full rounded-lg shadow-md"
      />

      <Choices
        title="Filter"
        options={FILTERS}
        value={filter}
        onChange={setFilter}
        thumbnail={(id) => <PhotoCanvas {...shared} size={128} filter={id} frame="none" className="h-full w-full" />}
      />
      <Choices
        title="Frame"
        options={FRAMES}
        value={frame}
        onChange={setFrame}
        thumbnail={(id) => <PhotoCanvas {...shared} size={128} filter={filter} frame={id} className="h-full w-full" />}
      />

      <label>
        <span className={studioLabelClassName()}>Your name</span>
        <input
          required
          maxLength={60}
          autoComplete="name"
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          className={studioFieldClassName()}
        />
      </label>
      <label>
        <span className={studioLabelClassName()}>Caption (optional)</span>
        <textarea
          rows={2}
          maxLength={MAX_CAPTION}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          className={studioFieldClassName()}
        />
        <span className="block text-right text-sm text-[var(--color-on-surface-variant)]">
          {caption.length}/{MAX_CAPTION}
        </span>
      </label>
      <WritingHelp
        target={{ boothToken }}
        value={caption}
        onChange={setCaption}
        maxLength={MAX_CAPTION}
        initialTask="caption"
      />

      <p className="text-sm text-[var(--color-on-surface-variant)]">
        Your photo, name and caption go in the book, and everyone with this booth link can see them.
      </p>
      <div className="flex gap-3">
        <button type="button" className={secondaryButton} disabled={sending} onClick={onRetake}>
          Retake
        </button>
        <button type="submit" className={`${primaryButton} flex-1`} disabled={sending}>
          {sending ? 'Adding…' : 'Add to the book'}
        </button>
      </div>
    </form>
  );
}
