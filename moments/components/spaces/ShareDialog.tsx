'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { studioFieldClassName, studioLabelClassName } from '@/components/dashboard/StudioAppHeader';
import { api, type ShareState } from '@/lib/spaces/api';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spaceId: string;
  share: ShareState;
  getToken: () => Promise<string | null>;
  onChange: (share: ShareState) => void;
};

const primary =
  'rounded-lg bg-[var(--color-primary)] px-4 py-2.5 font-label-lg text-[var(--color-on-primary)] hover:bg-[var(--color-primary-container)] disabled:opacity-60';
const secondary =
  'rounded-lg border border-[var(--color-outline-variant)] px-4 py-2.5 font-label-lg text-[var(--color-on-surface)] hover:bg-[var(--color-surface-container-low)] disabled:opacity-60';

export function ShareDialog({ open, onOpenChange, spaceId, share, getToken, onChange }: Props) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const link = share && typeof window !== 'undefined' ? `${window.location.origin}/s/${share.token}` : '';

  const run = async (request: () => Promise<ShareState>, message: string) => {
    setBusy(true);
    try {
      onChange(await request());
      setPassword('');
      toast.success(message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update sharing.');
    } finally {
      setBusy(false);
    }
  };

  const put = async (body: object) =>
    (await api<{ share: ShareState }>(`/api/spaces/${spaceId}/share`, { method: 'PUT', token: await getToken(), body })).share;

  const passwordTooShort = password.length > 0 && password.length < 6;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="stitch-landing">
        <DialogTitle className="font-headline-sm">Share this memory space</DialogTitle>
        <DialogDescription className="font-body-sm text-[var(--color-on-surface-variant)]">
          {share
            ? 'Anyone with this link can visit' + (share.hasPassword ? ' after entering the password.' : '.')
            : 'This space is private. Create a link to invite others in.'}
        </DialogDescription>

        {share && (
          <div className="flex gap-2">
            <input readOnly value={link} aria-label="Share link" className={studioFieldClassName()} onFocus={(e) => e.target.select()} />
            <button
              type="button"
              className={primary}
              onClick={() =>
                navigator.clipboard.writeText(link).then(
                  () => toast.success('Link copied'),
                  () => toast.error('Could not copy. Select the link and copy it.')
                )
              }
            >
              Copy
            </button>
          </div>
        )}

        <label>
          <span className={studioLabelClassName()}>
            {share?.hasPassword ? 'Change password' : 'Password (recommended)'}
          </span>
          <input
            type="password"
            autoComplete="new-password"
            value={password}
            maxLength={128}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 6 characters"
            className={studioFieldClassName()}
          />
        </label>

        <div className="flex flex-wrap justify-end gap-2">
          {share ? (
            <>
              <button
                type="button"
                className={`${secondary} mr-auto text-[var(--color-error)]`}
                disabled={busy}
                onClick={() => {
                  if (!confirm('Turn off this link? Anyone using it will lose access.')) return;
                  void run(async () => {
                    await api(`/api/spaces/${spaceId}/share`, { method: 'DELETE', token: await getToken() });
                    return null;
                  }, 'Sharing turned off');
                }}
              >
                Revoke link
              </button>
              {share.hasPassword && (
                <button type="button" className={secondary} disabled={busy} onClick={() => run(() => put({ password: null }), 'Password removed')}>
                  Remove password
                </button>
              )}
              <button type="button" className={primary} disabled={busy || password.length < 6} onClick={() => run(() => put({ password }), 'Password saved')}>
                Save password
              </button>
            </>
          ) : (
            <button
              type="button"
              className={primary}
              disabled={busy || passwordTooShort}
              onClick={() => run(() => put(password ? { password } : {}), 'Link created')}
            >
              Create link
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
