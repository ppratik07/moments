/**
 * Arranging the finished book. Only its owner can.
 *
 *  GET    /api/projects/:projectId/book-plan          pages in book order
 *  PUT    /api/projects/:projectId/book-plan          save order, layouts, hidden pages
 *  DELETE /api/projects/:projectId/book-plan          back to the order they arrived in
 *  POST   /api/projects/:projectId/book-plan/suggest  a suggestion; saves nothing
 */
import { Router, Request, Response, NextFunction } from "express";
import { Prisma, type PrismaClient } from "@prisma/client";
import { requireOwner } from "../middleware/ownership";
import { isAiConfigured } from "../services/azureOpenAI";
import { cleanPlan, loadBook } from "../services/bookPlan";
import { aiPlan, MAX_AI_PAGES, quickPlan } from "../services/bookSuggestions";
import { createLimiter } from "../services/spaceSecurity";
import { HttpError, param } from "../utils/http";

export function createBookPlanRouter(prisma: PrismaClient): Router {
  const router = Router();
  const ownerOnly = requireOwner(prisma);
  const aiPerBook = createLimiter(20, 24 * 60 * 60 * 1000);
  const path = "/api/projects/:projectId/book-plan";

  async function bookOf(req: Request) {
    const book = await loadBook(prisma, param(req, "projectId"));
    if (!book) throw new HttpError(404, "Project not found");
    return book;
  }

  router.get(path, ownerOnly, async (req: Request, res: Response) => {
    const { projectName, isArranged, pages } = await bookOf(req);
    res.set("Cache-Control", "no-store");
    res.json({
      projectName,
      isArranged,
      aiAvailable: isAiConfigured(),
      maxAiPages: MAX_AI_PAGES,
      pages: pages.map((page) => ({
        id: page.id,
        contributorName: page.contributorName,
        message: page.message,
        photos: page.photos.map((photo) => photo.imageUrl),
        layout: page.layout,
        included: page.included,
        layouts: page.layouts,
      })),
    });
  });

  router.put(path, ownerOnly, async (req: Request, res: Response) => {
    if (!Array.isArray(req.body?.pages)) throw new HttpError(400, "Missing pages");
    // Pages of other books, or deleted since the screen was opened, are dropped.
    const own = new Set((await bookOf(req)).pages.map((page) => page.id));
    const bookPlan = cleanPlan(req.body.pages).filter((entry) => own.has(entry.id));
    await prisma.loginUser.update({ where: { id: param(req, "projectId") }, data: { bookPlan } });
    res.status(204).send();
  });

  router.delete(path, ownerOnly, async (req: Request, res: Response) => {
    await prisma.loginUser.update({
      where: { id: param(req, "projectId") },
      data: { bookPlan: Prisma.DbNull },
    });
    res.status(204).send();
  });

  router.post(`${path}/suggest`, ownerOnly, async (req: Request, res: Response) => {
    const useAi = req.body?.useAi === true;
    if (useAi && !isAiConfigured()) throw new HttpError(503, "AI suggestions are not available yet");
    const book = await bookOf(req);
    // Hidden on screen, saved or not. Those pages are never sent to the AI.
    const hidden = new Set(Array.isArray(req.body?.hidden) ? req.body.hidden : []);
    const pages = book.pages.filter((page) => !hidden.has(page.id));
    if (pages.length < 2) throw new HttpError(400, "There need to be at least two pages to arrange");
    if (!useAi) {
      res.json({ pages: quickPlan(pages) });
      return;
    }
    if (pages.length > MAX_AI_PAGES) {
      throw new HttpError(400, `AI can arrange up to ${MAX_AI_PAGES} pages. Hide some, or use Quick arrange.`);
    }
    if (!aiPerBook.allow(param(req, "projectId"))) {
      throw new HttpError(429, "This book has used its AI suggestions for today. Please try again tomorrow.");
    }
    res.json({ pages: await aiPlan(book, pages) });
  });

  router.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    // Leave errors from the rest of the API untouched.
    const ours = /^\/api\/projects\/[^/]+\/book-plan(\/|$)/i.test(req.path);
    if (!ours || res.headersSent) return next(err);
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error("Book plan error:", err);
    res.status(500).json({ error: "Something went wrong" });
  });

  return router;
}
