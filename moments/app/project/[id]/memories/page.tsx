'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { ArrowDown, ArrowUp, Plus, Sparkles, Trash2, Undo2, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import '@/app/stitch-landing.css';
import { primaryButton, secondaryButton } from '@/components/booth/styles';
import Sidebar from '@/components/dashboard/SideBar';
import { studioFieldClassName, studioLabelClassName } from '@/components/dashboard/StudioAppHeader';
import { Header } from '@/components/landing/Header';
import { useFetchProject } from '@/hooks/useFetchProject';
import { movePage as moveItem } from '@/lib/book/api';
import {
  getMemories,
  saveMemories,
  suggestMemories,
  type Limits,
  type MemoryPages,
  type Moment,
  type Note,
  type Part,
} from '@/lib/book/memories';

const MAX_UNDO = 50;
const iconButton =
  'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--color-outline-variant)] hover:bg-[var(--color-surface-container-low)] disabled:opacity-40';

const PARTS: Record<Part, { name: string; where: string; quick: string }> = {
  introduction: { name: 'Introduction', where: 'Printed right after the cover.', quick: 'Use a starter text' },
  timeline: { name: 'Timeline', where: 'Printed before the contributors’ pages.', quick: 'Find years in the notes' },
  highlights: {
    name: 'Highlights',
    where: 'Printed at the end of the book. Every highlight is word for word, with its writer’s name.',
    quick: 'Pick some for me',
  },
};

export default function MemoryPagesPage() {
  const projectId = useParams<{ id: string }>()?.id ?? '';
  const { imageKey } = useFetchProject(projectId);
  const { getToken } = useAuth();
  const router = useRouter();
  const [draft, setDraft] = useState<MemoryPages | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [past, setPast] = useState<MemoryPages[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [consentFor, setConsentFor] = useState<Part | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await getMemories(projectId, await getToken());
      setDraft(data.memoryPages);
      setLimits(data.limits);
      setNotes(data.notes);
      setAiAvailable(data.aiAvailable);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [projectId, getToken]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  /** Typing is undone by the browser, so only bigger steps are remembered here. */
  function change<P extends Part>(part: P, value: Partial<MemoryPages[P]>, remember = true) {
    if (!draft) return;
    if (remember) setPast((prev) => [...prev, draft].slice(-MAX_UNDO));
    setDraft({ ...draft, [part]: { ...draft[part], ...value } });
    setDirty(true);
  }

  const run = async (label: string, task: (token: string | null) => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await task(await getToken());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const suggest = (part: Part, useAi: boolean) => {
    setConsentFor(null);
    void run(useAi ? 'Reading the notes. This can take a minute…' : 'Working…', async (token) => {
      const result = await suggestMemories(projectId, token, part, useAi);
      if (part === 'introduction') change(part, { text: result.text ?? '', included: true });
      else if (part === 'timeline') {
        if (!result.moments?.length) return void toast.info('The notes don’t say when things happened. You can add moments yourself.');
        change(part, { moments: result.moments, included: true });
      } else {
        if (!result.quotes?.length) return void toast.info('No highlights found. You can choose sentences from the notes yourself.');
        change(part, { quotes: result.quotes, included: true });
      }
      toast.success('Here’s a draft. Check it, change anything you like, then save.');
    });
  };

  const save = () =>
    run('Saving…', async (token) => {
      const saved = await saveMemories(projectId, token, draft!);
      setDraft(saved.memoryPages);
      setPast([]);
      setDirty(false);
      toast.success('Your memory pages are saved');
    });

  const undo = () => {
    setDraft(past[past.length - 1]);
    setPast(past.slice(0, -1));
    setDirty(true);
  };

  const openPreview = () => {
    if (dirty && !confirm('You have unsaved changes. Leave without saving?')) return;
    router.push(`/previewbook/${projectId}`);
  };

  const section = (part: Part, children: React.ReactNode) => {
    const { name, where, quick } = PARTS[part];
    const hasNotes = notes.length > 0;
    return (
      <section aria-labelledby={`${part}-name`} className="rounded-xl border border-[var(--color-outline-variant)] bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id={`${part}-name`} className="font-serif text-xl font-semibold">
              {name}
            </h2>
            <p className="text-sm text-[var(--color-on-surface-variant)]">{where}</p>
          </div>
          <label className="flex min-h-[44px] items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5 accent-[var(--color-primary)]"
              checked={draft![part].included}
              disabled={!!busy}
              onChange={(e) => change(part, { included: e.target.checked })}
            />
            Include in the book
          </label>
        </div>
        <div className="my-4 flex flex-wrap gap-3">
          <button
            type="button"
            className={secondaryButton}
            disabled={!!busy || !aiAvailable || !hasNotes}
            aria-describedby={aiAvailable ? undefined : 'ai-off'}
            onClick={() => setConsentFor(part)}
          >
            <Sparkles className="h-5 w-5" aria-hidden />
            Draft with AI
          </button>
          <button
            type="button"
            className={secondaryButton}
            disabled={!!busy || (part !== 'introduction' && !hasNotes)}
            onClick={() => suggest(part, false)}
          >
            <Wand2 className="h-5 w-5" aria-hidden />
            {quick}
          </button>
        </div>
        {consentFor === part && (
          <div className="mb-4 rounded-xl bg-[var(--color-primary-fixed)] p-4" role="region" aria-label="Before using AI">
            <p className="mb-3">
              The book’s title and occasion, and the notes with their writers’ names, will be sent to an AI service
              (Microsoft Azure). No photos are sent. Pages you left out, and contributions marked to stay out of the online
              book, are not sent. The draft replaces what is in this section; you can undo that.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primaryButton} onClick={() => suggest(part, true)}>
                Send and draft
              </button>
              <button type="button" className={secondaryButton} onClick={() => setConsentFor(null)}>
                Not now
              </button>
            </div>
          </div>
        )}
        <label className="mb-4 block">
          <span className={studioLabelClassName()}>Page title</span>
          <input
            className={studioFieldClassName()}
            maxLength={limits!.title}
            value={draft![part].title}
            disabled={!!busy}
            onChange={(e) => change(part, { title: e.target.value }, false)}
          />
        </label>
        {children}
      </section>
    );
  };

  const moveButtons = (index: number, count: number, name: string, move: (to: number) => void, remove: () => void) => (
    <div className="flex shrink-0 gap-2">
      <button type="button" className={iconButton} disabled={!!busy || index === 0} aria-label={`Move ${name} up`} onClick={() => move(index - 1)}>
        <ArrowUp className="h-4 w-4" aria-hidden />
      </button>
      <button type="button" className={iconButton} disabled={!!busy || index === count - 1} aria-label={`Move ${name} down`} onClick={() => move(index + 1)}>
        <ArrowDown className="h-4 w-4" aria-hidden />
      </button>
      <button type="button" className={iconButton} disabled={!!busy} aria-label={`Remove ${name}`} onClick={remove}>
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );

  const editor = () => {
    const { introduction, timeline, highlights } = draft!;
    const { moments } = timeline;
    const { quotes } = highlights;
    const editMoment = (index: number, part: Partial<Moment>) =>
      change('timeline', { moments: moments.map((moment, i) => (i === index ? { ...moment, ...part } : moment)) }, false);
    const nameOf = (pageId: string) => notes.find((note) => note.pageId === pageId)?.contributorName;

    return (
      <div className="flex max-w-3xl flex-col gap-6">
        {section(
          'introduction',
          <label className="block">
            <span className={studioLabelClassName()}>Text</span>
            <textarea
              rows={8}
              className={studioFieldClassName()}
              maxLength={limits!.introduction}
              value={introduction.text}
              disabled={!!busy}
              onChange={(e) => change('introduction', { text: e.target.value }, false)}
            />
            <span className="block text-right text-sm text-[var(--color-on-surface-variant)]">
              {introduction.text.length}/{limits!.introduction}
            </span>
          </label>
        )}

        {section(
          'timeline',
          <>
            <ol className="flex flex-col gap-4">
              {moments.map((moment, index) => {
                const name = `moment ${index + 1}`;
                return (
                  <li key={index} className="rounded-lg border border-[var(--color-outline-variant)] p-3">
                    <div className="mb-3 flex items-end justify-between gap-3">
                      <label className="min-w-0 flex-1">
                        <span className={studioLabelClassName()}>When</span>
                        <input
                          className={studioFieldClassName()}
                          aria-label={`When, ${name}`}
                          placeholder="Summer 1984"
                          maxLength={limits!.when}
                          value={moment.when}
                          disabled={!!busy}
                          onChange={(e) => editMoment(index, { when: e.target.value })}
                        />
                      </label>
                      {moveButtons(
                        index,
                        moments.length,
                        name,
                        (to) => change('timeline', { moments: moveItem(moments, index, to) }),
                        () => change('timeline', { moments: moments.filter((_, i) => i !== index) })
                      )}
                    </div>
                    <input
                      className={`${studioFieldClassName()} mb-3`}
                      aria-label={`Title, ${name}`}
                      placeholder="Title (optional)"
                      maxLength={limits!.title}
                      value={moment.title}
                      disabled={!!busy}
                      onChange={(e) => editMoment(index, { title: e.target.value })}
                    />
                    <textarea
                      rows={2}
                      className={studioFieldClassName()}
                      aria-label={`What happened, ${name}`}
                      placeholder="What happened"
                      maxLength={limits!.momentText}
                      value={moment.text}
                      disabled={!!busy}
                      onChange={(e) => editMoment(index, { text: e.target.value })}
                    />
                  </li>
                );
              })}
            </ol>
            <button
              type="button"
              className={`${secondaryButton} mt-4`}
              disabled={!!busy || moments.length >= limits!.moments}
              onClick={() => change('timeline', { moments: [...moments, { when: '', title: '', text: '' }] })}
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add a moment
            </button>
          </>
        )}

        {section(
          'highlights',
          <>
            <ol className="flex flex-col gap-3">
              {quotes.map(({ pageId, quote }, index) => (
                <li key={`${pageId}-${quote}`} className="flex flex-col gap-3 rounded-lg border border-[var(--color-outline-variant)] p-3 sm:flex-row sm:items-center">
                  <blockquote className="min-w-0 flex-1 break-words">
                    “{quote}”
                    <footer className="text-sm text-[var(--color-on-surface-variant)]">
                      {nameOf(pageId) ? `– ${nameOf(pageId)}` : 'This page is no longer in the book, so this won’t be printed.'}
                    </footer>
                  </blockquote>
                  {moveButtons(
                    index,
                    quotes.length,
                    `highlight ${index + 1}`,
                    (to) => change('highlights', { quotes: moveItem(quotes, index, to) }),
                    () => change('highlights', { quotes: quotes.filter((_, i) => i !== index) })
                  )}
                </li>
              ))}
            </ol>
            {notes.length > 0 && (
              <details className="mt-4">
                <summary className="min-h-[44px] cursor-pointer py-2 font-medium">Choose sentences from the notes</summary>
                <p className="mb-2 text-sm text-[var(--color-on-surface-variant)]">
                  {quotes.length} of up to {limits!.quotes} chosen.
                </p>
                <ul className="flex max-h-96 flex-col gap-4 overflow-y-auto">
                  {notes.map((note) => (
                    <li key={note.pageId}>
                      <p className="font-semibold">{note.contributorName}</p>
                      {note.sentences.map((sentence, i) => {
                        const chosen = quotes.some((item) => item.pageId === note.pageId && item.quote === sentence);
                        return (
                          <label key={i} className="flex cursor-pointer gap-3 py-2">
                            <input
                              type="checkbox"
                              className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-primary)]"
                              checked={chosen}
                              disabled={!!busy || (!chosen && quotes.length >= limits!.quotes)}
                              onChange={() =>
                                change('highlights', {
                                  quotes: chosen
                                    ? quotes.filter((item) => item.pageId !== note.pageId || item.quote !== sentence)
                                    : [...quotes, { pageId: note.pageId, quote: sentence }],
                                })
                              }
                            />
                            <span className="min-w-0 break-words">{sentence}</span>
                          </label>
                        );
                      })}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <div>
      <Header isSignedIn={true} />
      <div className="flex min-h-screen flex-col bg-gray-50 pt-20 sm:flex-row">
        <Sidebar imageKey={imageKey || ''} projectId={projectId} />
        <main className="stitch-landing min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <h1 className="font-serif text-3xl font-bold">Memory pages</h1>
          <p className="mb-2 mt-2 max-w-2xl">
            Add an introduction, a timeline or a page of highlights. All are optional, and empty ones aren’t printed.
          </p>
          {!draft || !limits ? (
            error ? (
              <div role="alert">
                <p className="mb-4">{error}</p>
                <button type="button" className={secondaryButton} onClick={() => void load()}>
                  Try again
                </button>
              </div>
            ) : (
              <p role="status">Loading…</p>
            )
          ) : (
            <>
              {!aiAvailable && (
                <p id="ai-off" className="text-sm text-[var(--color-on-surface-variant)]">
                  AI drafts aren’t available right now. The other buttons work without AI.
                </p>
              )}
              <div className="sticky top-20 z-10 my-4 flex flex-wrap items-center gap-3 bg-[var(--color-surface)] py-3">
                <button type="button" className={primaryButton} disabled={!!busy || !dirty} onClick={() => void save()}>
                  Save pages
                </button>
                <button type="button" className={secondaryButton} disabled={!!busy || !past.length} onClick={undo}>
                  <Undo2 className="h-4 w-4" aria-hidden />
                  Undo
                </button>
                <button type="button" className={secondaryButton} disabled={!!busy} onClick={openPreview}>
                  Preview
                </button>
                <p role="status" className="text-sm">
                  {busy ?? (dirty ? 'Not saved yet' : '')}
                </p>
                {error && (
                  <p role="alert" className="w-full rounded-lg bg-[var(--color-error-container)] px-3 py-2 text-[var(--color-on-error-container)]">
                    {error}
                  </p>
                )}
              </div>
              {editor()}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
