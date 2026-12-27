import type { MemorySheet } from '@/lib/book/memories';

// Same page area, widths and type sizes as the PDF: see the server's
// services/memoryPages.ts and generateBookHtml.ts.
const WIDTH = 520;
const px = (size: number) => `${(size / WIDTH) * 100}cqw`;

function Line({ words, size, className = '' }: { words: string; size: number; className?: string }) {
  if (!words) return null;
  return (
    <p className={`whitespace-pre-line text-[#555] [overflow-wrap:anywhere] ${className}`} style={{ fontSize: px(size), lineHeight: 1.5 }}>
      {words}
    </p>
  );
}

/** Draws an introduction, timeline or highlights page in the PDF's proportions. */
export function MemorySheetView({ sheet }: { sheet: MemorySheet }) {
  return (
    <div className="w-full overflow-hidden" style={{ aspectRatio: '520 / 700', containerType: 'inline-size', fontFamily: 'Arial, sans-serif' }}>
      <h3 className="truncate text-center font-bold text-[#333]" style={{ fontSize: px(22), lineHeight: px(36), marginBottom: px(34) }}>
        {sheet.title}
      </h3>
      {sheet.kind === 'introduction' && (
        <div style={{ padding: `0 ${px(20)}` }}>
          <Line words={sheet.text} size={sheet.size} />
        </div>
      )}
      {sheet.kind === 'timeline' &&
        sheet.moments.map((moment, i) => (
          <div key={i} className="flex justify-between" style={{ marginBottom: px(20) }}>
            <div className="shrink-0" style={{ width: px(110) }}>
              <Line words={moment.when} size={14} className="font-bold !text-[#333]" />
            </div>
            <div className="shrink-0" style={{ width: px(390) }}>
              <Line words={moment.title} size={15} className="font-bold !text-[#333]" />
              <Line words={moment.text} size={13} />
            </div>
          </div>
        ))}
      {sheet.kind === 'highlights' &&
        sheet.quotes.map(({ quote, by }, i) => (
          <div key={i} className="mx-auto text-center" style={{ width: px(460), marginBottom: px(30) }}>
            <Line words={`“${quote}”`} size={17} className="italic !text-[#333]" />
            <Line words={`– ${by}`} size={13} />
          </div>
        ))}
    </div>
  );
}
