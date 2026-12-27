/** Book layouts, including the front cover. */
import { Router, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
import { authMiddleware } from "../middleware/middleware";
import { requireOwner } from "../middleware/ownership";

export function createLayoutsRouter(prisma: PrismaClient): Router {
  const router = Router();
  const ownerOnly = requireOwner(prisma);

  router.post(
    "/api/layouts",
    authMiddleware,
    async (req: Request, res: Response): Promise<any> => {
      const { projectId, layouts } = req.body;
      const userId = req.userId;

      if (!projectId || !userId || !Array.isArray(layouts)) {
        return res
          .status(400)
          .json({ error: "Missing projectId, userId, or invalid layouts" });
      }

      try {
        const project = await prisma.loginUser.findFirst({
          where: { id: projectId, userId },
        });

        if (!project) {
          return res
            .status(404)
            .json({ error: "Project not found or unauthorized" });
        }

        await prisma.$transaction(async (tx) => {
          await tx.layout.deleteMany({
            where: { projectId },
          });

          if (layouts.length === 0) {
            return;
          }

          await tx.layout.createMany({
            data: layouts.map((layout) => ({
              id: uuidv4(),
              projectId,
              userId,
              pageType: layout.pageType,
              isPreview: layout.isPreview,
              section: layout.section ?? null,
              config: layout.config,
            })),
          });
        });

        res.status(201).json({
          message: "Layouts saved successfully",
          count: layouts.length,
        });
      } catch (error) {
        console.error("Error saving layouts:", error);
        res.status(500).json({ error: "Failed to save layouts" });
      }
    }
  );

  router.get(
    "/api/layouts/:projectId",
    ownerOnly, async (req: Request, res: Response): Promise<void> => {
      const { projectId } = req.params;

      if (!projectId || typeof projectId !== "string") {
        res.status(400).json({ error: "Missing or invalid projectId" });
        return;
      }

      try {
        // Verify project exists and belongs to user
        const project = await prisma.loginUser.findFirst({
          where: { id: projectId },
        });

        if (!project) {
          res.status(404).json({ error: "Project not found or unauthorized" });
          return;
        }

        // Fetch the first front cover layout
        const frontCover = await prisma.layout.findFirst({
          where: {
            projectId,
            pageType: "front_cover",
            isPreview: true,
          },
        });

        if (!frontCover) {
          res.status(200).json(null); // Return null instead of empty array
        } else {
          res.status(200).json(frontCover);
        }
      } catch (error) {
        console.error("Error fetching front cover:", error);
        res.status(500).json({ error: "Failed to fetch front cover" });
      }
    }
  );

  return router;
}
