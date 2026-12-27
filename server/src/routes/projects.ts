/** Memory books: create, list, read, status, delete. */
import { Router, Request, Response, NextFunction } from "express";
import type { PrismaClient } from "@prisma/client";
import { authMiddleware } from "../middleware/middleware";
import { requireOwner } from "../middleware/ownership";

export function createProjectsRouter(prisma: PrismaClient): Router {
  const router = Router();
  const ownerOnly = requireOwner(prisma);

  router.post(
    "/api/users",
    authMiddleware,
    async (req: Request, res: Response): Promise<any> => {
      const { projectName, bookName, dueDate, eventType, eventDescription } =
        req.body;
      try {
        const userDetails = await prisma.loginUser.create({
          data: {
            projectName,
            bookName,
            dueDate: dueDate ? new Date(dueDate) : null,
            eventType,
            eventDescription,
            userId: req.userId || "",
          },
        });

        return res.status(201).json({
          message: "Data saved successfully",
          userId: req.userId,
          projectId: userDetails.id,
        });
      } catch (error) {
        console.error("Failed to create project:", error);
        res.status(500).json({ error: "Server error" });
      }
    }
  );

  router.get(
    "/api/user-projects",
    authMiddleware,
    async (req: Request, res: Response): Promise<any> => {
      try {
        const userId = req.userId;
        if (!userId) {
          return res.status(400).json({ error: "User ID is required" });
        }
        const projects = await prisma.loginUser.findMany({
          where: { userId },
          select: {
            id: true,
            projectName: true,
            bookName: true,
            createdAt: true,
            eventType: true,
            eventDescription: true,
            imageKey: true,
            uploadUrl: true,
          },
        });
        return res.status(200).json({ projects });
      } catch (error) {
        console.error("Error fetching user projects:", error);
        res.status(500).json({ error: "Internal server error" });
      }
    }
  );

  router.get(
    "/api/user-projects/:projectId",
    async (req: Request, res: Response, next: NextFunction): Promise<any> => {
      // Signed-in owners are served by the fuller handler below (with the
      // deadline). This one is what contributors see through an invite link.
      if (req.headers.authorization) return next();

      const { projectId } = req.params;

      if (!projectId || typeof projectId !== "string") {
        return res.status(400).json({ message: "Invalid projectId" });
      }

      try {
        const project = await prisma.loginUser.findUnique({
          where: { id: projectId },
          select: {
            id: true,
            projectName: true,
            bookName: true,
            createdAt: true,
            eventType: true,
            eventDescription: true,
            imageKey: true,
            uploadUrl: true,
          },
        });

        if (!project) {
          return res.status(404).json({ message: "Project not found" });
        }

        return res.status(200).json({ project });
      } catch (error) {
        console.error("Error fetching user projects:", error);
        res.status(500).json({ error: "Internal server error" });
      }
    }
  );

  router.get(
    "/api/user-projects/:projectId",
    authMiddleware,
    async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;
      const userId = req.userId;
      //console.log('Fetching project for user:', userId, 'Project ID:', projectId);
      if (!projectId || typeof projectId !== "string") {
        return res.status(400).json({ message: "Invalid projectId" });
      }

      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      try {
        const project = await prisma.loginUser.findFirst({
          where: {
            id: projectId,
            userId, // Ensure project belongs to authenticated user
          },
          select: {
            projectName: true,
            imageKey: true,
            eventDescription: true,
            deadlines: {
              where: {
                deadline_enabled: true, // Fetch only enabled deadlines
              },
              orderBy: {
                updatedAt: "desc", // Get the most recent deadline
              },
              take: 1, // Limit to one deadline
              select: {
                actual_deadline: true,
                calculate_date: true,
                deadline_enabled: true,
              },
            },
          },
        });

        if (!project) {
          return res
            .status(404)
            .json({ message: "Project not found or unauthorized" });
        }

        // Determine deadlineDate (prefer actual_deadline, fallback to calculate_date)
        const deadline =
          project.deadlines.length > 0
            ? project.deadlines[0].actual_deadline ??
              project.deadlines[0].calculate_date
            : null;

        return res.status(200).json({
          project: {
            projectName: project.projectName,
            imageKey: project.imageKey,
            eventDescription: project.eventDescription || "",
            deadlineDate: deadline ? deadline.toISOString() : null,
          },
        });
      } catch (error) {
        console.error("Error fetching project:", error);
        res.status(500).json({ error: "Internal server error" });
      }
    }
  );

  // DELETE /api/user-projects/:projectId
  router.delete(
    "/api/user-projects/:projectId",
    authMiddleware,
    async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;
      const userId = req.userId;

      // Validate projectId
      if (!projectId || typeof projectId !== "string") {
        return res.status(400).json({ message: "Invalid projectId" });
      }

      // Validate userId
      if (!userId) {
        return res.status(401).json({ message: "Unauthorized" });
      }

      const transaction = await prisma.$transaction(async (prisma) => {
        // Verify project exists and belongs to the user
        const project = await prisma.loginUser.findFirst({
          where: {
            id: projectId,
            userId,
          },
          select: {
            id: true, // Only need ID to confirm existence
          },
        });

        if (!project) {
          throw new Error("Project not found or unauthorized");
        }

        // Delete related PrintJob records
        await prisma.printJob.deleteMany({
          where: {
            projectId,
          },
        });

        // Delete related Order records
        await prisma.order.deleteMany({
          where: {
            projectId,
          },
        });

        // Delete related Contribution records (cascades to Page and Component due to onDelete: Cascade)
        await prisma.contribution.deleteMany({
          where: {
            projectId,
          },
        });

        // Delete related ContributionDeadlines records
        await prisma.contributionDeadlines.deleteMany({
          where: {
            projectId,
          },
        });

        // Delete related Layout records
        await prisma.layout.deleteMany({
          where: {
            projectId,
          },
        });

        // Delete the project
        await prisma.loginUser.delete({
          where: {
            id: projectId,
          },
        });
      });

      try {
        await transaction;
        // Return 204 No Content for successful deletion
        return res.status(204).send();
      } catch (error: any) {
        console.error("Error deleting project:", error);
        if (error.message === "Project not found or unauthorized") {
          return res
            .status(404)
            .json({ message: "Project not found or unauthorized" });
        }
        return res.status(500).json({ error: "Internal server error" });
      }
    }
  );

  router.get(
    "/api/project-status/:projectId",
    ownerOnly, async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;

      if (!projectId || typeof projectId !== "string") {
        return res.status(400).json({ message: "Invalid projectId" });
      }

      try {
        const order = await prisma.order.findFirst({
          where: { projectId },
        });

        const status = order ? "printing" : "gathering";

        return res.status(200).json({ status });
      } catch (error) {
        console.error("Error fetching project status:", error);
        return res.status(500).json({ message: "Internal Server Error" });
      }
    }
  );

  return router;
}
