import crypto from "crypto";
import { promisify } from "util";

const scrypt = promisify(crypto.scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number
) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(
  password: string,
  stored: string
): Promise<boolean> {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await scrypt(
    password,
    Buffer.from(salt, "base64"),
    expected.length
  );
  return crypto.timingSafeEqual(actual, expected);
}

export const randomToken = (bytes = 32) =>
  crypto.randomBytes(bytes).toString("base64url");

export const hashToken = (token: string) =>
  crypto.createHash("sha256").update(token).digest("hex");

/** Fixed-window limiter. In memory, so limits are per server instance. */
export function createLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return {
    allow(key: string): boolean {
      const now = Date.now();
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      }
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + windowMs });
        return true;
      }
      entry.count += 1;
      return entry.count <= max;
    },
  };
}

export type AssetKind = "panorama" | "image" | "audio" | "video";

export const MAX_BYTES: Record<AssetKind, number> = {
  panorama: 25 * 1024 * 1024,
  image: 10 * 1024 * 1024,
  audio: 25 * 1024 * 1024,
  video: 100 * 1024 * 1024,
};

/**
 * Identifies a file by its leading bytes so that the client-supplied
 * Content-Type is never trusted. Returns null if not allowed for this kind.
 */
export function sniffContentType(
  head: Buffer,
  kind: AssetKind
): { contentType: string; ext: string } | null {
  const ascii = (from: number, to: number) => head.toString("latin1", from, to);
  const hit = (contentType: string, ext: string) => ({ contentType, ext });

  if (kind === "panorama" || kind === "image") {
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)
      return hit("image/jpeg", "jpg");
    if (ascii(0, 8) === "\x89PNG\r\n\x1a\n") return hit("image/png", "png");
    if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP")
      return hit("image/webp", "webp");
    if (kind === "image" && ascii(0, 4) === "GIF8")
      return hit("image/gif", "gif");
    return null;
  }

  const isWebm = head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3;
  const isFtyp = ascii(4, 8) === "ftyp";
  const brand = ascii(8, 12);
  // HEIF/AVIF stills share the ftyp container.
  if (isFtyp && /^(heic|heix|mif1|avif)/.test(brand)) return null;

  if (kind === "audio") {
    if (ascii(0, 3) === "ID3") return hit("audio/mpeg", "mp3");
    if (head[0] === 0xff && (head[1] & 0xf6) === 0xf0)
      return hit("audio/aac", "aac");
    if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)
      return hit("audio/mpeg", "mp3");
    if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE")
      return hit("audio/wav", "wav");
    if (ascii(0, 4) === "OggS") return hit("audio/ogg", "ogg");
    if (isFtyp) return hit("audio/mp4", "m4a");
    if (isWebm) return hit("audio/webm", "webm");
    return null;
  }

  if (isFtyp) {
    return brand.startsWith("qt")
      ? hit("video/quicktime", "mov")
      : hit("video/mp4", "mp4");
  }
  if (isWebm) return hit("video/webm", "webm");
  return null;
}
