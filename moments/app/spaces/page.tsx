'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { AlertCircle, Globe, Link2, Plus } from 'lucide-react';
import { RotatingLines } from 'react-loader-spinner';
import '@/app/stitch-landing.css';
import { DashboardAppHeader } from '@/components/dashboard/DashboardAppHeader';
import { api, mediaUrl, type SpaceSummary } from '@/lib/spaces/api';

export default function SpacesPage() {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const router = useRouter();
  const [spaces, setSpaces] = useState<SpaceSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      router.replace('/');
      return;
    }
    (async () => {
      try {
        const data = await api<{ spaces: SpaceSummary[] }>('/api/spaces', { token: await getToken() });
        setSpaces(data.spaces);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load your spaces.');
      }
    })();
  }, [isLoaded, isSignedIn, getToken, router]);

  return (
    <div className="stitch-landing min-h-screen bg-[var(--color-surface-container-low)]">
      <DashboardAppHeader
        title="360° Memory Spaces"
        subtitle="Step back into a place, and leave photos, voices and messages where they belong."
        createHref="/spaces/new"
        createLabel="New space"
        navHref="/dashboard"
        navLabel="Memory books"
      />
      <main className="mx-auto max-w-7xl px-6 pb-24 pt-6 sm:px-10 lg:px-16 xl:px-20">
        {!spaces && !error && (
          <div className="flex min-h-[40vh] items-center justify-center">
            <RotatingLines visible strokeColor="#9a4111" strokeWidth="4" width="72" ariaLabel="Loading spaces" />
          </div>
        )}
        {error && (
          <div role="alert" className="mx-auto flex max-w-2xl gap-3 rounded-xl bg-[var(--color-error-container)]/40 p-5 text-[var(--color-on-error-container)]">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <p>{error}</p>
          </div>
        )}
        {spaces?.length === 0 && (
          <div className="mx-auto mt-12 flex max-w-lg flex-col items-center gap-6 rounded-2xl border border-[var(--color-outline-variant)]/50 bg-[var(--color-surface)] p-8 text-center shadow-sm md:p-12">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--color-primary-fixed)] text-[var(--color-primary)]">
              <Globe className="h-8 w-8" />
            </div>
            <div>
              <h2 className="font-headline-sm">No memory spaces yet</h2>
              <p className="font-body-md mt-2 text-[var(--color-on-surface-variant)]">
                Upload a 360° photo of a place that matters and fill it with memories.
              </p>
            </div>
            <button
              type="button"
              onClick={() => router.push('/spaces/new')}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-primary)] px-6 py-3 font-label-lg text-[var(--color-on-primary)] hover:bg-[var(--color-primary-container)]"
            >
              <Plus className="h-4 w-4" /> Create your first space
            </button>
          </div>
        )}
        {!!spaces?.length && (
          <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:gap-8 xl:grid-cols-3">
            {spaces.map((space) => (
              <li key={space.id}>
                <button
                  type="button"
                  onClick={() => router.push(`/spaces/${space.id}`)}
                  className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-[var(--color-outline-variant)]/50 bg-[var(--color-surface-container-lowest)] text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-[0_12px_32px_-6px_rgba(36,28,26,0.08)]"
                >
                  <div className="relative flex h-44 items-center justify-center overflow-hidden bg-[var(--color-surface-container)] sm:h-48">
                    {space.thumbnailAssetId && space.mediaToken ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={mediaUrl(space.thumbnailAssetId, space.mediaToken)} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                    ) : (
                      <Globe className="h-10 w-10 text-[var(--color-primary)]/60" strokeWidth={1.5} />
                    )}
                    {space.shared && (
                      <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-md bg-[var(--color-secondary-container)] px-2.5 py-1 font-label-md text-[var(--color-on-secondary-container)]">
                        <Link2 className="h-3 w-3" /> Shared
                      </span>
                    )}
                  </div>
                  <div className="p-5 sm:p-6">
                    <h2 className="font-headline-sm line-clamp-1">{space.title}</h2>
                    <p className="font-body-sm mt-1 text-[var(--color-on-surface-variant)]">
                      {space.hotspotCount} {space.hotspotCount === 1 ? 'memory' : 'memories'}
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
