/** Photo uploads by owners and by anonymous contributors. */
import express, { Router, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
import { createLimiter } from "../services/spaceSecurity";
import { deleteObject, publicImageUrlForKey, putObject, signedUploadUrl } from "../storage";
import { clientIp, isKeyInUse, isUploadKey, sniffPhoto } from "../utils/uploads";
import { authMiddleware } from "../middleware/middleware";

export function createUploadsRouter(prisma: PrismaClient): Router {
  const router = Router();
  const uploadLimit = createLimiter(60, 15 * 60 * 1000);

  router.get("/api/get-presign-url", authMiddleware, async (req: Request, res: Response): Promise<void> => {
    const fileType = req.query.fileType as string;

    if (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(fileType ?? "")) {
      res.status(400).json({ error: "fileType must be an image type" });
      return;
    }

    const fileExtension = fileType.split("/")[1];
    const key = `${uuidv4()}.${fileExtension}`;

    try {
      const uploadUrl = await signedUploadUrl(key, fileType);
      res.json({ uploadUrl, key });
    } catch (error) {
      console.error("Error generating presigned URL:", error);
      res.status(500).json({ error: "Could not generate upload URL" });
    }
  });

  router.post(
    "/api/upload-contribution-image",
    express.raw({
      type: (req) => req.headers["content-type"]?.startsWith("image/") ?? false,
      limit: "5mb",
    }),
    async (req: Request, res: Response): Promise<void> => {
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        res.status(400).json({ error: "Missing image data" });
        return;
      }

      if (!uploadLimit.allow(clientIp(req))) {
        res.status(429).json({ error: "Too many uploads. Please try again shortly." });
        return;
      }
      const photo = sniffPhoto(body);
      if (!photo) {
        res.status(415).json({ error: "That file is not a supported image" });
        return;
      }
      const key = `${uuidv4()}.${photo.ext}`;

      try {
        await putObject(key, body, photo.contentType);
        res.json({ key, url: publicImageUrlForKey(key) });
      } catch (error) {
        console.error("Error uploading contribution image:", error);
        res.status(500).json({ error: "Failed to upload image" });
      }
    }
  );

  // Contributors are anonymous, so this only removes uploads not yet saved anywhere.
  router.delete("/api/delete-image", async (req, res): Promise<any> => {
    const { key } = req.query;
    if (!isUploadKey(key)) {
      return res.status(400).json({ error: "Missing or invalid key parameter" });
    }
    try {
      if (await isKeyInUse(prisma, key)) {
        return res.status(403).json({ error: "This image is in use and cannot be deleted" });
      }
      await deleteObject(key);
      res.status(200).json({ message: "Image deleted successfully" });
    } catch (error) {
      console.error("Error deleting image from R2:", error);
      res.status(500).json({ error: "Failed to delete image" });
    }
  });

  return router;
}
