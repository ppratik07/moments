/** Contribution deadlines of memory books. */
import { Router, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { v4 as uuidv4 } from "uuid";
import { authMiddleware } from "../middleware/middleware";
import { requireOwner } from "../middleware/ownership";

export function createProjectDeadlinesRouter(prisma: PrismaClient): Router {
  const router = Router();
  const ownerOnly = requireOwner(prisma);

  router.get(
    "/api/deadline/:projectId",
    ownerOnly, async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;

      if (!projectId || typeof projectId !== "string") {
        return res.status(400).json({ message: "Invalid projectId" });
      }

      try {
        const deadline = await prisma.contributionDeadlines.findFirst({
          where: {
            projectId,
            deadline_enabled: true,
          },
          select: {
            actual_deadline: true,
            calculate_date: true,
            deadline_enabled: true,
          },
        });

        if (!deadline) {
          return res
            .status(404)
            .json({ message: "No active deadline found for this project" });
        }

        const deadlineDate = deadline.actual_deadline ?? deadline.calculate_date;

        return res.status(200).json({
          deadline: deadlineDate ? deadlineDate.toISOString() : null,
          deadline_enabled: deadline.deadline_enabled,
        });
      } catch (error) {
        console.error("Error fetching deadline:", error);
        return res.status(500).json({ message: "Internal Server Error" });
      }
    }
  );

  router.patch(
    "/api/user-projects/:projectId",
    authMiddleware,
    async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;
      const { deadlineDate } = req.body;
      const userId = req.userId;

      if (!projectId || typeof projectId !== "string") {
        return res.status(400).json({ message: "Invalid projectId" });
      }

      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      if (!deadlineDate || typeof deadlineDate !== "string") {
        return res
          .status(400)
          .json({ message: "Invalid or missing deadlineDate" });
      }

      const parsedDate = new Date(deadlineDate);
      if (isNaN(parsedDate.getTime())) {
        return res.status(400).json({ message: "Invalid deadlineDate format" });
      }

      // Ensure deadline is in the future
      const now = new Date();
      now.setHours(0, 0, 0, 0); // Normalize to midnight
      if (parsedDate < now) {
        return res
          .status(400)
          .json({ message: "deadlineDate must be in the future" });
      }

      try {
        // Verify project exists and belongs to the user
        const project = await prisma.loginUser.findFirst({
          where: {
            id: projectId,
            userId,
          },
          select: {
            projectName: true,
            imageKey: true,
          },
        });

        if (!project) {
          return res
            .status(404)
            .json({ message: "Project not found or unauthorized" });
        }

        // Check if a deadline record exists
        const existingDeadline = await prisma.contributionDeadlines.findFirst({
          where: {
            projectId,
            deadline_enabled: true,
          },
        });

        if (!existingDeadline) {
          // Create a new deadline record
          await prisma.contributionDeadlines.create({
            data: {
              id: uuidv4(),
              projectId,
              actual_deadline: parsedDate,
              deadline_enabled: true,
            },
          });
        } else {
          // Update existing deadline
          await prisma.contributionDeadlines.update({
            where: { id: existingDeadline.id },
            data: {
              actual_deadline: parsedDate,
              updatedAt: new Date(), // Explicitly update timestamp
            },
          });
        }

        // Fetch updated project to return consistent response
        const updatedProject = await prisma.loginUser.findFirst({
          where: { id: projectId },
          select: {
            projectName: true,
            imageKey: true,
            deadlines: {
              where: { deadline_enabled: true },
              orderBy: { updatedAt: "desc" },
              take: 1,
              select: {
                actual_deadline: true,
                calculate_date: true,
              },
            },
          },
        });

        const deadline =
          (updatedProject?.deadlines?.length ?? 0) > 0
            ? updatedProject?.deadlines?.[0]?.actual_deadline ??
              updatedProject?.deadlines?.[0]?.calculate_date
            : null;

        return res.status(200).json({
          project: {
            projectName: updatedProject?.projectName,
            imageKey: updatedProject?.imageKey,
            deadlineDate: deadline ? deadline.toISOString() : null,
          },
        });
      } catch (error) {
        console.error("Error updating project deadline:", error);
        res.status(500).json({ error: "Internal server error" });
      }
    }
  );

  return router;
}
