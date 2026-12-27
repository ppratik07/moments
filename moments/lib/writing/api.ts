import { api } from '@/lib/spaces/api';

export type WritingTask = 'caption' | 'polish' | 'note';

/** Where the text will be used. Only spaces need a signed-in owner. */
export type WritingTarget =
  | { projectId: string }
  | { boothToken: string }
  | { spaceId: string; getToken: () => Promise<string | null> };

export type WritingRequest = {
  task: WritingTask;
  tone: string;
  maxLength: number;
  text?: string;
  about?: string;
  recipient?: string;
  relationship?: string;
};

let availability: Promise<boolean> | null = null;

/** Asked once per visit; a failed check is retried next time. */
export function isWritingAvailable(): Promise<boolean> {
  availability ??= api<{ available: boolean }>('/api/writing').then(
    (result) => result.available,
    () => {
      availability = null;
      return false;
    }
  );
  return availability;
}

export async function suggest(target: WritingTarget, request: WritingRequest): Promise<string[]> {
  let token: string | null = null;
  let where: object = target;
  if ('spaceId' in target) {
    token = await target.getToken();
    where = { spaceId: target.spaceId };
  }
  const result = await api<{ suggestions: string[] }>('/api/writing', {
    method: 'POST',
    token,
    body: { ...request, ...where },
  });
  return result.suggestions;
}
