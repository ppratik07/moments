import { memo, useState } from 'react';
import { Draggable } from '@hello-pangea/dnd';
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical } from 'lucide-react';
import { LAYOUT_NAMES, type BookPage, type LayoutId } from '@/lib/book/api';
import { cn } from '@/lib/utils';
import { ArrangedPage } from './ArrangedPage';

type Props = {
  page: BookPage;
  index: number;
  /** Page number in the finished book; null while hidden. */
  number: number | null;
  count: number;
  disabled: boolean;
  onMove: (from: number, to: number) => void;
  onChange: (id: string, change: Partial<Pick<BookPage, 'layout' | 'included'>>) => void;
};

const iconButton =
  'inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--color-outline-variant)] hover:bg-[var(--color-surface-container-low)] disabled:opacity-40';
const control =
  'min-h-[44px] rounded-lg border border-[var(--color-outline-variant)] bg-[var(--color-surface-container-low)] px-3 text-base sm:text-sm';

export const PageRow = memo(function PageRow({ page, index, number, count, disabled, onMove, onChange }: Props) {
  const [position, setPosition] = useState<string | null>(null);
  const name = `${page.contributorName}’s page`;

  const jump = () => {
    const wanted = Number(position);
    if (position && Number.isInteger(wanted)) onMove(index, wanted - 1);
    setPosition(null);
  };

  return (
    <Draggable draggableId={page.id} index={index} isDragDisabled={disabled}>
      {(provided, snapshot) => (
        <li
          ref={provided.innerRef}
          {...provided.draggableProps}
          className={cn(
            'mb-3 flex gap-3 rounded-xl border border-[var(--color-outline-variant)] bg-white p-3 sm:gap-4',
            snapshot.isDragging && 'shadow-xl'
          )}
        >
          <span
            {...provided.dragHandleProps}
            aria-label={`Drag ${name}, position ${index + 1}`}
            className="flex w-6 shrink-0 cursor-grab items-center justify-center text-[var(--color-on-surface-variant)]"
          >
            <GripVertical className="h-5 w-5" aria-hidden />
          </span>
          <div
            className={cn(
              'w-28 shrink-0 self-start rounded border border-[var(--color-outline-variant)]/60 bg-white p-2 sm:w-40',
              !page.included && 'opacity-40'
            )}
          >
            <ArrangedPage
              arrangement={page.layouts[page.layout] ?? page.layouts.classic!}
              photos={page.photos}
              message={page.message}
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="break-words font-semibold">
              {number === null ? 'Hidden' : `Page ${number}`} · {page.contributorName}
            </p>
            {page.reason && <p className="text-sm text-[var(--color-primary)]">{page.reason}</p>}
            {page.message && (
              <p className="line-clamp-2 break-words text-sm text-[var(--color-on-surface-variant)]">{page.message}</p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select
                aria-label={`Layout of ${name}`}
                value={page.layout}
                disabled={disabled}
                onChange={(e) => onChange(page.id, { layout: e.target.value as LayoutId })}
                className={`${control} max-w-full`}
              >
                {(Object.keys(LAYOUT_NAMES) as LayoutId[])
                  .filter((id) => page.layouts[id])
                  .map((id) => (
                    <option key={id} value={id}>
                      {LAYOUT_NAMES[id]}
                    </option>
                  ))}
              </select>
              <button type="button" className={iconButton} disabled={disabled || index === 0} aria-label={`Move ${name} up`} onClick={() => onMove(index, index - 1)}>
                <ArrowUp className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" className={iconButton} disabled={disabled || index === count - 1} aria-label={`Move ${name} down`} onClick={() => onMove(index, index + 1)}>
                <ArrowDown className="h-4 w-4" aria-hidden />
              </button>
              <label className="flex items-center gap-2 text-sm">
                Position
                <input
                  inputMode="numeric"
                  aria-label={`Position of ${name}`}
                  value={position ?? String(index + 1)}
                  disabled={disabled}
                  onChange={(e) => setPosition(e.target.value.replace(/\D/g, ''))}
                  onBlur={jump}
                  onKeyDown={(e) => e.key === 'Enter' && jump()}
                  className={`${control} w-16`}
                />
              </label>
              <button
                type="button"
                className="inline-flex min-h-[44px] items-center gap-2 px-2 text-sm hover:underline disabled:opacity-40"
                disabled={disabled}
                onClick={() => onChange(page.id, { included: !page.included })}
              >
                {page.included ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
                {page.included ? 'Leave out' : 'Put back'}
              </button>
            </div>
          </div>
        </li>
      )}
    </Draggable>
  );
});
