/** Cover images of memory books. */
import express, { Router, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
import { publicImageUrlForKey, putObject } from "../storage";
import { sniffPhoto } from "../utils/uploads";
import { authMiddleware } from "../middleware/middleware";
import { requireOwner } from "../middleware/ownership";

export function createProjectCoversRouter(prisma: PrismaClient): Router {
  const router = Router();
  const ownerOnly = requireOwner(prisma);

  router.post(
    "/api/users/:projectId/upload-cover",
    authMiddleware,
    express.raw({
      type: (req) => req.headers["content-type"]?.startsWith("image/") ?? false,
      limit: "12mb",
    }),
    async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;
      const body = req.body;

      if (!projectId || typeof projectId !== "string") {
        return res.status(400).json({ error: "Invalid projectId" });
      }
      if (!Buffer.isBuffer(body) || body.length === 0) {
        return res.status(400).json({ error: "Missing image data" });
      }

      const photo = sniffPhoto(body);
      if (!photo) {
        return res.status(415).json({ error: "That file is not a supported image" });
      }
      const key = `${uuidv4()}.${photo.ext}`;
      const uploadUrl = publicImageUrlForKey(key);

      try {
        const project = await prisma.loginUser.findUnique({
          where: { id: projectId },
          select: { id: true, userId: true },
        });

        if (!project) {
          return res.status(404).json({ error: "Project not found" });
        }
        if (project.userId !== req.userId) {
          return res.status(403).json({ error: "Not allowed to update this project" });
        }

        await putObject(key, body, photo.contentType);

        const updatedProject = await prisma.loginUser.update({
          where: { id: projectId },
          data: { imageKey: key, uploadUrl },
        });

        return res.status(200).json({
          message: "Image uploaded successfully",
          key,
          uploadUrl,
          project: updatedProject,
        });
      } catch (error) {
        console.error("Failed to upload cover image:", error);
        return res.status(500).json({ error: "Upload failed" });
      }
    }
  );

  router.patch(
    "/api/users/:projectId/upload-image",
    ownerOnly, async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;
      const { imageKey, uploadUrl } = req.body;
      if (!imageKey || !uploadUrl) {
        return res.status(400).json({ error: "Missing imageKey or uploadUrl" });
      }

      try {
        const updatedProject = await prisma.loginUser.update({
          where: { id: projectId },
          data: {
            imageKey,
            uploadUrl,
          },
        });
        res.json({
          message: "Image updated successfully",
          project: updatedProject,
        });
      } catch (error) {
        console.error("Failed to update image info:", error);
        res.status(500).json({ error: "Server error" });
      }
    }
  );

  return router;
}
