import { api } from '@/lib/spaces/api';

type Box = { x: number; y: number; w: number; h: number };

/** Where things go on a page. Worked out by the server, which draws the PDF from the same boxes. */
export type Arrangement = {
  photos: (Box & { fit: 'cover' | 'contain' })[];
  text: (Box & { size: number; align: 'left' | 'center'; middle?: boolean; bold?: boolean }) | null;
};

export const LAYOUT_NAMES = {
  classic: 'As contributed',
  feature: 'Large photo',
  grid: 'Photo grid',
  side: 'Photos beside message',
  'message-first': 'Message first',
  quote: 'Large quote',
} as const;
export type LayoutId = keyof typeof LAYOUT_NAMES;

export type BookPage = {
  id: string;
  contributorName: string;
  message: string;
  photos: string[];
  layout: LayoutId;
  included: boolean;
  layouts: Partial<Record<LayoutId, Arrangement>>;
  /** Why a suggestion put the page here. */
  reason?: string;
};

export type Book = {
  projectName: string;
  isArranged: boolean;
  aiAvailable: boolean;
  maxAiPages: number;
  pages: BookPage[];
};

type Suggestion = { id: string; layout: LayoutId; reason: string };

const path = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/book-plan`;

export const getBook = (projectId: string, token: string | null) => api<Book>(path(projectId), { token });

export const saveBook = (projectId: string, token: string | null, pages: BookPage[]) =>
  api<void>(path(projectId), {
    method: 'PUT',
    token,
    body: { pages: pages.map(({ id, layout, included }) => ({ id, layout, included })) },
  });

export const resetBook = (projectId: string, token: string | null) =>
  api<void>(path(projectId), { method: 'DELETE', token });

/** The suggested pages in order, followed by the hidden ones. */
export async function suggestBook(
  projectId: string,
  token: string | null,
  pages: BookPage[],
  useAi: boolean
): Promise<BookPage[]> {
  const hidden = pages.filter((page) => !page.included);
  const { pages: suggested } = await api<{ pages: Suggestion[] }>(`${path(projectId)}/suggest`, {
    method: 'POST',
    token,
    body: { useAi, hidden: hidden.map((page) => page.id) },
  });
  const byId = new Map(pages.filter((page) => page.included).map((page) => [page.id, page]));
  const ordered = suggested.flatMap(({ id, layout, reason }) => {
    const page = byId.get(id);
    byId.delete(id);
    return page ? [{ ...page, layout, reason }] : [];
  });
  return [...ordered, ...byId.values(), ...hidden];
}

export function movePage<T>(pages: T[], from: number, to: number): T[] {
  const target = Math.min(Math.max(to, 0), pages.length - 1);
  if (from === target) return pages;
  const next = [...pages];
  const [page] = next.splice(from, 1);
  next.splice(target, 0, page);
  return next;
}
