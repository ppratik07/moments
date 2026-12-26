'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Lock } from 'lucide-react';
import '@/app/stitch-landing.css';
import { MemoryLaneLogo } from '@/components/brand/MemoryLaneLogo';
import { studioFieldClassName } from '@/components/dashboard/StudioAppHeader';
import { SpaceVisitor } from '@/components/spaces/SpaceVisitor';
import { api, type Space } from '@/lib/spaces/api';

type State =
  | { view: 'loading' }
  | { view: 'password' }
  | { view: 'message'; message: string }
  | { view: 'space'; space: Space; session: string };

export default function SharedSpacePage() {
  const token = useParams<{ token: string }>()?.token ?? '';
  const [state, setState] = useState<State>({ view: 'loading' });
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const storageKey = `space-session:${token}`;
  const base = `/api/shared/${encodeURIComponent(token)}`;

  const show = useCallback((space: Space, session: string) => {
    setState(
      space.panorama
        ? { view: 'space', space, session }
        : { view: 'message', message: 'This memory space is still being prepared. Please visit again soon.' }
    );
  }, []);

  const unlock = useCallback(
    async (secret?: string) => {
      const data = await api<{ space: Space; session: string }>(`${base}/access`, {
        method: 'POST',
        body: { password: secret },
      });
      sessionStorage.setItem(storageKey, data.session);
      show(data.space, data.session);
    },
    [base, storageKey, show]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const saved = sessionStorage.getItem(storageKey);
        const data = await api<{ space?: Space; passwordRequired?: boolean }>(base, { token: saved });
        if (cancelled) return;
        if (data.space) show(data.space, saved!);
        else if (data.passwordRequired) setState({ view: 'password' });
        else await unlock();
      } catch (err) {
        if (!cancelled) setState({ view: 'message', message: (err as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [base, storageKey, show, unlock]);

  if (state.view === 'space') return <SpaceVisitor space={state.space} session={state.session} />;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await unlock(password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="stitch-landing flex min-h-[100dvh] items-center justify-center bg-[var(--color-surface-container-low)] p-6">
      <div className="w-full max-w-sm rounded-2xl border border-[var(--color-outline-variant)]/50 bg-[var(--color-surface)] p-8 text-center shadow-sm">
        <MemoryLaneLogo className="mb-6 justify-center" />
        {state.view === 'loading' && <p role="status">Opening…</p>}
        {state.view === 'message' && <p role="alert">{state.message}</p>}
        {state.view === 'password' && (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <Lock className="mx-auto h-8 w-8 text-[var(--color-primary)]" aria-hidden />
            <h1 className="font-headline-sm">These memories are private</h1>
            <input
              type="password"
              autoFocus
              required
              maxLength={128}
              aria-label="Password"
              placeholder="Enter the password you were given"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={studioFieldClassName()}
            />
            {error && (
              <p role="alert" className="font-body-sm text-[var(--color-error)]">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy} className="rounded-lg bg-[var(--color-primary)] py-3 font-label-lg text-[var(--color-on-primary)] hover:bg-[var(--color-primary-container)] disabled:opacity-60">
              {busy ? 'Checking…' : 'Open'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
