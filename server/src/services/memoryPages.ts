/**
 * The extra pages an owner can add to a book: an introduction, a timeline and
 * highlights from the contributors' notes.
 */
import { HttpError, requiredText, text } from "../utils/http";
import { LINE_HEIGHT, linesNeeded, PAGE_HEIGHT, PAGE_WIDTH } from "./bookLayouts";

export type Moment = { when: string; title: string; text: string };
export type Quote = { pageId: string; quote: string };
export type MemoryPages = {
  introduction: { included: boolean; title: string; text: string };
  timeline: { included: boolean; title: string; moments: Moment[] };
  highlights: { included: boolean; title: string; quotes: Quote[] };
};
/** The parts of a book page that are needed here. */
export type Note = { id: string; contributorName: string; message: string; included: boolean };

export const LIMITS = { title: 80, introduction: 1200, moments: 30, when: 40, momentText: 240, quotes: 12, quote: 300 };

export const emptyMemoryPages = (): MemoryPages => ({
  introduction: { included: true, title: "Introduction", text: "" },
  timeline: { included: true, title: "Our timeline", moments: [] },
  highlights: { included: true, title: "Highlights", quotes: [] },
});

const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

/**
 * The quote exactly as it stands in the message, or null if it is not there.
 * Only spacing and the style of quotation marks may differ.
 */
export function findQuote(message: string, quote: string): string | null {
  const words = oneLine(quote);
  if (!words) return null;
  const pattern = words
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/['‘’]/g, "['‘’]")
    .replace(/["“”]/g, '["“”]')
    .replace(/ /g, "\\s+");
  // Whole words only: "I love" must not be found in "I loved".
  const found = new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "u").exec(message);
  // Scripts without spaces between words have no such boundaries.
  const match = found ?? (/[\u0e00-\u0eff\u2e80-\u9fff]/.test(words) ? new RegExp(pattern, "u").exec(message) : null);
  return match ? oneLine(match[0]) : null;
}

const INTRO_SIZES = [17, 16, 15, 14, 13, 12, 11];
const HEADING_HEIGHT = 70;
const ROOM = PAGE_HEIGHT - HEADING_HEIGHT;

const introSize = (words: string) =>
  INTRO_SIZES.find((size) => linesNeeded(words, PAGE_WIDTH - 40, size) * size * LINE_HEIGHT <= ROOM);

/** Checks what the owner sent. Throws an HttpError that says what to fix. */
export function parseMemoryPages(body: any, notes: Note[]): MemoryPages {
  const part = (name: keyof MemoryPages) => {
    const value = body?.[name];
    if (!value || typeof value !== "object") throw new HttpError(400, `Missing ${name}`);
    return value;
  };
  const list = (value: unknown, field: string, max: number): any[] => {
    if (!Array.isArray(value)) throw new HttpError(400, `Missing ${field}`);
    if (value.length > max) throw new HttpError(400, `There can be up to ${max} ${field}`);
    return value;
  };
  const line = (value: unknown, field: string, max: number) => oneLine(text(value, field, max));

  const introduction = part("introduction");
  const timeline = part("timeline");
  const highlights = part("highlights");
  const introText = text(introduction.text, "The introduction", LIMITS.introduction).replace(/\n{3,}/g, "\n\n");
  if (introText && !introSize(introText)) throw new HttpError(400, "The introduction is too long for one page");

  const byId = new Map(notes.map((note) => [note.id, note]));
  return {
    introduction: {
      included: introduction.included !== false,
      title: line(introduction.title, "Title", LIMITS.title),
      text: introText,
    },
    timeline: {
      included: timeline.included !== false,
      title: line(timeline.title, "Title", LIMITS.title),
      moments: list(timeline.moments, "moments", LIMITS.moments).map((moment) => {
        const result = {
          when: oneLine(requiredText(moment?.when, "A date for each moment", LIMITS.when)),
          title: line(moment.title, "Moment title", LIMITS.title),
          text: line(moment.text, "Moment text", LIMITS.momentText),
        };
        if (!result.title && !result.text) throw new HttpError(400, `Say what happened in “${result.when}”`);
        return result;
      }),
    },
    highlights: {
      included: highlights.included !== false,
      title: line(highlights.title, "Title", LIMITS.title),
      quotes: list(highlights.quotes, "highlights", LIMITS.quotes).flatMap((item) => {
        // The note may have been deleted or changed since the screen was opened.
        const quote = findQuote(byId.get(item?.pageId)?.message ?? "", text(item?.quote, "Highlight", LIMITS.quote));
        return quote ? [{ pageId: item.pageId as string, quote }] : [];
      }),
    },
  };
}

/** One printed page. The PDF and the preview draw the same blocks. */
export type MemorySheet =
  | { kind: "introduction"; title: string; text: string; size: number }
  | { kind: "timeline"; title: string; moments: Moment[] }
  | { kind: "highlights"; title: string; quotes: { quote: string; by: string }[] };

const height = (words: string, width: number, size: number) =>
  words ? linesNeeded(words, width, size) * size * LINE_HEIGHT : 0;

/** Type sizes and widths shared with the PDF and components/book/MemorySheet.tsx. */
export const MOMENT = { whenWidth: 110, bodyWidth: 390, when: 14, title: 15, text: 13, gap: 20 };
export const QUOTE = { width: 460, quote: 17, by: 13, gap: 30 };

const momentHeight = ({ when, title, text: words }: Moment) =>
  Math.max(
    height(when, MOMENT.whenWidth, MOMENT.when),
    height(title, MOMENT.bodyWidth, MOMENT.title) + height(words, MOMENT.bodyWidth, MOMENT.text)
  ) + MOMENT.gap;

const quoteHeight = ({ quote, by }: { quote: string; by: string }) =>
  height(`“${quote}”`, QUOTE.width, QUOTE.quote) + height(`– ${by}`, QUOTE.width, QUOTE.by) + QUOTE.gap;

function paginate<T>(items: T[], heightOf: (item: T) => number): T[][] {
  const sheets: T[][] = [];
  let used = Infinity;
  for (const item of items) {
    const needed = heightOf(item);
    if (used + needed > ROOM) {
      sheets.push([]);
      used = 0;
    }
    sheets[sheets.length - 1].push(item);
    used += needed;
  }
  return sheets;
}

/** Pages for the start and end of the book. Empty or switched-off parts give none. */
export function memorySheets(saved: unknown, notes: Note[]): { front: MemorySheet[]; back: MemorySheet[] } {
  const front: MemorySheet[] = [];
  const back: MemorySheet[] = [];
  const { introduction, timeline, highlights } = { ...emptyMemoryPages(), ...(saved as Partial<MemoryPages> | null) };
  if (introduction.included && introduction.text) {
    const { title, text: words } = introduction;
    front.push({ kind: "introduction", title, text: words, size: introSize(words) ?? 11 });
  }
  if (timeline.included) {
    for (const moments of paginate(timeline.moments, momentHeight)) {
      front.push({ kind: "timeline", title: timeline.title, moments });
    }
  }
  if (highlights.included) {
    // A page that was changed, deleted or left out takes its highlights with it.
    const byId = new Map(notes.filter((note) => note.included).map((note) => [note.id, note]));
    const quotes = highlights.quotes.flatMap(({ pageId, quote }) => {
      const note = byId.get(pageId);
      const words = note && findQuote(note.message, quote);
      return words ? [{ quote: words, by: note.contributorName }] : [];
    });
    for (const sheet of paginate(quotes, quoteHeight)) {
      back.push({ kind: "highlights", title: highlights.title, quotes: sheet });
    }
  }
  return { front, back };
}
