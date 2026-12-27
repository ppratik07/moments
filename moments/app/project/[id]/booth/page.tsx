'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { Trash2 } from 'lucide-react';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import '@/app/stitch-landing.css';
import { BoothGallery } from '@/components/booth/BoothGallery';
import { primaryButton, secondaryButton } from '@/components/booth/styles';
import Sidebar from '@/components/dashboard/SideBar';
import { studioFieldClassName } from '@/components/dashboard/StudioAppHeader';
import { Header } from '@/components/landing/Header';
import { useFetchProject } from '@/hooks/useFetchProject';
import type { OwnedBooth, OwnedBoothPhoto } from '@/lib/booth/api';
import { api } from '@/lib/spaces/api';

export default function BoothSettingsPage() {
  const projectId = useParams<{ id: string }>()?.id ?? '';
  const { imageKey } = useFetchProject(projectId);
  const { getToken } = useAuth();
  const [booth, setBooth] = useState<OwnedBooth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);
  const base = `/api/projects/${encodeURIComponent(projectId)}/booth`;
  const token = booth?.token ?? null;
  const link = token ? `${window.location.origin}/booth/${token}` : '';

  const load = useCallback(async () => {
    try {
      setBooth(await api<OwnedBooth>(base, { token: await getToken() }));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [base, getToken]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setQr('');
    if (!link) return;
    let stale = false;
    // Large enough to print on a table card or poster.
    QRCode.toDataURL(link, { width: 1024, margin: 2 }).then(
      (url) => !stale && setQr(url),
      () => toast.error('Could not create the QR code.')
    );
    return () => {
      stale = true;
    };
  }, [link]);

  const run = async (method: 'PUT' | 'DELETE', path: string, message: string) => {
    setBusy(true);
    try {
      await api(path, { method, token: await getToken() });
      await load();
      toast.success(message);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    if (!confirm('Close the photo booth? The current link and QR code will stop working for good. Photos stay in the book.')) return;
    void run('DELETE', base, 'Photo booth closed');
  };

  const remove = (photo: OwnedBoothPhoto) => {
    if (!confirm(`Remove ${photo.name}'s photo from the gallery and the book? This cannot be undone.`)) return;
    void run('DELETE', `${base}/photos/${photo.id}`, 'Photo removed');
  };

  return (
    <div>
      <Header isSignedIn={true} />
      <div className="flex min-h-screen flex-col bg-gray-50 pt-20 sm:flex-row">
        <Sidebar imageKey={imageKey || ''} projectId={projectId} />
        <main className="stitch-landing min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <h1 className="font-serif text-3xl font-bold">Photo booth</h1>
          <p className="mb-8 mt-2 max-w-2xl">
            Guests scan a QR code, take a photo, choose a filter and frame, and add it straight to your book. No account
            needed.
          </p>

          {!booth ? (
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
              {token ? (
                <section className="flex flex-col gap-6 rounded-2xl border border-[var(--color-outline-variant)]/50 bg-white p-6 md:flex-row">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {qr && <img src={qr} alt="QR code that opens the photo booth" className="h-56 w-56 self-center" />}
                  <div className="flex min-w-0 flex-1 flex-col justify-center gap-4">
                    <p>Put this code on tables or a poster. Anyone with it can add photos and see the event gallery.</p>
                    <input
                      readOnly
                      value={link}
                      aria-label="Photo booth link"
                      onFocus={(e) => e.target.select()}
                      className={studioFieldClassName()}
                    />
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        className={primaryButton}
                        onClick={() =>
                          navigator.clipboard.writeText(link).then(
                            () => toast.success('Link copied'),
                            () => toast.error('Could not copy. Select the link and copy it.')
                          )
                        }
                      >
                        Copy link
                      </button>
                      {qr && (
                        <a href={qr} download="photo-booth-qr.png" className={secondaryButton}>
                          Download QR code
                        </a>
                      )}
                      <a href={link} target="_blank" rel="noreferrer" className={secondaryButton}>
                        Open booth
                      </a>
                      <button
                        type="button"
                        className={`${secondaryButton} !text-[var(--color-error)]`}
                        disabled={busy}
                        onClick={close}
                      >
                        Close booth
                      </button>
                    </div>
                  </div>
                </section>
              ) : (
                <button
                  type="button"
                  className={primaryButton}
                  disabled={busy}
                  onClick={() => void run('PUT', base, 'Photo booth is open')}
                >
                  Open the photo booth
                </button>
              )}

              <div className="mb-4 mt-10 flex items-center justify-between gap-4">
                <h2 className="font-serif text-2xl font-bold">Photos ({booth.photos.length})</h2>
                <button type="button" className={secondaryButton} onClick={() => void load()}>
                  Refresh
                </button>
              </div>
              {booth.photos.length ? (
                <BoothGallery
                  photos={booth.photos}
                  action={(photo) => (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => remove(photo)}
                      aria-label={`Remove photo by ${photo.name}`}
                      className="mt-1 inline-flex min-h-[44px] items-center gap-1.5 text-sm text-[var(--color-error)] hover:underline disabled:opacity-60"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                      Remove
                    </button>
                  )}
                />
              ) : (
                <p>No booth photos yet.</p>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
