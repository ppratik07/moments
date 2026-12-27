import type { Request } from "express";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function text(value: unknown, field: string, max: number): string {
  if (typeof value !== "string") throw new HttpError(400, `${field} must be text`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new HttpError(400, `${field} is too long`);
  return trimmed;
}

export function requiredText(value: unknown, field: string, max: number): string {
  const result = text(value, field, max);
  if (!result) throw new HttpError(400, `${field} is required`);
  return result;
}

export const param = (req: Request, name: string) => String(req.params[name]);
