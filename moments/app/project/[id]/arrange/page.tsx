'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { DragDropContext, Droppable, type DropResult } from '@hello-pangea/dnd';
import { Sparkles, Undo2, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import '@/app/stitch-landing.css';
import { PageRow } from '@/components/book/PageRow';
import { primaryButton, secondaryButton } from '@/components/booth/styles';
import Sidebar from '@/components/dashboard/SideBar';
import { Header } from '@/components/landing/Header';
import { useFetchProject } from '@/hooks/useFetchProject';
import { getBook, movePage, resetBook, saveBook, suggestBook, type Book, type BookPage } from '@/lib/book/api';

const MAX_UNDO = 50;

export default function ArrangeBookPage() {
  const projectId = useParams<{ id: string }>()?.id ?? '';
  const { imageKey } = useFetchProject(projectId);
  const { getToken } = useAuth();
  const router = useRouter();
  const [book, setBook] = useState<Omit<Book, 'pages'> | null>(null);
  const [pages, setPages] = useState<BookPage[]>([]);
  const [past, setPast] = useState<BookPage[][]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [askingConsent, setAskingConsent] = useState(false);

  const load = useCallback(async () => {
    try {
      const { pages: loaded, ...rest } = await getBook(projectId, await getToken());
      setBook(rest);
      setPages(loaded);
      setPast([]);
      setDirty(false);
      setError(null);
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

  const update = useCallback(
    (next: BookPage[]) => {
      if (next === pages) return;
      setPast((prev) => [...prev, pages].slice(-MAX_UNDO));
      setPages(next);
      setDirty(true);
    },
    [pages]
  );

  const move = useCallback((from: number, to: number) => update(movePage(pages, from, to)), [pages, update]);
  const change = useCallback(
    (id: string, part: Partial<BookPage>) =>
      update(pages.map((page) => (page.id === id ? { ...page, ...part } : page))),
    [pages, update]
  );

  const numbers = useMemo(() => {
    let next = 0;
    return pages.map((page) => (page.included ? ++next : null));
  }, [pages]);
  const includedCount = pages.filter((page) => page.included).length;

  const undo = () => {
    setPages(past[past.length - 1]);
    setPast(past.slice(0, -1));
    setDirty(true);
  };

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

  const suggest = (useAi: boolean) => {
    setAskingConsent(false);
    void run(useAi ? 'Looking through your book. This can take a minute…' : 'Arranging…', async (token) => {
      update(await suggestBook(projectId, token, pages, useAi));
      toast.success('Here’s a suggestion. Change anything you like, then save.');
    });
  };

  const save = () =>
    run('Saving…', async (token) => {
      await saveBook(projectId, token, pages);
      setDirty(false);
      setBook((prev) => prev && { ...prev, isArranged: true });
      toast.success('Your book is saved');
    });

  const reset = () => {
    if (!confirm('Go back to the original order and layouts? Your arrangement will be deleted, and pages you left out will return.')) return;
    void run('Resetting…', async (token) => {
      await resetBook(projectId, token);
      await load();
    });
  };

  const openPreview = () => {
    if (dirty && !confirm('You have unsaved changes. Leave without saving?')) return;
    router.push(`/previewbook/${projectId}`);
  };

  const onDragEnd = ({ source, destination }: DropResult) => {
    if (destination) move(source.index, destination.index);
  };

  const tooManyForAi = !!book && includedCount > book.maxAiPages;

  return (
    <div>
      <Header isSignedIn={true} />
      <div className="flex min-h-screen flex-col bg-gray-50 pt-20 sm:flex-row">
        <Sidebar imageKey={imageKey || ''} projectId={projectId} />
        <main className="stitch-landing min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <h1 className="font-serif text-3xl font-bold">Arrange your book</h1>
          <p className="mb-6 mt-2 max-w-2xl">
            Get a suggested order and page layouts, then change anything you like. Your book only changes when you save.
          </p>

          {!book ? (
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
          ) : pages.length === 0 ? (
            <p>There are no pages yet. They will appear here once people contribute.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  className={secondaryButton}
                  disabled={!!busy || includedCount < 2 || !book.aiAvailable || tooManyForAi}
                  aria-describedby={!book.aiAvailable || tooManyForAi ? 'ai-off' : undefined}
                  onClick={() => setAskingConsent(true)}
                >
                  <Sparkles className="h-5 w-5" aria-hidden />
                  Suggest with AI
                </button>
                <button type="button" className={secondaryButton} disabled={!!busy || includedCount < 2} onClick={() => suggest(false)}>
                  <Wand2 className="h-5 w-5" aria-hidden />
                  Quick arrange
                </button>
              </div>
              {(!book.aiAvailable || tooManyForAi) && (
                <p id="ai-off" className="mt-2 text-sm text-[var(--color-on-surface-variant)]">
                  {tooManyForAi
                    ? `AI can arrange up to ${book.maxAiPages} pages. Quick arrange works for any number.`
                    : 'AI suggestions aren’t available right now. Quick arrange works without AI.'}
                </p>
              )}
              {askingConsent && (
                <div className="mt-4 max-w-2xl rounded-xl bg-[var(--color-primary-fixed)] p-4" role="region" aria-label="Before using AI">
                  <p className="mb-3">
                    To suggest an order, the messages, first names, relationships and small copies of up to 50 photos will
                    be sent to an AI service (Microsoft Azure). Pages you left out are not sent. Contributions marked to
                    stay out of the online book are arranged without sending what is on them.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={primaryButton} onClick={() => suggest(true)}>
                      Send and suggest
                    </button>
                    <button type="button" className={secondaryButton} onClick={() => setAskingConsent(false)}>
                      Not now
                    </button>
                  </div>
                </div>
              )}

              <div className="sticky top-20 z-10 my-4 flex flex-wrap items-center gap-3 bg-[var(--color-surface)] py-3">
                <button type="button" className={primaryButton} disabled={!!busy || !dirty} onClick={() => void save()}>
                  Save book
                </button>
                <button type="button" className={secondaryButton} disabled={!!busy || !past.length} onClick={undo}>
                  <Undo2 className="h-4 w-4" aria-hidden />
                  Undo
                </button>
                <button type="button" className={secondaryButton} disabled={!!busy} onClick={openPreview}>
                  Preview
                </button>
                {book.isArranged && (
                  <button type="button" className="min-h-[44px] px-2 text-sm underline disabled:opacity-40" disabled={!!busy} onClick={reset}>
                    Back to original
                  </button>
                )}
                <p role="status" className="text-sm">
                  {busy ?? `${includedCount} of ${pages.length} pages in the book${dirty ? ' · Not saved yet' : ''}`}
                </p>
              </div>
              {error && (
                <p role="alert" className="mb-4 rounded-lg bg-[var(--color-error-container)] px-3 py-2 text-[var(--color-on-error-container)]">
                  {error}
                </p>
              )}

              <DragDropContext onDragEnd={onDragEnd}>
                <Droppable droppableId="book">
                  {(provided) => (
                    <ol ref={provided.innerRef} {...provided.droppableProps} className="max-w-3xl">
                      {pages.map((page, index) => (
                        <PageRow
                          key={page.id}
                          page={page}
                          index={index}
                          number={numbers[index]}
                          count={pages.length}
                          disabled={!!busy}
                          onMove={move}
                          onChange={change}
                        />
                      ))}
                      {provided.placeholder}
                    </ol>
                  )}
                </Droppable>
              </DragDropContext>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
