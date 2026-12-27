/** The finished book: on-screen preview and PDF. */
import { Router, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { renderPdf } from "../services/docRaptor";
import { generateBookHtml } from "../services/generateBookHtml";
import { signedImageUrl, withSignedPhoto } from "../services/signedImages";
import { stripQueryParams } from "../utils/stripQueryParams";
import { requireOwner } from "../middleware/ownership";

/** Booth guests only give a name, which is saved as the signature. */
const contributorNameOf = (contribution: {
  fromBooth: boolean;
  signature: string;
  fillYourDetails: { first_name: string } | null;
}) =>
  contribution.fillYourDetails?.first_name ||
  (contribution.fromBooth && contribution.signature) ||
  "Anonymous";

export function createBookRouter(prisma: PrismaClient): Router {
  const router = Router();
  const ownerOnly = requireOwner(prisma);

  // Updated /api/preview/:projectId to return JSON
  router.get(
    "/api/preview/:projectId",
    ownerOnly, async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;
      if (!projectId || typeof projectId !== "string") {
        return res
          .status(400)
          .json({ message: "Invalid projectId or unauthorized" });
      }

      try {
        const project = await prisma.loginUser.findUnique({
          where: { id: projectId },
          select: { projectName: true },
        });
        if (!project) {
          return res
            .status(404)
            .json({ message: "Project not found or unauthorized" });
        }

        const contributionsData = await prisma.contribution.findMany({
          where: { projectId },
          include: {
            pages: {
              include: {
                components: {
                  select: {
                    type: true,
                    imageUrl: true,
                    value: true,
                    position: true, // Include position
                    size: true, // Include size
                    styles: true, // Include styles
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

        const pages = await Promise.all(
          contributionsData.map(async (contrib) => {
            const contributorName =
              contributorNameOf(contrib);
            const excludedFromBook = false;

            if (excludedFromBook) return [];

            return await Promise.all(
              contrib.pages.map(async (page) => {
                const components = await Promise.all(page.components.map(withSignedPhoto));

                return {
                  contributorName,
                  components, // Return full components array with position, size, styles
                };
              })
            );
          })
        );

        // Flatten the pages array
        const flattenedPages = pages.flat();

        res.status(200).json({
          projectName: project.projectName,
          pages: flattenedPages,
        });
      } catch (error) {
        console.error("Error generating preview:", error);
        res.status(500).json({ error: "Internal server error" });
      }
    }
  );

  // Updated /api/pdf/:projectId
  router.get(
    "/api/pdf/:projectId",
    ownerOnly, async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;
      if (!projectId || typeof projectId !== "string") {
        return res
          .status(400)
          .json({ message: "Invalid projectId or unauthorized" });
      }

      try {
        const payment = await prisma.payment.findFirst({
          where: { project_id: projectId, userId: req.userId, verified: true },
          select: { id: true },
        });
        if (!payment) {
          return res.status(402).json({ message: "Payment is required to download this book" });
        }
        if (!process.env.DOCRAPTER_API_KEY) {
          console.error("DOCRAPTER_API_KEY is not set");
          return res.status(500).json({ error: "PDF generation is not configured" });
        }

        const project = await prisma.loginUser.findUnique({
          where: { id: projectId },
          select: { projectName: true },
        });
        if (!project) {
          return res
            .status(404)
            .json({ message: "Project not found or unauthorized" });
        }

        // Fetch front cover layout
        const frontCover = await prisma.layout.findFirst({
          where: {
            projectId,
            pageType: "front_cover",
            isPreview: true,
          },
        });

        // Generate signed URL for front cover image (if exists)
        let frontCoverImageUrl = "";
        if (
          frontCover?.config &&
          typeof frontCover.config === "object" &&
          "imageKey" in frontCover.config
        ) {
          const cleanedImageUrl = stripQueryParams(
            frontCover.config.imageKey as string
          );
          try {
            frontCoverImageUrl = await signedImageUrl(cleanedImageUrl);
          } catch (error) {
            console.error("Error generating signed URL for front cover:", error);
            frontCoverImageUrl =
              "https://via.placeholder.com/300x200?text=Image+Not+Found";
          }
        }

        const contributionsData = await prisma.contribution.findMany({
          where: { projectId },
          include: {
            pages: {
              include: {
                components: {
                  select: {
                    type: true,
                    imageUrl: true,
                    value: true,
                    size: true, // Include size
                    position: true, // Include position
                    styles: true, // Include styles
                  },
                },
              },
            },
            fillYourDetails: {
              select: {
                first_name: true,
                last_name: true,
              },
            },
          },
        });

        //console.log('Contributions Data for PDF:', JSON.stringify(contributionsData, null, 2));

        const contributions = await Promise.all(
          contributionsData.map(async (contrib) => {
            const pages = await Promise.all(
              contrib.pages.map(async (page) => {
                const components = await Promise.all(page.components.map(withSignedPhoto));
                return { ...page, components };
              })
            );
            return {
              id: contrib.id,
              contributorName: contributorNameOf(contrib),
              excludedFromBook: false,
              pages,
            };
          })
        );

        const html = generateBookHtml({
          projectName: project.projectName,
          contributions,
          frontCover: frontCover
            ? {
                title: (frontCover.config as any)?.title || "No Title",
                imageUrl: frontCoverImageUrl,
                description: (frontCover.config as any)?.description || "",
                titleStyle: (frontCover.config as any)?.titleStyle || {},
                imageStyle: (frontCover.config as any)?.imageStyle || {},
                descriptionStyle:
                  (frontCover.config as any)?.descriptionStyle || {},
                containerStyle: (frontCover.config as any)?.containerStyle || {},
                hoverEffects: (frontCover.config as any)?.hoverEffects || {},
              }
            : null,
        });

        const response = await renderPdf(html);
        if (response.status !== 200) {
          console.error("DocRaptor error:", Buffer.from(response.data).toString());
          return res
            .status(response.status)
            .json({ error: "DocRaptor API error" });
        }

        res.set({
          "Content-Type": "application/pdf",
          "Content-Disposition": 'inline; filename="book.pdf"',
        });
        res.send(Buffer.from(response.data));
      } catch (error) {
        console.error("Error generating PDF:", error);
        res.status(500).json({ error: "Internal server error" });
      }
    }
  );

  return router;
}
