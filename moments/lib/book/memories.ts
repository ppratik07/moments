import { api } from '@/lib/spaces/api';

export type Moment = { when: string; title: string; text: string };
export type Quote = { pageId: string; quote: string };
export type MemoryPages = {
  introduction: { included: boolean; title: string; text: string };
  timeline: { included: boolean; title: string; moments: Moment[] };
  highlights: { included: boolean; title: string; quotes: Quote[] };
};
export type Part = keyof MemoryPages;
export type Note = { pageId: string; contributorName: string; sentences: string[] };
export type Limits = Record<'title' | 'introduction' | 'moments' | 'when' | 'momentText' | 'quotes' | 'quote', number>;

/** A printed page, laid out by the server in services/memoryPages.ts. */
export type MemorySheet =
  | { kind: 'introduction'; title: string; text: string; size: number }
  | { kind: 'timeline'; title: string; moments: Moment[] }
  | { kind: 'highlights'; title: string; quotes: { quote: string; by: string }[] };

const path = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/memory-pages`;

export const getMemories = (projectId: string, token: string | null) =>
  api<{ aiAvailable: boolean; limits: Limits; memoryPages: MemoryPages; notes: Note[] }>(path(projectId), { token });

export const saveMemories = (projectId: string, token: string | null, body: MemoryPages) =>
  api<{ memoryPages: MemoryPages }>(path(projectId), { method: 'PUT', token, body });

export const suggestMemories = (projectId: string, token: string | null, part: Part, useAi: boolean) =>
  api<{ text?: string; moments?: Moment[]; quotes?: Quote[] }>(`${path(projectId)}/suggest`, {
    method: 'POST',
    token,
    body: { part, useAi },
  });
