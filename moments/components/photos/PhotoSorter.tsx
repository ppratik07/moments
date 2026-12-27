'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Images, Sparkles } from 'lucide-react';
import '@/app/stitch-landing.css';
import { primaryButton, secondaryButton } from '@/components/booth/styles';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { MAX_PHOTOS, planByScene, uploadPhoto } from '@/lib/photos/api';
import {
  findDuplicates,
  layoutIndexFor,
  movePhoto,
  planByDate,
  type PlannedPage,
} from '@/lib/photos/group';
import { preparePhoto, type SortedPhoto } from '@/lib/photos/prepare';
import { api } from '@/lib/spaces/api';
import { cn } from '@/lib/utils';
import { PhotoTile } from './PhotoTile';

export type NewPhotoPage = { layoutIndex: number; imageUrls: string[] };

type Props = {
  projectId: string;
  layouts: { components: { type: string }[] }[];
  onAddPages: (pages: NewPhotoPage[]) => void;
};

const UPLOADS_AT_ONCE = 3;
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export function PhotoSorter({ projectId, layouts, onAddPages }: Props) {
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState<SortedPhoto[]>([]);
  const [pages, setPages] = useState<PlannedPage[]>([]);
  const [mode, setMode] = useState<'date' | 'scene'>('date');
  const [adjusted, setAdjusted] = useState(false);
  const [scenesAvailable, setScenesAvailable] = useState<boolean | null>(null);
  const [askingConsent, setAskingConsent] = useState(false);
  const [withMessage, setWithMessage] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Kept between attempts, so a retry only sends what is missing.
  const uploaded = useRef(new Map<string, string>());
  const thumbnails = useRef<string[]>([]);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      thumbnails.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    let current = true;
    api<{ available: boolean }>('/api/photo-sort')
      .then(({ available }) => current && setScenesAvailable(available))
      .catch(() => current && setScenesAvailable(false));
    return () => {
      current = false;
    };
  }, [open]);

  const byId = useMemo(() => new Map(photos.map((photo) => [photo.id, photo])), [photos]);
  const numbers = useMemo(() => new Map(photos.map((photo, i) => [photo.id, i + 1])), [photos]);
  const duplicates = useMemo(() => findDuplicates(photos), [photos]);
  const onPages = new Set(pages.flatMap((page) => page.photoIds));
  const leftOut = photos.filter((photo) => !onPages.has(photo.id));
  const duplicatesOnPages = [...duplicates.keys()].filter((id) => onPages.has(id));
  const guessedDates = photos.filter((photo) => !photo.dateIsFromCamera).length;

  const choose = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!chosen.length) return;
    const room = MAX_PHOTOS - photos.length;
    const files = chosen.slice(0, room);
    const problems: string[] = [];
    if (chosen.length > room) {
      problems.push(`You can sort ${MAX_PHOTOS} photos at a time, so ${count(chosen.length - room, 'photo')} did not fit.`);
    }

    setError(null);
    setNotice(null);
    setAskingConsent(false);
    const added: SortedPhoto[] = [];
    const unreadable: string[] = [];
    // One at a time: full-size photos use a lot of memory on phones.
    for (const [i, file] of files.entries()) {
      setBusy(`Reading photo ${i + 1} of ${files.length}…`);
      try {
        const photo = await preparePhoto(file);
        thumbnails.current.push(photo.thumbnailUrl);
        if (!mounted.current) {
          URL.revokeObjectURL(photo.thumbnailUrl);
          return;
        }
        added.push(photo);
      } catch {
        unreadable.push(file.name);
      }
    }
    if (unreadable.length) {
      problems.push(`Could not open ${unreadable.join(', ')}. Please try a JPEG or PNG.`);
    }
    // Photos already on a page stay where they are.
    setPhotos((prev) => [...prev, ...added]);
    setPages((prev) => [...prev, ...planByDate(added)]);
    setError(problems.join(' ') || null);
    setBusy(null);
  };

  const confirmReplace = () =>
    !adjusted || window.confirm('Sorting again replaces the changes you made to these pages. Continue?');

  const replacePlan = (next: PlannedPage[], nextMode: 'date' | 'scene') => {
    setPages(next);
    setMode(nextMode);
    setAdjusted(false);
    setAskingConsent(false);
  };

  // Sorting again keeps photos the person left out off the pages.
  const included = photos.filter((photo) => onPages.has(photo.id));

  const sortByDate = () => {
    if (confirmReplace()) replacePlan(planByDate(included), 'date');
  };

  const sortByScene = async () => {
    if (!confirmReplace()) return;
    setError(null);
    setNotice(null);
    setBusy('Looking for scenes. This can take up to a minute…');
    try {
      replacePlan(await planByScene(projectId, included), 'scene');
    } catch (err) {
      setError(`${(err as Error).message} Your pages have not changed.`);
    } finally {
      setBusy(null);
    }
  };

  const move = (photoId: string, target: string) => {
    setPages((prev) => movePhoto(prev, photoId, target));
    setAdjusted(true);
  };

  const leaveOutDuplicates = () => {
    setPages((prev) => duplicatesOnPages.reduce((next, id) => movePhoto(next, id, 'out'), prev));
    setAdjusted(true);
    setNotice(`${count(duplicatesOnPages.length, 'photo')} moved to "Not in the book". You can put any of them back.`);
  };

  const reset = () => {
    thumbnails.current.forEach((url) => URL.revokeObjectURL(url));
    thumbnails.current = [];
    uploaded.current.clear();
    setPhotos([]);
    setPages([]);
    setMode('date');
    setAdjusted(false);
    setNotice(null);
    setError(null);
  };

  const addToBook = async () => {
    setError(null);
    setNotice(null);
    setAskingConsent(false);
    const waiting = included.filter((photo) => !uploaded.current.has(photo.id));
    const total = waiting.length;
    let done = 0;
    let failure: Error | null = null;
    setBusy(`Uploading ${count(total, 'photo')}…`);
    const worker = async () => {
      for (let photo = waiting.shift(); photo && !failure; photo = waiting.shift()) {
        try {
          uploaded.current.set(photo.id, await uploadPhoto(photo.file));
          done += 1;
          setBusy(`Uploaded ${done} of ${total}…`);
        } catch (err) {
          failure = err as Error;
        }
      }
    };
    await Promise.all(Array.from({ length: UPLOADS_AT_ONCE }, worker));
    if (!mounted.current) return;
    setBusy(null);
    if (failure) {
      setError(`${(failure as Error).message} Nothing was added yet. Try again to send the remaining photos.`);
      return;
    }
    onAddPages(
      pages.map((page) => ({
        layoutIndex: layoutIndexFor(layouts, page.photoIds.length, withMessage),
        imageUrls: page.photoIds.map((id) => uploaded.current.get(id)!),
      }))
    );
    setOpen(false);
    reset();
  };

  const tile = (photo: SortedPhoto, pageId: string | null) => {
    const original = duplicates.get(photo.id);
    return (
      <PhotoTile
        key={photo.id}
        photo={photo}
        number={numbers.get(photo.id)!}
        duplicateOf={original ? numbers.get(original)! : null}
        pageId={pageId}
        pages={pages}
        disabled={busy !== null}
        onMove={(target) => move(photo.id, target)}
      />
    );
  };

  const picker = (label: string, className: string) => (
    <label
      className={cn(
        className,
        'cursor-pointer focus-within:ring-2 focus-within:ring-[var(--color-primary)] focus-within:ring-offset-2',
        busy && 'pointer-events-none opacity-60'
      )}
    >
      <Images className="h-5 w-5" aria-hidden />
      {label}
      <input type="file" accept="image/*" multiple disabled={busy !== null} onChange={choose} className="sr-only" />
    </label>
  );

  const modeButton = (active: boolean) =>
    cn(secondaryButton, active && 'border-[var(--color-primary)] text-[var(--color-primary)] ring-1 ring-[var(--color-primary)]');

  return (
    <>
      <div className="mb-6 flex flex-col items-center gap-3 rounded-2xl border border-[var(--color-outline-variant)] bg-[var(--color-surface-container-lowest)] p-5 text-center sm:flex-row sm:justify-between sm:text-left">
        <div>
          <h3 className="font-serif text-lg font-semibold">Have lots of photos?</h3>
          <p className="text-sm text-[var(--color-on-surface-variant)]">
            Choose them all at once. We&apos;ll sort them, spot duplicates and suggest pages.
          </p>
        </div>
        <button type="button" className={cn(primaryButton, 'shrink-0')} onClick={() => setOpen(true)}>
          <Images className="h-5 w-5" aria-hidden />
          {photos.length ? 'Continue sorting' : 'Sort my photos'}
        </button>
      </div>

      <Dialog open={open} onOpenChange={(next) => (next || !busy) && setOpen(next)}>
        <DialogContent className="stitch-landing flex max-h-[96dvh] flex-col gap-3 p-4 sm:max-h-[92dvh] sm:gap-4 sm:max-w-4xl sm:p-6">
          <DialogTitle className="pr-8 font-serif text-2xl">Sort my photos</DialogTitle>
          <DialogDescription className="text-[var(--color-on-surface-variant)]">
            {photos.length
              ? 'These are only suggestions. Move photos around until it looks right, then add the pages to your contribution.'
              : `Choose up to ${MAX_PHOTOS} photos. They stay on your device until you add them to the book.`}
          </DialogDescription>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-1">
            {photos.length > 0 && (
              <>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Sort photos">
                  <button
                    type="button"
                    className={modeButton(mode === 'date')}
                    aria-pressed={mode === 'date'}
                    disabled={busy !== null}
                    onClick={sortByDate}
                  >
                    <CalendarDays className="h-5 w-5" aria-hidden />
                    By date
                  </button>
                  <button
                    type="button"
                    className={modeButton(mode === 'scene')}
                    aria-pressed={mode === 'scene'}
                    aria-describedby={scenesAvailable === false ? 'scenes-off' : undefined}
                    disabled={busy !== null || !scenesAvailable || included.length < 2}
                    onClick={() => setAskingConsent(true)}
                  >
                    <Sparkles className="h-5 w-5" aria-hidden />
                    By scene
                  </button>
                  {photos.length < MAX_PHOTOS && picker('Add more', secondaryButton)}
                </div>
                {scenesAvailable === false && (
                  <p id="scenes-off" className="text-sm text-[var(--color-on-surface-variant)]">
                    Sorting by scene isn&apos;t available right now, so page suggestions are based on dates.
                  </p>
                )}
                {askingConsent && (
                  <div className="rounded-xl bg-[var(--color-primary-fixed)] p-4" role="region" aria-label="Before sorting by scene">
                    <p className="mb-3">
                      To find scenes, small copies of {count(included.length, 'photo')} will be sent to an AI service
                      (Microsoft Azure). MemoryLane does not keep these copies.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={primaryButton} disabled={busy !== null} onClick={sortByScene}>
                        Send and sort
                      </button>
                      <button type="button" className={secondaryButton} disabled={busy !== null} onClick={() => setAskingConsent(false)}>
                        Not now
                      </button>
                    </div>
                  </div>
                )}
                {mode === 'date' && guessedDates > 0 && (
                  <p className="text-sm text-[var(--color-on-surface-variant)]">
                    {guessedDates === 1 ? '1 photo has' : `${guessedDates} photos have`} no camera date, so we used the
                    date of the file. It may be off.
                  </p>
                )}
                {duplicatesOnPages.length > 0 && (
                  <div className="flex flex-col gap-3 rounded-xl bg-[var(--color-surface-container)] p-4 sm:flex-row sm:items-center sm:justify-between">
                    <p>
                      {duplicatesOnPages.length === 1
                        ? '1 photo looks like a duplicate. It is marked below.'
                        : `${duplicatesOnPages.length} photos look like duplicates. They are marked below.`}
                    </p>
                    <button type="button" className={cn(secondaryButton, 'shrink-0')} disabled={busy !== null} onClick={leaveOutDuplicates}>
                      Leave duplicates out
                    </button>
                  </div>
                )}

                <ol className="space-y-5">
                  {pages.map((page, i) => (
                    <li key={page.id}>
                      {pages[i - 1]?.title !== page.title && (
                        <h3 className="mb-2 font-serif text-lg font-semibold">{page.title}</h3>
                      )}
                      <section
                        aria-label={`Page ${i + 1}`}
                        className="rounded-xl border border-[var(--color-outline-variant)] bg-[var(--color-surface-container-lowest)] p-3"
                      >
                        <p className="mb-2 text-sm">
                          <span className="font-semibold">Page {i + 1}</span>
                          {page.reason && <span className="text-[var(--color-on-surface-variant)]"> · {page.reason}</span>}
                        </p>
                        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          {page.photoIds.map((id) => tile(byId.get(id)!, page.id))}
                        </ul>
                      </section>
                    </li>
                  ))}
                </ol>

                {leftOut.length > 0 && (
                  <section aria-labelledby="left-out-title">
                    <h3 id="left-out-title" className="mb-2 font-serif text-lg font-semibold">
                      Not in the book ({leftOut.length})
                    </h3>
                    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">{leftOut.map((photo) => tile(photo, null))}</ul>
                  </section>
                )}

                <label className="flex min-h-[44px] items-center gap-2">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-[var(--color-primary)]"
                    checked={withMessage}
                    disabled={busy !== null}
                    onChange={(e) => setWithMessage(e.target.checked)}
                  />
                  Leave room for a message on each page
                </label>
              </>
            )}
          </div>

          <p role="status" className={cn('text-sm', !busy && !notice && 'sr-only')}>
            {busy ?? notice}
          </p>
          {error && (
            <p role="alert" className="rounded-lg bg-[var(--color-error-container)] px-3 py-2 text-sm text-[var(--color-on-error-container)]">
              {error}
            </p>
          )}

          {photos.length === 0 ? (
            picker('Choose photos', primaryButton)
          ) : (
            <div className="flex flex-col border-t border-[var(--color-outline-variant)] pt-4 sm:items-end">
              <button type="button" className={primaryButton} disabled={busy !== null || pages.length === 0} onClick={addToBook}>
                Add {count(pages.length, 'page')}
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
