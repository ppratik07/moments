/**
 * Photo booth: guests scan a QR code, take a photo and add it to the book.
 *
 *  /api/projects/:projectId/booth  owner endpoints (open, close, moderate)
 *  /api/booth/:token               guest endpoints, for anyone with the link
 *
 * Each photo is saved as a normal one-page contribution, so the preview, the
 * PDF and the owner's contribution list need no special handling.
 */
import express, { Router, Request, Response, NextFunction } from "express";
import type { PrismaClient } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
import { authMiddleware } from "../middleware/middleware";
import { requireProjectOwner } from "../middleware/ownership";
import { createLimiter, randomToken } from "../services/spaceSecurity";
import { deleteObject, publicImageUrlForKey, putObject } from "../storage";
import { HttpError, param, requiredText, text } from "../utils/http";
import { clientIp, isKeyInUse, sniffPhoto } from "../utils/uploads";

const MAX_PHOTOS = 1000;
const GALLERY_SIZE = 100;
const MAX_NAME = 60;
// Longer captions are cut off under the photo in the PDF.
const MAX_CAPTION = 140;
const PHOTO_SIZE = { width: 250, height: 250 };
const CAPTION_SIZE = { width: 400, height: 80 };

export function createBoothRouter(prisma: PrismaClient): Router {
  const router = Router();
  const ownerOnly = [authMiddleware, requireProjectOwner(prisma)];
  // Generous, because every guest at a venue may share one Wi-Fi address.
  const uploads = createLimiter(300, 15 * 60 * 1000);

  async function photosOf(projectId: string, take: number) {
    const contributions = await prisma.contribution.findMany({
      where: { projectId, fromBooth: true },
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        signature: true,
        createdAt: true,
        pages: { select: { images: true, message: true } },
      },
    });
    return contributions.map((c) => ({
      id: c.id,
      name: c.signature,
      caption: c.pages[0]?.message ?? "",
      imageUrl: c.pages[0]?.images[0] ?? "",
      createdAt: c.createdAt,
    }));
  }

  // Contribution ids stay private: they allow changing a contribution's details.
  const forGuests = ({ id: _id, ...photo }: Awaited<ReturnType<typeof photosOf>>[number]) => photo;

  async function openBooth(req: Request) {
    const project = await prisma.loginUser.findUnique({
      where: { boothToken: param(req, "token") },
      select: { id: true, projectName: true },
    });
    if (!project) throw new HttpError(404, "This photo booth is closed");
    return project;
  }

  // ---------------------------------------------------------------- Owner

  router.get("/api/projects/:projectId/booth", ownerOnly, async (req: Request, res: Response) => {
    const projectId = param(req, "projectId");
    const [project, photos] = await Promise.all([
      prisma.loginUser.findUnique({
        where: { id: projectId },
        select: { projectName: true, boothToken: true },
      }),
      photosOf(projectId, MAX_PHOTOS),
    ]);
    res.json({ eventName: project?.projectName ?? "", token: project?.boothToken ?? null, photos });
  });

  router.put("/api/projects/:projectId/booth", ownerOnly, async (req: Request, res: Response) => {
    const id = param(req, "projectId");
    // Only sets a token if there is none, so a printed QR code keeps working.
    await prisma.loginUser.updateMany({
      where: { id, boothToken: null },
      data: { boothToken: randomToken(16) },
    });
    const project = await prisma.loginUser.findUnique({
      where: { id },
      select: { boothToken: true },
    });
    res.json({ token: project?.boothToken ?? null });
  });

  router.delete("/api/projects/:projectId/booth", ownerOnly, async (req: Request, res: Response) => {
    await prisma.loginUser.update({
      where: { id: param(req, "projectId") },
      data: { boothToken: null },
    });
    res.status(204).send();
  });

  router.delete(
    "/api/projects/:projectId/booth/photos/:photoId",
    ownerOnly,
    async (req: Request, res: Response) => {
      const photo = await prisma.contribution.findFirst({
        where: { id: param(req, "photoId"), projectId: param(req, "projectId"), fromBooth: true },
        select: { id: true, pages: { select: { images: true } } },
      });
      if (!photo) throw new HttpError(404, "Photo not found");
      await prisma.contribution.deleteMany({ where: { id: photo.id } });

      const key = photo.pages[0]?.images[0]?.split("/").pop();
      if (key && !(await isKeyInUse(prisma, key))) {
        await deleteObject(key).catch((err) => console.error("Failed to delete booth photo:", err));
      }
      res.status(204).send();
    }
  );

  // ---------------------------------------------------------------- Guests

  router.get("/api/booth/:token", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const project = await openBooth(req);
    const photos = await photosOf(project.id, GALLERY_SIZE);
    res.json({ eventName: project.projectName, photos: photos.map(forGuests) });
  });

  router.post(
    "/api/booth/:token/photos",
    // Checked before the body is read.
    async (req, _res, next) => {
      await openBooth(req);
      if (!uploads.allow(clientIp(req))) {
        throw new HttpError(429, "The booth is very busy. Please try again in a few minutes.");
      }
      next();
    },
    express.raw({ type: "multipart/form-data", limit: "5mb" }),
    async (req, res) => {
      const project = await openBooth(req);
      if (!Buffer.isBuffer(req.body)) throw new HttpError(400, "Missing photo");
      const form = await new globalThis.Response(new Uint8Array(req.body), {
        headers: { "Content-Type": req.headers["content-type"] ?? "" },
      })
        .formData()
        .catch(() => {
          throw new HttpError(400, "Invalid request");
        });

      const name = requiredText(form.get("name"), "Your name", MAX_NAME);
      const caption = text(form.get("caption") ?? "", "Caption", MAX_CAPTION);
      const file = form.get("photo");
      if (!file || typeof file === "string") throw new HttpError(400, "Missing photo");
      const body = Buffer.from(await file.arrayBuffer());
      const type = sniffPhoto(body);
      if (!type) throw new HttpError(415, "That file is not a supported image");
      const taken = await prisma.contribution.count({
        where: { projectId: project.id, fromBooth: true },
      });
      if (taken >= MAX_PHOTOS) throw new HttpError(409, "This photo booth is full");

      const key = `${uuidv4()}.${type.ext}`;
      const imageUrl = publicImageUrlForKey(key);
      await putObject(key, body, type.contentType);
      try {
        const saved = await prisma.contribution.create({
          data: {
            projectId: project.id,
            signature: name,
            fromBooth: true,
            pages: {
              create: {
                guid: uuidv4(),
                layoutId: 4, // "Message with 1 Photo"
                images: [imageUrl],
                message: caption,
                components: {
                  create: [
                    { type: "photo", size: PHOTO_SIZE, imageUrl },
                    ...(caption
                      ? [{ type: "paragraph", size: CAPTION_SIZE, value: caption }]
                      : []),
                  ],
                },
              },
            },
          },
          select: { createdAt: true },
        });
        res.status(201).json({ photo: { name, caption, imageUrl, createdAt: saved.createdAt } });
      } catch (err) {
        await deleteObject(key).catch(() => undefined);
        throw err;
      }
    }
  );

  router.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    // Leave errors from the rest of the API untouched.
    const ours = /^\/api\/(booth\/|projects\/[^/]+\/booth(\/|$))/i.test(req.path);
    if (!ours || res.headersSent) return next(err);
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status = (err as { status?: number })?.status;
    if (status && status < 500) {
      res.status(status).json({ error: status === 413 ? "That photo is too large" : "Invalid request" });
      return;
    }
    console.error("Photo booth error:", err);
    res.status(500).json({ error: "Something went wrong" });
  });

  return router;
}
