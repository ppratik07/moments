/** Feedback from book owners. */
import { Router, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { authMiddleware } from "../middleware/middleware";
import { ownsProject } from "../middleware/ownership";

export function createFeedbackRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.post(
    "/api/feedback",
    authMiddleware,
    async (req: Request, res: Response): Promise<any> => {
      const { projectId, content }: { projectId: string; content: string } =
        req.body;

      if (
        !projectId ||
        !content ||
        typeof projectId !== "string" ||
        typeof content !== "string"
      ) {
        return res.status(400).json({ message: "Invalid projectId or content" });
      }
      const userId = req.userId;
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      if (!(await ownsProject(prisma, projectId, userId))) {
        return res.status(404).json({ message: "Project not found or unauthorized" });
      }
      try {
        const feedback = await prisma.feedback.create({
          data: {
            userId,
            projectId,
            content,
          },
        });
        return res
          .status(201)
          .json({ message: "Feedback submitted successfully", feedback });
      } catch (error) {
        console.error("Error saving feedback:", error);
        return res.status(500).json({ message: "Internal Server Error" });
      }
    }
  );

  return router;
}
