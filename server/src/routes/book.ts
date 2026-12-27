/** The finished book: on-screen preview and PDF. */
import { Router, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { arrangementOf, loadBook } from "../services/bookPlan";
import { memorySheets } from "../services/memoryPages";
import { renderPdf } from "../services/docRaptor";
import { generateBookHtml } from "../services/generateBookHtml";
import { signedImageUrl, withSignedPhoto } from "../services/signedImages";
import { stripQueryParams } from "../utils/stripQueryParams";
import { requireOwner } from "../middleware/ownership";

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
        const book = await loadBook(prisma, projectId);
        if (!book) {
          return res
            .status(404)
            .json({ message: "Project not found or unauthorized" });
        }

        const pages = await Promise.all(
          book.pages
            .filter((page) => page.included)
            .map(async (page) => ({
              contributorName: page.contributorName,
              components: await Promise.all(page.components.map(withSignedPhoto)),
              message: page.message,
              arrangement: arrangementOf(page),
            }))
        );

        res.status(200).json({
          projectName: book.projectName,
          pages,
          memorySheets: memorySheets(book.memoryPages, book.pages),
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

        const book = await loadBook(prisma, projectId);
        if (!book) {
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

        // One entry per page, because the owner may have mixed contributions
        const contributions = await Promise.all(
          book.pages
            .filter((page) => page.included)
            .map(async (page) => ({
              contributorName: page.contributorName,
              pages: [
                {
                  components: await Promise.all(page.components.map(withSignedPhoto)),
                  message: page.message,
                  arrangement: arrangementOf(page),
                },
              ],
            }))
        );

        const html = generateBookHtml({
          projectName: book.projectName,
          contributions,
          memorySheets: memorySheets(book.memoryPages, book.pages),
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
