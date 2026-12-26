'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { ArrowLeft, Settings2, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import '@/app/stitch-landing.css';
import { SpaceEditor } from '@/components/spaces/SpaceEditor';
import { ShareDialog } from '@/components/spaces/ShareDialog';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { studioFieldClassName, studioLabelClassName } from '@/components/dashboard/StudioAppHeader';
import { api, type OwnedSpace } from '@/lib/spaces/api';
import { setPanorama } from '@/lib/spaces/panorama';

export default function SpacePage() {
  const id = useParams<{ id: string }>()?.id ?? '';
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const router = useRouter();
  const [space, setSpace] = useState<OwnedSpace | null>(null);
  const [session, setSession] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      router.replace('/');
      return;
    }
    (async () => {
      try {
        const data = await api<{ space: OwnedSpace; mediaToken: string }>(`/api/spaces/${id}`, { token: await getToken() });
        setSpace(data.space);
        setSession(data.mediaToken);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not open this space.');
      }
    })();
  }, [id, isLoaded, isSignedIn, getToken, router]);

  const update = useCallback(
    (change: (current: OwnedSpace) => OwnedSpace) => setSpace((current) => current && change(current)),
    []
  );

  const fail = (err: unknown) => toast.error(err instanceof Error ? err.message : 'Something went wrong');

  const uploadPanorama = async (file?: File) => {
    if (!file) return;
    setProgress(0);
    try {
      const data = await setPanorama<{ space: OwnedSpace }>(id, file, getToken, setProgress);
      setSpace(data.space);
      setDetailsOpen(false);
    } catch (err) {
      fail(err);
    } finally {
      setProgress(null);
    }
  };

  const saveDetails = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const data = await api<{ space: OwnedSpace }>(`/api/spaces/${id}`, {
        method: 'PATCH',
        token: await getToken(),
        body: { title: form.get('title'), description: form.get('description') },
      });
      setSpace(data.space);
      setDetailsOpen(false);
    } catch (err) {
      fail(err);
    }
  };

  const deleteSpace = async () => {
    if (!confirm('Delete this space and every memory in it? This cannot be undone.')) return;
    try {
      await api(`/api/spaces/${id}`, { method: 'DELETE', token: await getToken() });
      router.push('/spaces');
    } catch (err) {
      fail(err);
    }
  };

  if (!space) {
    return (
      <div className="stitch-landing flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <p role={error ? 'alert' : 'status'}>{error ?? 'Opening your space…'}</p>
        {error && (
          <Link href="/spaces" className="underline">
            Back to spaces
          </Link>
        )}
      </div>
    );
  }

  const button = 'inline-flex items-center gap-2 rounded-lg px-3 py-2 font-label-lg';
  const picker = (label: string) => (
    <label className="inline-flex cursor-pointer justify-center rounded-lg border border-[var(--color-outline-variant)] px-4 py-2.5 font-label-lg hover:bg-[var(--color-surface-container-low)] focus-within:outline-2">
      {progress === null ? label : `Uploading… ${progress}%`}
      <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={progress !== null} onChange={(e) => void uploadPanorama(e.target.files?.[0])} />
    </label>
  );

  return (
    <div className="stitch-landing flex h-[100dvh] flex-col">
      <header className="flex items-center gap-2 border-b border-[var(--color-outline-variant)]/40 px-3 py-2 sm:px-6">
        <Link href="/spaces" className={button} aria-label="Back to spaces">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="font-title-editorial min-w-0 flex-1 truncate">{space.title}</h1>
        <button type="button" className={button} onClick={() => setDetailsOpen(true)} aria-label="Space settings">
          <Settings2 className="h-5 w-5" />
          <span className="hidden sm:inline">Settings</span>
        </button>
        <button type="button" className={`${button} bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-container)]`} onClick={() => setShareOpen(true)}>
          <Share2 className="h-4 w-4" /> Share
        </button>
      </header>

      <div className="min-h-0 flex-1">
        {space.panorama ? (
          <SpaceEditor key={space.panorama.id} space={space} session={session} getToken={getToken} onChange={update} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
            <h2 className="font-headline-sm">Add a panorama to bring this space to life</h2>
            {picker('Choose a 360° image')}
          </div>
        )}
      </div>

      <ShareDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        spaceId={space.id}
        share={space.share}
        getToken={getToken}
        onChange={(share) => update((current) => ({ ...current, share }))}
      />

      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className="stitch-landing">
          <DialogTitle className="font-headline-sm">Space settings</DialogTitle>
          <DialogDescription className="sr-only">Edit the title, description and panorama.</DialogDescription>
          <form onSubmit={saveDetails} className="flex flex-col gap-4">
            <label>
              <span className={studioLabelClassName()}>Title</span>
              <input name="title" required maxLength={120} defaultValue={space.title} className={studioFieldClassName()} />
            </label>
            <label>
              <span className={studioLabelClassName()}>Description</span>
              <textarea name="description" rows={3} maxLength={2000} defaultValue={space.description ?? ''} className={studioFieldClassName()} />
            </label>
            <button type="submit" className="rounded-lg bg-[var(--color-primary)] py-2.5 font-label-lg text-[var(--color-on-primary)]">
              Save details
            </button>
          </form>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-outline-variant)]/50 pt-4">
            <button type="button" className="font-label-lg text-[var(--color-error)]" onClick={deleteSpace}>
              Delete space
            </button>
            {picker('Replace panorama')}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
