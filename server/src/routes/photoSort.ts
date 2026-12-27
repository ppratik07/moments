/**
 * AI photo sorting for contributors, who are not signed in.
 *
 *  GET  /api/photo-sort                      is scene sorting switched on?
 *  POST /api/projects/:projectId/photo-sort  sort small photo copies into scenes
 *
 * Sorting by date and finding duplicates happen in the browser. The copies sent
 * here are passed on to Azure and never stored.
 */
import express, { Router, Request, Response, NextFunction } from "express";
import type { PrismaClient } from "@prisma/client";
import { isAiConfigured } from "../services/azureOpenAI";
import { sortIntoScenes } from "../services/photoScenes";
import { createLimiter } from "../services/spaceSecurity";
import { HttpError, param } from "../utils/http";
import { clientIp, sniffPhoto } from "../utils/uploads";

export const MAX_PHOTOS = 40;
const MAX_PHOTO_BYTES = 100 * 1024;

export function createPhotoSortRouter(prisma: Pick<PrismaClient, "loginUser">): Router {
  const router = Router();
  const perPerson = createLimiter(20, 15 * 60 * 1000);
  const perProject = createLimiter(100, 24 * 60 * 60 * 1000);

  router.get("/api/photo-sort", (_req, res) => {
    res.json({ available: isAiConfigured() });
  });

  router.post(
    "/api/projects/:projectId/photo-sort",
    // Checked before the body is read.
    async (req, _res, next) => {
      if (!isAiConfigured()) throw new HttpError(503, "Scene sorting is not available yet");
      if (!perPerson.allow(clientIp(req))) {
        throw new HttpError(429, "Too many requests. Please try again in a few minutes.");
      }
      const project = await prisma.loginUser.findUnique({
        where: { id: param(req, "projectId") },
        select: { id: true },
      });
      if (!project) throw new HttpError(404, "Project not found");
      next();
    },
    express.raw({ type: "multipart/form-data", limit: "5mb" }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body)) throw new HttpError(400, "Missing photos");
      const form = await new globalThis.Response(new Uint8Array(req.body), {
        headers: { "Content-Type": req.headers["content-type"] ?? "" },
      })
        .formData()
        .catch(() => {
          throw new HttpError(400, "Invalid request");
        });

      const files = form.getAll("photos");
      if (files.length < 2) throw new HttpError(400, "Choose at least two photos to sort");
      if (files.length > MAX_PHOTOS) {
        throw new HttpError(400, `Up to ${MAX_PHOTOS} photos can be sorted at once`);
      }
      const photos: Buffer[] = [];
      for (const file of files) {
        if (typeof file === "string") throw new HttpError(400, "Invalid request");
        if (file.size > MAX_PHOTO_BYTES) throw new HttpError(413, "Those photos are too large to sort");
        const body = Buffer.from(await file.arrayBuffer());
        if (sniffPhoto(body)?.ext !== "jpg") {
          throw new HttpError(415, "That file is not a supported image");
        }
        photos.push(body);
      }

      if (!perProject.allow(param(req, "projectId"))) {
        throw new HttpError(429, "This book has used its scene sorting for today. Please try again tomorrow.");
      }
      res.json({ scenes: await sortIntoScenes(photos) });
    }
  );

  router.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    // Leave errors from the rest of the API untouched.
    const ours = /^\/api\/(photo-sort|projects\/[^/]+\/photo-sort)\/?$/i.test(req.path);
    if (!ours || res.headersSent) return next(err);
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const status = (err as { status?: number })?.status;
    if (status && status < 500) {
      res.status(status).json({ error: status === 413 ? "Those photos are too large to sort" : "Invalid request" });
      return;
    }
    console.error("Photo sorting error:", err);
    res.status(500).json({ error: "Something went wrong" });
  });

  return router;
}
