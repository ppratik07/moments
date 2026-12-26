import type { Request } from "express";
import type { PrismaClient } from "@prisma/client";
import { sniffContentType } from "../services/spaceSecurity";

/** Identifies a book photo by its bytes, never by the declared Content-Type. */
export function sniffPhoto(body: Buffer) {
  const image = sniffContentType(body.subarray(0, 16), "image");
  if (image) return image;
  // iPhone originals: accepted here, unlike in memory spaces.
  if (/^ftyp(heic|heix|mif1)/.test(body.toString("latin1", 4, 12))) {
    return { contentType: "image/heic", ext: "heic" };
  }
  return null;
}

/** Keys this server generates: a UUID and an extension. Rules out paths. */
export const isUploadKey = (key: unknown): key is string =>
  typeof key === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,8}$/i.test(key);

/** True if any saved book content points at this file. */
export async function isKeyInUse(prisma: PrismaClient, key: string): Promise<boolean> {
  const [row] = await prisma.$queryRaw<{ used: boolean }[]>`
    SELECT (
      EXISTS (SELECT 1 FROM "Component" WHERE strpos(coalesce(image_url, ''), ${key}) > 0
              OR strpos(coalesce(original::text, ''), ${key}) > 0)
      OR EXISTS (SELECT 1 FROM "Page", unnest(images) AS url WHERE strpos(url, ${key}) > 0)
      OR EXISTS (SELECT 1 FROM "LoginUser" WHERE "imageKey" = ${key}
              OR strpos(coalesce("uploadUrl", ''), ${key}) > 0)
      OR EXISTS (SELECT 1 FROM "Layout" WHERE strpos(config::text, ${key}) > 0)
    ) AS used`;
  return row.used;
}

/** The last X-Forwarded-For entry is the one added by the hosting proxy. */
export function clientIp(req: Request): string {
  const forwarded = String(req.headers["x-forwarded-for"] ?? "");
  return forwarded.split(",").pop()?.trim() || req.ip || "unknown";
}
