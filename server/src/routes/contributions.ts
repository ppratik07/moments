/** Contributions: saved by anonymous guests, read by the owner. */
import { Router, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { stripQueryParams } from "../utils/stripQueryParams";
import { requireOwner } from "../middleware/ownership";

export function createContributionsRouter(prisma: PrismaClient): Router {
  const router = Router();
  const ownerOnly = requireOwner(prisma);

  router.post(
    "/api/user-information",
    async (req: Request, res: Response): Promise<any> => {
      const { firstName, lastName, email } = req.body;
      if (!firstName || !lastName || !email) {
        res.status(400).json({ message: "All fields are required" });
      }
      const user = await prisma.userInformation.create({
        data: {
          first_name: firstName,
          last_name: lastName,
          email,
        },
      });
      return res.status(200).send({
        message: "User information filled successfully",
      });
    }
  );

  router.post("/api/save-contribution", async (req, res): Promise<any> => {
    try {
      const { projectId, signature, pages, fillYourDetailsId } = req.body;

      if (!projectId || !signature || !pages) {
        return res.status(400).json({ error: "Missing required fields" });
      }

      if (fillYourDetailsId) {
        const fillYourDetails = await prisma.fillYourDetails.findUnique({
          where: { id: fillYourDetailsId },
        });
        if (!fillYourDetails || fillYourDetails.projectId !== projectId) {
          return res
            .status(400)
            .json({ error: "FillYourDetails record not found" });
        }
      }

      for (const page of pages) {
        if (page.layoutId < 0) {
          return res.status(400).json({ error: "Invalid layoutId" });
        }
        if (
          !Array.isArray(page.images) ||
          page.images.some(
            (img: unknown) => img !== null && typeof img !== "string"
          )
        ) {
          return res.status(400).json({ error: "Invalid images array" });
        }
      }

      const project = await prisma.loginUser.findUnique({
        where: { id: projectId },
        select: { id: true },
      });
      if (!project) {
        return res.status(404).json({
          error:
            "Project not found. This invite link may be outdated—ask the book owner for a new link or create a project first.",
        });
      }

      const contribution = await prisma.contribution.create({
        data: {
          projectId,
          signature,
          fillYourDetailsId, // Optional, may be null
          pages: {
            create: pages.map(
              (page: {
                guid: string;
                layoutId: string;
                images: string[];
                message: string;
                components: {
                  type: string;
                  position?: any;
                  size: any;
                  styles?: any;
                  editor?: any;
                  value: string;
                  image_url: string;
                  original?: any;
                }[];
              }) => ({
                guid: page.guid,
                layoutId: page.layoutId,
                images: page.images.map(stripQueryParams),
                message: page.message,
                components: {
                  create: page.components.map((component) => {
                    const cleanedImageUrl = component.image_url
                      ? stripQueryParams(component.image_url)
                      : component.image_url;
                    return {
                      type: component.type,
                      position: component.position || null,
                      size: component.size,
                      styles: component.styles || null,
                      editor: component.editor || null,
                      value: component.value,
                      imageUrl: cleanedImageUrl,
                      original: component.original || null,
                    };
                  }),
                },
              })
            ),
          },
        },
      });

      res.status(200).json({
        message: "Contribution saved successfully",
        contributionId: contribution.id,
      });
    } catch (error) {
      console.error("Error saving contribution:", error);
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "P2003"
      ) {
        return res.status(404).json({
          error:
            "Project not found. This invite link may be outdated—ask the book owner for a new link.",
        });
      }
      res.status(500).json({ error: "Failed to save contribution" });
    }
  });

  router.post(
    "/api/submit-information",
    async (req: Request, res: Response): Promise<any> => {
      const {
        firstName,
        lastName,
        email,
        relationship,
        excludeOnline,
        notifyMe,
        projectId,
      } = req.body;

      if (!firstName || !lastName || !email || !relationship) {
        return res.status(400).json({ message: "All fields are required" });
      }

      try {
        const user = await prisma.fillYourDetails.create({
          data: {
            first_name: firstName,
            last_name: lastName,
            email,
            relationship,
            ExcludeFromOnlineVersion: excludeOnline,
            // The form asks people to opt in; the column records who opted out.
            ExcludeFromPromotion: notifyMe !== true,
            projectId,
          },
        });

        return res.status(200).json({
          message: "User information saved successfully",
          user,
        });
      } catch (error) {
        console.error("Error saving user information:", error);
        res.status(500).json({ message: "Internal server error" });
      }
    }
  );

  router.patch(
    "/api/update-contribution/:contributionId",
    async (req: Request, res: Response): Promise<any> => {
      try {
        const { contributionId } = req.params;
        const { fillYourDetailsId } = req.body;

        if (!contributionId || !fillYourDetailsId) {
          return res
            .status(400)
            .json({ error: "Missing contributionId or fillYourDetailsId" });
        }

        // Validate Contribution exists
        const contribution = await prisma.contribution.findUnique({
          where: { id: contributionId },
        });
        if (!contribution) {
          return res.status(404).json({ error: "Contribution not found" });
        }

        // Prevent updating if fillYourDetailsId is already set
        if (contribution.fillYourDetailsId) {
          return res
            .status(400)
            .json({ error: "Contribution already linked to FillYourDetails" });
        }
        // Validate FillYourDetails exists
        const fillYourDetails = await prisma.fillYourDetails.findUnique({
          where: { id: fillYourDetailsId },
        });
        if (!fillYourDetails) {
          return res
            .status(400)
            .json({ error: "FillYourDetails record not found" });
        }
        if (fillYourDetails.projectId !== contribution.projectId) {
          return res.status(400).json({ error: "Details belong to another book" });
        }

        // Update Contribution with fillYourDetailsId
        const updatedContribution = await prisma.contribution.update({
          where: { id: contributionId },
          data: {
            fillYourDetails: {
              connect: { id: fillYourDetailsId },
            },
          },
        });

        res.status(200).json({
          message: "Contribution updated successfully",
          contributionId: updatedContribution.id,
        });
      } catch (error) {
        console.error("Error updating contribution:", error);
        res.status(500).json({ error: "Failed to update contribution" });
      }
    }
  );

  router.get("/contributions/count/:projectId", ownerOnly, async (req: Request, res: Response) => {
    const { projectId } = req.params;

    try {
      const count = await prisma.contribution.count({
        where: { projectId },
      });
      res.json({ projectId, count });
    } catch (error) {
      console.error("Error getting contribution count:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  router.get(
    "/api/lastcontribution/:projectId",
    ownerOnly, async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;

      if (!projectId || typeof projectId !== "string") {
        return res.status(400).json({ message: "Invalid projectId" });
      }

      try {
        const lastContribution = await prisma.contribution.findFirst({
          where: { projectId },
          orderBy: { createdAt: "desc" },
          take: 1,
        });

        if (!lastContribution) {
          return res.status(404).json({ message: "No contributions found" });
        }

        return res.status(200).json({
          lastContributionDate: lastContribution.createdAt.toISOString(),
        });
      } catch (error) {
        console.error("Error fetching last contribution:", error);
        return res.status(500).json({ message: "Internal Server Error" });
      }
    }
  );

  router.get(
    "/api/contributions/:projectId",
    ownerOnly, async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;

      if (!projectId || typeof projectId !== "string") {
        return res.status(400).json({ message: "Invalid projectId" });
      }

      try {
        const contributions = await prisma.contribution.findMany({
          where: { projectId },
          include: {
            pages: {
              include: {
                components: {
                  select: {
                    type: true,
                    imageUrl: true,
                    value: true,
                  },
                },
              },
            },
            fillYourDetails: {
              select: {
                first_name: true,
                last_name: true,
                email: true,
                relationship: true,
                ExcludeFromOnlineVersion: true,
                ExcludeFromPromotion: true,
              },
            },
          },
        });

        if (!contributions) {
          return res.status(404).json({ message: "Contributions not found" });
        }

        return res.status(200).json({
          totalContributions: contributions.length,
          contributions,
        });
      } catch (error) {
        console.error("Error fetching contributions:", error);
        res.status(500).json({ error: "Internal server error" });
      }
    }
  );

  return router;
}
