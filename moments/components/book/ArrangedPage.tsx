import type { Arrangement } from '@/lib/book/api';

// The page area the server uses for its boxes, in bookLayouts.ts.
const WIDTH = 520;
const HEIGHT = 700;

type Props = { arrangement: Arrangement; photos: string[]; message: string };

/** Draws a book page at any size, in the same proportions as the PDF. */
export function ArrangedPage({ arrangement, photos, message }: Props) {
  const place = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }): React.CSSProperties => ({
    position: 'absolute',
    left: `${(x / WIDTH) * 100}%`,
    top: `${(y / HEIGHT) * 100}%`,
    width: `${(w / WIDTH) * 100}%`,
    height: `${(h / HEIGHT) * 100}%`,
  });
  const { text } = arrangement;
  return (
    <div
      className="relative w-full overflow-hidden"
      style={{ aspectRatio: `${WIDTH} / ${HEIGHT}`, containerType: 'inline-size' }}
    >
      {arrangement.photos.map((box, i) =>
        photos[i] ? (
          // Signed links change on every visit, so next/image could not reuse its work.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={i}
            src={photos[i]}
            alt=""
            loading="lazy"
            draggable={false}
            style={{ ...place(box), objectFit: box.fit, borderRadius: 4 }}
          />
        ) : null
      )}
      {text && (
        <div
          className="flex flex-col overflow-hidden"
          style={{ ...place(text), justifyContent: text.middle ? 'center' : 'flex-start' }}
        >
          <p
            className="whitespace-pre-line text-[#555] [overflow-wrap:anywhere]"
            style={{
              fontFamily: 'Arial, sans-serif',
              fontSize: `${(text.size / WIDTH) * 100}cqw`,
              lineHeight: 1.5,
              textAlign: text.align,
              ...(text.bold && { fontWeight: 'bold', color: '#333' }),
            }}
          >
            {message}
          </p>
        </div>
      )}
    </div>
  );
}
