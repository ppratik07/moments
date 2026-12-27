'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { toast } from 'sonner';
import '@/app/stitch-landing.css';
import { MemoryLaneLogo } from '@/components/brand/MemoryLaneLogo';
import { BoothCamera } from '@/components/booth/BoothCamera';
import { BoothEditor } from '@/components/booth/BoothEditor';
import { BoothGallery } from '@/components/booth/BoothGallery';
import { primaryButton } from '@/components/booth/styles';
import { submitPhoto, type Booth } from '@/lib/booth/api';
import { api, ApiError } from '@/lib/spaces/api';

const REFRESH_MS = 20_000;

export default function BoothPage() {
  const token = useParams<{ token: string }>()?.token ?? '';
  const [booth, setBooth] = useState<Booth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  const [done, setDone] = useState(false);
  const [name, setName] = useState('');

  const refresh = useCallback(async () => {
    try {
      setBooth(await api<Booth>(`/api/booth/${encodeURIComponent(token)}`));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
      // Keep the booth usable through a network blip, but not once it is closed.
      if (err instanceof ApiError && err.status === 404) setBooth(null);
    }
  }, [token]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  if (!booth) {
    return (
      <main className="stitch-landing flex min-h-[100dvh] flex-col items-center justify-center gap-6 p-6 text-center">
        <MemoryLaneLogo />
        {error ? <p role="alert">{error}</p> : <p role="status">Opening the photo booth…</p>}
      </main>
    );
  }

  const submit = async (blob: Blob, caption: string) => {
    await submitPhoto(token, blob, name.trim(), caption);
    toast.success('Your photo is in the book!');
    setPhoto(null);
    setDone(true);
    void refresh();
  };

  return (
    <main className="stitch-landing min-h-[100dvh] px-5 py-8">
      <div className="mx-auto max-w-md">
        <MemoryLaneLogo className="mb-6 justify-center" />
        <h1 className="mb-6 break-words text-center font-serif text-3xl font-bold">{booth.eventName}</h1>
        {photo ? (
          <BoothEditor
            boothToken={token}
            photo={photo}
            eventName={booth.eventName}
            name={name}
            onNameChange={setName}
            onRetake={() => setPhoto(null)}
            onSubmit={submit}
          />
        ) : done ? (
          <div className="rounded-2xl bg-[var(--color-surface-container-low)] p-8 text-center">
            <h2 className="font-serif text-2xl font-bold">Thank you, {name.trim()}!</h2>
            <p className="mb-6 mt-2">Your photo is in the book and in the gallery below.</p>
            <button type="button" className={primaryButton} onClick={() => setDone(false)}>
              Take another
            </button>
          </div>
        ) : (
          <BoothCamera onPhoto={setPhoto} />
        )}
      </div>

      <section className="mx-auto mt-12 max-w-4xl" aria-labelledby="gallery-title">
        <h2 id="gallery-title" className="mb-4 font-serif text-2xl font-bold">
          Event gallery
        </h2>
        {booth.photos.length ? (
          <BoothGallery photos={booth.photos} />
        ) : (
          <p>No photos yet. Yours could be the first.</p>
        )}
      </section>
    </main>
  );
}
