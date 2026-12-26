/**
 * 360° Immersive Memory Spaces.
 *
 *  /api/spaces/*        owner endpoints (Clerk auth, same as the rest of the API)
 *  /api/shared/:token   visitor endpoints for a share link
 *  /api/media/:assetId  authorised streaming of panoramas and attachments
 */
import fs from "fs";
import os from "os";
import path from "path";
import { pipeline } from "stream/promises";
import { Transform } from "stream";
import { Router, Request, Response, NextFunction } from "express";
import { Prisma, PrismaClient, MemorySpace } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
import { authMiddleware } from "../middleware/middleware";
import {
  putPrivateFile,
  readPrivateFile,
  deletePrivateFile,
} from "../services/spaceStorage";
import {
  AssetKind,
  MAX_BYTES,
  createLimiter,
  hashPassword,
  hashToken,
  randomToken,
  sniffContentType,
  verifyPassword,
} from "../services/spaceSecurity";

const OWNER_SESSION_MS = 12 * 60 * 60 * 1000;
const VISITOR_SESSION_MS = 6 * 60 * 60 * 1000;
const MAX_HOTSPOTS = 100;
const MAX_ASSETS = 300;
const HOTSPOT_TYPES = ["text", "image", "audio", "video"];

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== "string") throw new HttpError(400, `${field} must be text`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new HttpError(400, `${field} is too long`);
  return trimmed;
}

function requiredText(value: unknown, field: string, max: number): string {
  const result = text(value, field, max);
  if (!result) throw new HttpError(400, `${field} is required`);
  return result;
}

function angle(value: unknown, field: string, limit: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > limit) {
    throw new HttpError(400, `Invalid ${field}`);
  }
  return value;
}

const param = (req: Request, name: string) => String(req.params[name]);

const bearer = (req: Request) =>
  req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice(7)
    : "";

export function createSpacesRouter(prisma: PrismaClient): Router {
  const router = Router();
  const perClient = createLimiter(8, 15 * 60 * 1000);
  const perLink = createLimiter(50, 15 * 60 * 1000);

  async function ownedSpace(req: Request): Promise<MemorySpace> {
    const space = await prisma.memorySpace.findFirst({
      where: { id: param(req, "spaceId"), userId: req.userId || "" },
    });
    // Same answer for "missing" and "not yours".
    if (!space) throw new HttpError(404, "Memory space not found");
    return space;
  }

  async function createSession(spaceId: string, isOwner: boolean) {
    const token = randomToken();
    await prisma.spaceSession.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    await prisma.spaceSession.create({
      data: {
        id: hashToken(token),
        spaceId,
        isOwner,
        expiresAt: new Date(
          Date.now() + (isOwner ? OWNER_SESSION_MS : VISITOR_SESSION_MS)
        ),
      },
    });
    return token;
  }

  async function findSession(token: string) {
    if (!token) return null;
    const session = await prisma.spaceSession.findUnique({
      where: { id: hashToken(token) },
    });
    return session && session.expiresAt > new Date() ? session : null;
  }

  const hotspotSelect = {
    id: true,
    type: true,
    yaw: true,
    pitch: true,
    title: true,
    body: true,
    assetId: true,
    asset: { select: { contentType: true } },
  } satisfies Prisma.HotspotSelect;

  /** The only shape of a space that leaves the server. No storage keys. */
  async function spaceContent(space: MemorySpace) {
    const [hotspots, panorama] = await Promise.all([
      prisma.hotspot.findMany({
        where: { spaceId: space.id },
        orderBy: { createdAt: "asc" },
        select: hotspotSelect,
      }),
      space.panoramaAssetId
        ? prisma.spaceAsset.findUnique({
            where: { id: space.panoramaAssetId },
            select: { id: true, width: true, height: true },
          })
        : null,
    ]);
    return {
      id: space.id,
      title: space.title,
      description: space.description,
      initialYaw: space.initialYaw,
      initialPitch: space.initialPitch,
      panorama,
      hotspots,
    };
  }

  async function ownerContent(space: MemorySpace) {
    return {
      ...(await spaceContent(space)),
      projectId: space.projectId,
      share: space.shareToken
        ? { token: space.shareToken, hasPassword: !!space.sharePasswordHash }
        : null,
    };
  }

  /** Removes assets that nothing in the space refers to any more. */
  async function deleteIfUnused(assetIds: (string | null)[]) {
    for (const id of assetIds) {
      if (!id) continue;
      const [asset, hotspots, spaces] = await Promise.all([
        prisma.spaceAsset.findUnique({ where: { id } }),
        prisma.hotspot.count({ where: { assetId: id } }),
        prisma.memorySpace.count({
          where: { OR: [{ panoramaAssetId: id }, { thumbnailAssetId: id }] },
        }),
      ]);
      if (!asset || hotspots || spaces) continue;
      await prisma.spaceAsset.delete({ where: { id } });
      await deletePrivateFile(asset.storageKey).catch((err) =>
        console.error("Failed to delete space media:", err)
      );
    }
  }

  async function assetOfKind(spaceId: string, assetId: unknown, kind: AssetKind) {
    const asset =
      typeof assetId === "string"
        ? await prisma.spaceAsset.findFirst({
            where: { id: assetId, spaceId, kind },
          })
        : null;
    if (!asset) throw new HttpError(400, `A ${kind} file from this space is required`);
    return asset;
  }

  async function ownedProjectId(req: Request, value: unknown) {
    if (value === null || value === "") return null;
    const project = await prisma.loginUser.findFirst({
      where: { id: String(value), userId: req.userId || "" },
      select: { id: true },
    });
    if (!project) throw new HttpError(400, "Unknown memory book");
    return project.id;
  }

  // ---------------------------------------------------------------- Spaces

  router.get("/api/spaces", authMiddleware, async (req, res) => {
    const spaces = await prisma.memorySpace.findMany({
      where: { userId: req.userId || "" },
      orderBy: { updatedAt: "desc" },
      include: { _count: { select: { hotspots: true } } },
    });
    res.json({
      spaces: await Promise.all(
        spaces.map(async (s) => ({
          id: s.id,
          title: s.title,
          description: s.description,
          createdAt: s.createdAt,
          hotspotCount: s._count.hotspots,
          shared: !!s.shareToken,
          thumbnailAssetId: s.thumbnailAssetId,
          mediaToken: s.thumbnailAssetId ? await createSession(s.id, true) : null,
        }))
      ),
    });
  });

  router.post("/api/spaces", authMiddleware, async (req, res) => {
    const { title, description, projectId } = req.body ?? {};
    const space = await prisma.memorySpace.create({
      data: {
        userId: req.userId!,
        title: requiredText(title, "Title", 120),
        description: description ? text(description, "Description", 2000) : null,
        projectId: projectId ? await ownedProjectId(req, projectId) : null,
      },
    });
    res.status(201).json({ id: space.id });
  });

  router.get("/api/spaces/:spaceId", authMiddleware, async (req, res) => {
    const space = await ownedSpace(req);
    res.json({
      space: await ownerContent(space),
      mediaToken: await createSession(space.id, true),
    });
  });

  router.patch("/api/spaces/:spaceId", authMiddleware, async (req, res) => {
    const space = await ownedSpace(req);
    const body = req.body ?? {};
    const data: Prisma.MemorySpaceUncheckedUpdateInput = {};

    if (body.title !== undefined) data.title = requiredText(body.title, "Title", 120);
    if (body.description !== undefined)
      data.description = text(body.description ?? "", "Description", 2000) || null;
    if (body.projectId !== undefined)
      data.projectId = await ownedProjectId(req, body.projectId);
    if (body.initialYaw !== undefined)
      data.initialYaw = angle(body.initialYaw, "initialYaw", 360);
    if (body.initialPitch !== undefined)
      data.initialPitch = angle(body.initialPitch, "initialPitch", 90);
    if (body.panoramaAssetId !== undefined)
      data.panoramaAssetId = (
        await assetOfKind(space.id, body.panoramaAssetId, "panorama")
      ).id;
    if (body.thumbnailAssetId !== undefined)
      data.thumbnailAssetId = (
        await assetOfKind(space.id, body.thumbnailAssetId, "image")
      ).id;

    const updated = await prisma.memorySpace.update({
      where: { id: space.id },
      data,
    });
    await deleteIfUnused([
      space.panoramaAssetId !== updated.panoramaAssetId ? space.panoramaAssetId : null,
      space.thumbnailAssetId !== updated.thumbnailAssetId ? space.thumbnailAssetId : null,
    ]);
    res.json({ space: await ownerContent(updated) });
  });

  router.delete("/api/spaces/:spaceId", authMiddleware, async (req, res) => {
    const space = await ownedSpace(req);
    const assets = await prisma.spaceAsset.findMany({
      where: { spaceId: space.id },
      select: { storageKey: true },
    });
    await prisma.memorySpace.delete({ where: { id: space.id } });
    await Promise.all(
      assets.map((a) =>
        deletePrivateFile(a.storageKey).catch((err) =>
          console.error("Failed to delete space media:", err)
        )
      )
    );
    res.status(204).send();
  });

  // ---------------------------------------------------------------- Uploads

  // The body is the raw file, streamed to disk so large videos are not buffered.
  router.post("/api/spaces/:spaceId/assets", authMiddleware, async (req, res) => {
    const space = await ownedSpace(req);
    const kind = String(req.query.kind) as AssetKind;
    if (!Object.prototype.hasOwnProperty.call(MAX_BYTES, kind)) throw new HttpError(400, "Invalid file kind");
    const limit = MAX_BYTES[kind];
    const tooLarge = new HttpError(
      413,
      `File is larger than ${limit / 1024 / 1024} MB`
    );
    if (Number(req.headers["content-length"]) > limit) throw tooLarge;
    if ((await prisma.spaceAsset.count({ where: { spaceId: space.id } })) >= MAX_ASSETS) {
      throw new HttpError(400, "This space has reached its file limit");
    }

    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "space-upload-"));
    try {
      const tmp = path.join(dir, "file");
      let size = 0;
      await pipeline(
        req,
        new Transform({
          transform(chunk, _enc, done) {
            size += chunk.length;
            done(size > limit ? tooLarge : null, chunk);
          },
        }),
        fs.createWriteStream(tmp)
      );
      if (!size) throw new HttpError(400, "Missing file data");

      const head = Buffer.alloc(16);
      const handle = await fs.promises.open(tmp, "r");
      await handle.read(head, 0, 16, 0).finally(() => handle.close());
      const type = sniffContentType(head, kind);
      if (!type) throw new HttpError(415, `That file is not a supported ${kind} format`);

      const dimension = (value: unknown) => {
        const n = Number(value);
        return Number.isInteger(n) && n > 0 && n < 100_000 ? n : null;
      };
      const key = `spaces/${space.id}/${uuidv4()}.${type.ext}`;
      await putPrivateFile(key, tmp, size, type.contentType);
      const asset = await prisma.spaceAsset.create({
        data: {
          spaceId: space.id,
          kind,
          storageKey: key,
          contentType: type.contentType,
          size,
          width: dimension(req.query.width),
          height: dimension(req.query.height),
        },
      });
      res.status(201).json({ assetId: asset.id, contentType: asset.contentType });
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  });

  // ---------------------------------------------------------------- Hotspots

  router.post("/api/spaces/:spaceId/hotspots", authMiddleware, async (req, res) => {
    const space = await ownedSpace(req);
    const body = req.body ?? {};
    if (!HOTSPOT_TYPES.includes(body.type)) throw new HttpError(400, "Invalid hotspot type");
    if ((await prisma.hotspot.count({ where: { spaceId: space.id } })) >= MAX_HOTSPOTS) {
      throw new HttpError(400, `A space can hold up to ${MAX_HOTSPOTS} memories`);
    }
    const hotspot = await prisma.hotspot.create({
      data: {
        spaceId: space.id,
        type: body.type,
        yaw: angle(body.yaw, "yaw", 360),
        pitch: angle(body.pitch, "pitch", 90),
        title: requiredText(body.title, "Title", 120),
        body: text(body.body ?? "", "Message", 5000) || null,
        assetId:
          body.type === "text"
            ? null
            : (await assetOfKind(space.id, body.assetId, body.type)).id,
      },
      select: hotspotSelect,
    });
    res.status(201).json({ hotspot });
  });

  router.patch(
    "/api/spaces/:spaceId/hotspots/:hotspotId",
    authMiddleware,
    async (req, res) => {
      const space = await ownedSpace(req);
      const existing = await prisma.hotspot.findFirst({
        where: { id: param(req, "hotspotId"), spaceId: space.id },
      });
      if (!existing) throw new HttpError(404, "Memory not found");

      const body = req.body ?? {};
      const data: Prisma.HotspotUncheckedUpdateInput = {};
      if (body.yaw !== undefined) data.yaw = angle(body.yaw, "yaw", 360);
      if (body.pitch !== undefined) data.pitch = angle(body.pitch, "pitch", 90);
      if (body.title !== undefined) data.title = requiredText(body.title, "Title", 120);
      if (body.body !== undefined)
        data.body = text(body.body ?? "", "Message", 5000) || null;
      if (body.assetId !== undefined && existing.type !== "text")
        data.assetId = (
          await assetOfKind(space.id, body.assetId, existing.type as AssetKind)
        ).id;

      const hotspot = await prisma.hotspot.update({
        where: { id: existing.id },
        data,
        select: hotspotSelect,
      });
      if (hotspot.assetId !== existing.assetId) await deleteIfUnused([existing.assetId]);
      res.json({ hotspot });
    }
  );

  router.delete(
    "/api/spaces/:spaceId/hotspots/:hotspotId",
    authMiddleware,
    async (req, res) => {
      const space = await ownedSpace(req);
      const existing = await prisma.hotspot.findFirst({
        where: { id: param(req, "hotspotId"), spaceId: space.id },
      });
      if (!existing) throw new HttpError(404, "Memory not found");
      await prisma.hotspot.delete({ where: { id: existing.id } });
      await deleteIfUnused([existing.assetId]);
      res.status(204).send();
    }
  );

  // ---------------------------------------------------------------- Sharing

  // Creates the link, or changes its password. `password: null` removes it.
  router.put("/api/spaces/:spaceId/share", authMiddleware, async (req, res) => {
    const space = await ownedSpace(req);
    const { password } = req.body ?? {};
    let sharePasswordHash: string | null | undefined;
    if (password === null) sharePasswordHash = null;
    else if (password !== undefined) {
      if (typeof password !== "string" || password.length < 6 || password.length > 128) {
        throw new HttpError(400, "Password must be 6 to 128 characters");
      }
      sharePasswordHash = await hashPassword(password);
    }

    const updated = await prisma.memorySpace.update({
      where: { id: space.id },
      data: {
        shareToken: space.shareToken ?? randomToken(24),
        sharePasswordHash,
      },
    });
    if (sharePasswordHash !== undefined) {
      // A new password signs every visitor out.
      await prisma.spaceSession.deleteMany({
        where: { spaceId: space.id, isOwner: false },
      });
    }
    res.json({
      share: {
        token: updated.shareToken,
        hasPassword: !!updated.sharePasswordHash,
      },
    });
  });

  router.delete("/api/spaces/:spaceId/share", authMiddleware, async (req, res) => {
    const space = await ownedSpace(req);
    await prisma.$transaction([
      prisma.memorySpace.update({
        where: { id: space.id },
        data: { shareToken: null, sharePasswordHash: null },
      }),
      prisma.spaceSession.deleteMany({
        where: { spaceId: space.id, isOwner: false },
      }),
    ]);
    res.status(204).send();
  });

  // ---------------------------------------------------------------- Visitors

  async function sharedSpace(req: Request) {
    const space = await prisma.memorySpace.findUnique({
      where: { shareToken: param(req, "token") },
    });
    if (!space) throw new HttpError(404, "This link is no longer available");
    return space;
  }

  router.get("/api/shared/:token", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const space = await sharedSpace(req);
    const session = await findSession(bearer(req));
    if (session && session.spaceId === space.id) {
      res.json({ space: await spaceContent(space) });
      return;
    }
    // Nothing about the space is revealed before access is granted.
    res.json({ passwordRequired: !!space.sharePasswordHash });
  });

  router.post("/api/shared/:token/access", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const space = await sharedSpace(req);
    if (space.sharePasswordHash) {
      // Last X-Forwarded-For entry is the one added by the hosting proxy.
      const forwarded = String(req.headers["x-forwarded-for"] ?? "");
      const ip = forwarded.split(",").pop()?.trim() || req.ip;
      if (!perClient.allow(`${space.id}:${ip}`) || !perLink.allow(space.id)) {
        throw new HttpError(429, "Too many attempts. Please try again in a few minutes.");
      }
      const password = req.body?.password;
      if (
        typeof password !== "string" ||
        password.length > 128 ||
        !(await verifyPassword(password, space.sharePasswordHash))
      ) {
        throw new HttpError(401, "That password is not right");
      }
    }
    res.json({
      session: await createSession(space.id, false),
      space: await spaceContent(space),
    });
  });

  // ---------------------------------------------------------------- Media

  // <img>, <video> and WebGL cannot send headers, hence the query parameter.
  router.get("/api/media/:assetId", async (req, res) => {
    const session = await findSession(String(req.query.s ?? ""));
    if (!session) throw new HttpError(401, "Access expired");
    const asset = await prisma.spaceAsset.findFirst({
      where: { id: param(req, "assetId"), spaceId: session.spaceId },
      include: { _count: { select: { hotspots: true } } },
    });
    if (!asset) throw new HttpError(404, "Not found");
    if (!session.isOwner && !asset._count.hotspots) {
      const space = await prisma.memorySpace.findUnique({
        where: { id: session.spaceId },
        select: { panoramaAssetId: true },
      });
      if (space?.panoramaAssetId !== asset.id) throw new HttpError(404, "Not found");
    }

    let range: { start: number; end: number } | undefined;
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    if (match && (match[1] || match[2])) {
      const start = match[1] ? Number(match[1]) : Math.max(asset.size - Number(match[2]), 0);
      const end = match[1] && match[2] ? Math.min(Number(match[2]), asset.size - 1) : asset.size - 1;
      if (start > end) {
        res.status(416).set("Content-Range", `bytes */${asset.size}`).end();
        return;
      }
      range = { start, end };
    }

    const stream = await readPrivateFile(asset.storageKey, range);
    res.status(range ? 206 : 200).set({
      "Content-Type": asset.contentType,
      "Content-Length": String(range ? range.end - range.start + 1 : asset.size),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    if (range) res.set("Content-Range", `bytes ${range.start}-${range.end}/${asset.size}`);
    // A viewer closing a video mid-stream is normal.
    await pipeline(stream, res).catch(() => undefined);
  });

  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    // Leave errors from the rest of the API (e.g. body parsing) untouched.
    const ours = /^\/api\/(spaces|shared|media)(\/|$)/i.test(_req.path);
    if (!ours || res.headersSent) return next(err);
    const status = (err as { status?: number })?.status;
    if (status && status < 500 && !(err instanceof HttpError)) {
      res.status(status).json({ error: "Invalid request" });
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error("Memory spaces error:", err);
    res.status(500).json({ error: "Something went wrong" });
  });

  return router;
}
