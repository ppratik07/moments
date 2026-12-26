'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { toast } from 'sonner';
import '@/app/stitch-landing.css';
import { StudioAppHeader, studioFieldClassName, studioLabelClassName } from '@/components/dashboard/StudioAppHeader';
import { api } from '@/lib/spaces/api';
import { setPanorama } from '@/lib/spaces/panorama';
import { cn } from '@/lib/utils';

export default function NewSpacePage() {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState('');
  const [books, setBooks] = useState<{ id: string; projectName: string }[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      router.replace('/');
      return;
    }
    (async () => {
      // Linking a book is optional, so a failure here is not worth reporting.
      const data = await api<{ projects: typeof books }>('/api/user-projects', { token: await getToken() }).catch(() => null);
      setBooks(data?.projects ?? []);
    })();
  }, [isLoaded, isSignedIn, getToken, router]);

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return void toast.error('Please give your space a title.');
    if (!file) return void toast.error('Please choose a 360° panorama.');
    setBusy(true);
    let id: string | null = null;
    try {
      ({ id } = await api<{ id: string }>('/api/spaces', {
        method: 'POST',
        token: await getToken(),
        body: { title, description, projectId: projectId || undefined },
      }));
      await setPanorama(id, file, getToken, setProgress);
      router.push(`/spaces/${id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create the space.');
      // The space exists, so let the owner retry the upload there instead of duplicating it.
      if (id) router.push(`/spaces/${id}`);
      else setBusy(false);
    }
  };

  return (
    <div className="stitch-landing min-h-screen bg-[var(--color-surface-container-low)]">
      <StudioAppHeader backHref="/spaces" backLabel="Back to spaces" />
      <main className="mx-auto max-w-3xl px-6 py-10 sm:px-10">
        <h1 className="font-headline-lg">Create a memory space</h1>
        <p className="font-body-md mt-2 text-[var(--color-on-surface-variant)]">
          Start with a 360° photo of a place you want to return to.
        </p>
        <form onSubmit={submit} className="mt-8 flex flex-col gap-6 rounded-2xl border border-[var(--color-outline-variant)]/50 bg-[var(--color-surface)] p-6 shadow-sm sm:p-8">
          <label>
            <span className={studioLabelClassName()}>Title</span>
            <input className={studioFieldClassName()} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Grandma's kitchen" />
          </label>
          <label>
            <span className={studioLabelClassName()}>Description (optional)</span>
            <textarea className={studioFieldClassName()} rows={3} value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} />
          </label>
          {books.length > 0 && (
            <label>
              <span className={studioLabelClassName()}>Part of a memory book? (optional)</span>
              <select className={studioFieldClassName()} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Not linked</option>
                {books.map((book) => (
                  <option key={book.id} value={book.id}>
                    {book.projectName}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <span className={studioLabelClassName()}>360° panorama</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className={cn(studioFieldClassName(), 'file:mr-3 file:rounded-md file:border-0 file:bg-[var(--color-primary-fixed)] file:px-3 file:py-1 file:text-[var(--color-primary)]')}
            />
            <span className="font-body-sm mt-1 block text-[var(--color-on-surface-variant)]">
              An equirectangular (2:1) image works best. Very large images are resized to 8192 px wide.
            </span>
          </label>
          {preview && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Selected panorama" className="max-h-56 w-full rounded-xl object-cover" />
          )}
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-[var(--color-primary)] py-3 font-label-lg text-[var(--color-on-primary)] hover:bg-[var(--color-primary-container)] disabled:opacity-60"
          >
            {!busy ? 'Create space' : progress !== null && progress < 100 ? `Uploading… ${progress}%` : 'Preparing your space…'}
          </button>
        </form>
      </main>
    </div>
  );
}
