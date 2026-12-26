'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  /** Ignore outside taps, so a half-filled form is not lost. */
  persistent?: boolean;
  /** The viewer element, so the panel also shows in fullscreen. */
  container: HTMLElement | null;
  children: React.ReactNode;
};

/** A bottom sheet on phones and a side panel on larger screens. */
export function SidePanel({ open, onClose, title, eyebrow, persistent, container, children }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="data-[state=open]:animate-in data-[state=open]:fade-in-0 fixed inset-0 z-[70] bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          onPointerDownOutside={(e) => persistent && e.preventDefault()}
          className="stitch-landing data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-8 sm:data-[state=open]:slide-in-from-right-8 fixed inset-x-0 bottom-0 z-[71] flex max-h-[85dvh] flex-col rounded-t-2xl shadow-2xl duration-300 sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[26rem] sm:rounded-l-2xl sm:rounded-tr-none"
        >
          <div className="flex items-start justify-between gap-3 px-6 pb-3 pt-5">
            <div className="min-w-0">
              {eyebrow && (
                <p className="font-label-eyebrow uppercase tracking-widest text-[var(--color-secondary)]">{eyebrow}</p>
              )}
              <Dialog.Title className="font-headline-sm break-words text-[var(--color-on-surface)]">{title}</Dialog.Title>
            </div>
            <Dialog.Close
              className="rounded-full p-2 text-[var(--color-on-surface-variant)] hover:bg-[var(--color-surface-container)]"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>
          <div className="overflow-y-auto px-6 pb-8">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
