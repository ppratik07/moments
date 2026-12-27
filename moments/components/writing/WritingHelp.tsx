'use client';

import { useEffect, useId, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { studioFieldClassName, studioLabelClassName } from '@/components/dashboard/StudioAppHeader';
import { cn } from '@/lib/utils';
import {
  isWritingAvailable,
  suggest,
  type WritingTarget,
  type WritingTask,
} from '@/lib/writing/api';

const TASKS = [
  { id: 'note', label: 'Help me write' },
  { id: 'caption', label: 'Suggest captions' },
  { id: 'polish', label: 'Polish my text' },
] as const;

const TONES = [
  { id: 'warm', label: 'Warm' },
  { id: 'heartfelt', label: 'Heartfelt' },
  { id: 'funny', label: 'Funny' },
  { id: 'simple', label: 'Simple' },
] as const;

type Props = {
  target: WritingTarget;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  initialTask: WritingTask;
};

const chip = (active: boolean) =>
  cn(
    'min-h-[40px] rounded-full border px-3 text-sm transition-colors',
    active
      ? 'border-[var(--color-primary)] bg-[var(--color-primary-fixed)] text-[var(--color-primary)]'
      : 'border-[var(--color-outline-variant)] text-[var(--color-on-surface-variant)] hover:bg-[var(--color-surface-container-low)]'
  );

/**
 * Optional AI help under a text field. Nothing is changed until the person
 * picks a suggestion, and that can be undone. Renders no <form>, because it is
 * used inside other forms.
 */
export function WritingHelp({ target, value, onChange, maxLength, initialTask }: Props) {
  const id = useId();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [task, setTask] = useState<WritingTask>(initialTask);
  const [tone, setTone] = useState<string>('warm');
  const [recipient, setRecipient] = useState('');
  const [relationship, setRelationship] = useState('');
  const [about, setAbout] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replaced, setReplaced] = useState<{ before: string; after: string } | null>(null);

  useEffect(() => {
    let active = true;
    void isWritingAvailable().then((result) => active && setAvailable(result));
    return () => {
      active = false;
    };
  }, []);

  if (!available) {
    // Visitors never see a feature that is switched off; developers see why.
    return available === false && process.env.NODE_ENV === 'development' ? (
      <p className="text-sm text-[var(--color-on-surface-variant)]">
        AI writing help is off. Set the AZURE_OPENAI_* values in server/.env and restart the server.
      </p>
    ) : null;
  }

  const ready =
    task === 'polish' ? value.trim() : task === 'caption' ? about.trim() : recipient.trim();

  const choose = (next: WritingTask) => {
    setTask(next);
    setSuggestions([]);
    setError(null);
  };

  const run = async () => {
    if (!ready || loading) return;
    setLoading(true);
    setError(null);
    setSuggestions([]);
    try {
      const input =
        task === 'polish'
          ? { text: value }
          : task === 'caption'
            ? { about }
            : { recipient, relationship, about };
      setSuggestions(await suggest(target, { task, tone, maxLength, ...input }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const apply = (suggestion: string) => {
    setReplaced({ before: value, after: suggestion });
    onChange(suggestion);
    setSuggestions([]);
    setOpen(false);
  };

  // Enter would otherwise submit the form around this panel.
  const onEnter = (event: React.KeyboardEvent) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void run();
  };

  const field = (name: string, label: string, text: string, set: (v: string) => void, placeholder: string) => (
    <div>
      <label htmlFor={`${id}-${name}`} className={studioLabelClassName()}>
        {label}
      </label>
      <input
        id={`${id}-${name}`}
        value={text}
        maxLength={500}
        placeholder={placeholder}
        onChange={(e) => set(e.target.value)}
        onKeyDown={onEnter}
        className={studioFieldClassName()}
      />
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={() => setOpen(!open)}
          className="inline-flex min-h-[40px] items-center gap-2 font-label-lg text-[var(--color-primary)] hover:underline"
        >
          <Sparkles className="h-4 w-4" aria-hidden />
          Not sure what to say?
        </button>
        {replaced && value === replaced.after && (
          <button
            type="button"
            onClick={() => {
              onChange(replaced.before);
              setReplaced(null);
            }}
            className="min-h-[40px] text-sm underline"
          >
            Undo
          </button>
        )}
      </div>

      <div
        id={`${id}-panel`}
        hidden={!open}
        className="mt-2 rounded-xl border border-[var(--color-outline-variant)] p-4"
      >
        <div className="flex flex-col gap-4">
          <div role="group" aria-label="What would you like help with?" className="flex flex-wrap gap-2">
            {TASKS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={task === option.id}
                disabled={loading}
                onClick={() => choose(option.id)}
                className={chip(task === option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>

          {task === 'note' && (
            <>
              {field('recipient', 'Who is it for?', recipient, setRecipient, 'Grandma Rose')}
              {field('relationship', 'How do you know them? (optional)', relationship, setRelationship, 'I’m her grandson')}
              {field('about', 'Anything to mention? (optional)', about, setAbout, 'Baking together on Sundays')}
            </>
          )}
          {task === 'caption' &&
            field('about', 'What’s in the photo?', about, setAbout, 'All of us on the beach at sunset')}
          {task === 'polish' && !value.trim() && (
            <p className="text-sm">Write a few words in the box above first, then come back to polish them.</p>
          )}

          <div role="group" aria-label="Tone" className="flex flex-wrap gap-2">
            {TONES.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={tone === option.id}
                disabled={loading}
                onClick={() => setTone(option.id)}
                className={chip(tone === option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={!ready || loading}
            onClick={() => void run()}
            className="min-h-[44px] rounded-lg bg-[var(--color-primary)] px-4 font-label-lg text-[var(--color-on-primary)] hover:bg-[var(--color-primary-container)] disabled:opacity-60"
          >
            {loading ? 'Writing…' : 'Get suggestions'}
          </button>
          <p className="text-sm text-[var(--color-on-surface-variant)]">
            What you enter, and the title and occasion, are sent to an AI service (Microsoft Azure).
          </p>

          <div aria-live="polite" className="flex flex-col gap-2">
            {error && <p className="text-sm text-[var(--color-error)]">{error}</p>}
            {suggestions.length > 0 && <p className="text-sm">Pick one to use it. You can still edit it.</p>}
            {suggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => apply(suggestion)}
                className="whitespace-pre-wrap break-words rounded-lg border border-[var(--color-outline-variant)] bg-[var(--color-surface-container-low)] p-3 text-left hover:border-[var(--color-primary)]"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
