'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Eye } from 'lucide-react';
import { primaryButton, secondaryButton } from '@/components/booth/styles';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { uploadPhoto } from '@/lib/photos/api';
import { findPeople } from '@/lib/photos/background';
import { enhance, NO_CHANGES, personShare, refineMask, type Mask, type Result, type Settings } from '@/lib/photos/enhance';
import { fit, openPhoto, toUploadJpeg } from '@/lib/photos/prepare';
import { cn } from '@/lib/utils';

const PREVIEW_SIDE = 900;
const PRINT_SIDE = 2400;
const DEFAULT_STRENGTH = 0.8;
const MIN_PEOPLE = 0.02;

type Props = {
  /** The photo as it was first added. Every enhancement starts from it. */
  originalUrl: string;
  isEnhanced: boolean;
  /** Called with the new photo's address, or the original's to undo everything. */
  onSave: (url: string) => void;
  onClose: () => void;
};

const BACKGROUNDS = [
  ['keep', 'Keep'],
  ['blur', 'Blur'],
  ['plain', 'Plain'],
] as const;

export default function PhotoEnhancer({ originalUrl, isEnhanced, onSave, onClose }: Props) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [settings, setSettings] = useState<Settings>(NO_CHANGES);
  const [mask, setMask] = useState<Mask | null>(null);
  const [changed, setChanged] = useState<Result['changed'] | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [busy, setBusy] = useState<string | null>('Opening photo…');
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const open = useRef(true);

  useEffect(() => {
    open.current = true;
    openPhoto(originalUrl)
      .then((opened) => {
        if (!open.current) return;
        previewRef.current = fit(opened, PREVIEW_SIDE).canvas;
        setImage(opened);
      })
      .catch(() => open.current && setError('This photo can’t be opened for enhancing. Try adding it again as a JPEG or PNG.'))
      .finally(() => open.current && setBusy(null));
    return () => {
      open.current = false;
    };
  }, [originalUrl]);

  useEffect(() => {
    const preview = previewRef.current;
    const canvas = canvasRef.current;
    if (!image || !preview || !canvas) return;
    // Wait a moment, so dragging a slider does not queue up work.
    const timer = setTimeout(() => {
      const { width, height } = preview;
      const source = preview.getContext('2d')!.getImageData(0, 0, width, height);
      const result = enhance(source, showOriginal ? NO_CHANGES : settings, mask);
      canvas.width = width;
      canvas.height = height;
      source.data.set(result.photo.data);
      canvas.getContext('2d')!.putImageData(source, 0, 0);
      if (!showOriginal) setChanged(result.changed);
    }, 30);
    return () => clearTimeout(timer);
  }, [image, settings, mask, showOriginal]);

  const change = (part: Partial<Settings>) => {
    setShowOriginal(false);
    setError(null);
    setSettings((prev) => ({ ...prev, ...part }));
  };

  const chooseBackground = async (background: Settings['background']) => {
    if (background === 'keep' || mask) return change({ background });
    setBusy('Finding the people in your photo…');
    setError(null);
    try {
      const found = await findPeople(previewRef.current!);
      if (!open.current) return;
      if (personShare(found) < MIN_PEOPLE) {
        setError('We couldn’t find a person in this photo, so its background can’t be changed.');
        return;
      }
      const preview = previewRef.current!;
      const pixels = preview.getContext('2d')!.getImageData(0, 0, preview.width, preview.height);
      setMask(refineMask(pixels, found));
      change({ background });
    } catch (err) {
      console.error('Background detection failed:', err);
      if (open.current) setError('Background tools couldn’t be loaded. Check your connection and try again.');
    } finally {
      if (open.current) setBusy(null);
    }
  };

  const save = async () => {
    setBusy('Saving…');
    setError(null);
    // Let "Saving…" appear before the full-size photo keeps the browser busy.
    await new Promise((resolve) => setTimeout(resolve, 50));
    try {
      const { canvas, ctx } = fit(image!, PRINT_SIDE);
      const full = ctx.getImageData(0, 0, canvas.width, canvas.height);
      full.data.set(enhance(full, settings, mask).photo.data);
      ctx.putImageData(full, 0, 0);
      const url = await uploadPhoto(new File([await toUploadJpeg(canvas)], 'enhanced.jpg', { type: 'image/jpeg' }));
      if (open.current) onSave(url);
    } catch (err) {
      if (!open.current) return;
      setError((err as Error).message);
      setBusy(null);
    }
  };

  const hasChanges =
    settings.background !== 'keep' || !!(changed && (changed.light || changed.color || changed.dust));
  const disabled = !!busy || !image;

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && busy !== 'Saving…' && onClose()}>
      <DialogContent className="stitch-landing max-h-[92dvh] overflow-y-auto bg-[var(--color-surface-container-lowest)] sm:max-w-3xl">
        <DialogTitle className="font-serif text-xl">Enhance photo</DialogTitle>
        <DialogDescription className="text-sm text-[var(--color-on-surface-variant)]">
          All optional. Changes are made on your device, and your original is kept with your contribution so you can go
          back to it here.
        </DialogDescription>

        <div className="grid gap-5 sm:grid-cols-[3fr_2fr]">
          <div>
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={showOriginal ? 'Original photo' : 'Photo with your changes'}
              className={cn('mx-auto max-h-[38dvh] max-w-full rounded-lg sm:max-h-[60dvh]', !image && 'hidden')}
            />
            {image && (
              <button
                type="button"
                aria-pressed={showOriginal}
                disabled={disabled}
                onClick={() => setShowOriginal((shown) => !shown)}
                className="mx-auto mt-2 flex min-h-[44px] items-center gap-2 px-3 text-sm underline disabled:opacity-60"
              >
                <Eye className="h-4 w-4" aria-hidden />
                {showOriginal ? 'Show my changes' : 'Compare with original'}
              </button>
            )}
          </div>

          <div className="flex flex-col gap-4">
            <Option
              label="Correct the light"
              hint="For photos that are dark, washed out or flat."
              on={settings.light > 0}
              disabled={disabled}
              unchanged={changed?.light === false}
              onToggle={(on) => change({ light: on ? DEFAULT_STRENGTH : 0 })}
              strength={settings.light}
              onStrength={(light) => change({ light })}
            />
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 font-semibold">Restore an old photo</legend>
              <Option
                label="Revive faded colours"
                hint="Removes yellowing. A sepia photo turns closer to black and white."
                on={settings.color > 0}
                disabled={disabled}
                unchanged={changed?.color === false}
                onToggle={(on) => change({ color: on ? DEFAULT_STRENGTH : 0 })}
                strength={settings.color}
                onStrength={(color) => change({ color })}
              />
              <Option
                label="Remove dust and fine scratches"
                hint="Can’t repair tears, stains or missing parts."
                on={settings.dust}
                disabled={disabled}
                unchanged={changed?.dust === false}
                onToggle={(dust) => change({ dust })}
              />
            </fieldset>
            <fieldset>
              <legend className="mb-2 font-semibold">Background</legend>
              <div className="flex gap-2">
                {BACKGROUNDS.map(([id, label]) => (
                  <label
                    key={id}
                    className="flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg border border-[var(--color-outline-variant)] text-sm has-[:checked]:border-[var(--color-primary)] has-[:checked]:bg-[var(--color-primary-fixed)] has-[:disabled]:opacity-60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--color-primary)]"
                  >
                    <input
                      type="radio"
                      name="background"
                      className="sr-only"
                      checked={settings.background === id}
                      disabled={disabled}
                      onChange={() => void chooseBackground(id)}
                    />
                    {label}
                  </label>
                ))}
              </div>
              <p className="mt-1 text-sm text-[var(--color-on-surface-variant)]">For photos of people.</p>
            </fieldset>
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-[var(--color-error-container)] px-3 py-2 text-[var(--color-on-error-container)]">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={primaryButton} disabled={disabled || !hasChanges} onClick={() => void save()}>
            Use this photo
          </button>
          {isEnhanced && (
            <button type="button" className={secondaryButton} disabled={!!busy} onClick={() => onSave(originalUrl)}>
              Go back to original
            </button>
          )}
          <button type="button" className={secondaryButton} disabled={busy === 'Saving…'} onClick={onClose}>
            Cancel
          </button>
          <p role="status" className="text-sm">
            {busy}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type OptionProps = {
  label: string;
  hint: string;
  on: boolean;
  disabled: boolean;
  /** On, but this photo did not need it. */
  unchanged: boolean;
  onToggle: (on: boolean) => void;
  strength?: number;
  onStrength?: (strength: number) => void;
};

function Option({ label, hint, on, disabled, unchanged, onToggle, strength, onStrength }: OptionProps) {
  const id = useId();
  return (
    <div>
      <label className="flex min-h-[44px] cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={on}
          disabled={disabled}
          aria-describedby={id}
          onChange={(e) => onToggle(e.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-primary)]"
        />
        <span>
          <span className="block font-medium">{label}</span>
          <span id={id} className="block text-sm text-[var(--color-on-surface-variant)]">
            {on && unchanged ? 'This photo doesn’t need it, so nothing changed.' : hint}
          </span>
        </span>
      </label>
      {on && onStrength && (
        <input
          type="range"
          min={10}
          max={100}
          step={5}
          value={Math.round(strength! * 100)}
          disabled={disabled}
          aria-label={`${label}: strength`}
          onChange={(e) => onStrength(Number(e.target.value) / 100)}
          className="ml-8 h-8 w-[calc(100%-2rem)] accent-[var(--color-primary)]"
        />
      )}
    </div>
  );
}
