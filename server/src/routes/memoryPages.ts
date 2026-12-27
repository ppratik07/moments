/**
 * The book's introduction, timeline and highlights. Only its owner can.
 *
 *  GET  /api/projects/:projectId/memory-pages          what is saved, and the notes to choose from
 *  PUT  /api/projects/:projectId/memory-pages          save all three
 *  POST /api/projects/:projectId/memory-pages/suggest  a draft of one part; saves nothing
 */
import { Router, Request, Response, NextFunction } from "express";
import type { PrismaClient } from "@prisma/client";
import { requireOwner } from "../middleware/ownership";
import { isAiConfigured } from "../services/azureOpenAI";
import { loadBook } from "../services/bookPlan";
import { emptyMemoryPages, LIMITS, type MemoryPages, parseMemoryPages } from "../services/memoryPages";
import {
  aiHighlights, aiIntroduction, aiTimeline, datedMoments, pickHighlights, sentencesOf, starterIntroduction,
} from "../services/memorySuggestions";
import { createLimiter } from "../services/spaceSecurity";
import { HttpError, param } from "../utils/http";

export function createMemoryPagesRouter(prisma: PrismaClient): Router {
  const router = Router();
  const ownerOnly = requireOwner(prisma);
  const aiPerBook = createLimiter(30, 24 * 60 * 60 * 1000);
  const path = "/api/projects/:projectId/memory-pages";

  async function bookOf(req: Request) {
    const book = await loadBook(prisma, param(req, "projectId"));
    if (!book) throw new HttpError(404, "Project not found");
    return book;
  }

  router.get(path, ownerOnly, async (req: Request, res: Response) => {
    const book = await bookOf(req);
    res.set("Cache-Control", "no-store");
    res.json({
      aiAvailable: isAiConfigured(),
      limits: LIMITS,
      memoryPages: { ...emptyMemoryPages(), ...(book.memoryPages as Partial<MemoryPages> | null) },
      notes: book.pages
        .filter((page) => page.included && page.message)
        .map((page) => ({
          pageId: page.id,
          contributorName: page.contributorName,
          sentences: sentencesOf(page.message).filter((sentence) => sentence.length <= LIMITS.quote),
        })),
    });
  });

  router.put(path, ownerOnly, async (req: Request, res: Response) => {
    const memoryPages = parseMemoryPages(req.body, (await bookOf(req)).pages);
    await prisma.loginUser.update({ where: { id: param(req, "projectId") }, data: { memoryPages } });
    res.json({ memoryPages });
  });

  router.post(`${path}/suggest`, ownerOnly, async (req: Request, res: Response) => {
    const { part } = req.body ?? {};
    const useAi = req.body?.useAi === true;
    if (!["introduction", "timeline", "highlights"].includes(part)) throw new HttpError(400, "Unknown part");
    if (useAi && !isAiConfigured()) throw new HttpError(503, "AI suggestions are not available yet");

    const book = await bookOf(req);
    // Contributions kept out of the online book are not used in drafts either.
    const pages = book.pages.filter((page) => page.included && !page.isPrivate);
    const notes = pages.filter((page) => page.message);
    if (useAi) {
      if (!notes.length) throw new HttpError(400, "There are no notes to work from yet");
      if (!aiPerBook.allow(param(req, "projectId"))) {
        throw new HttpError(429, "This book has used its AI suggestions for today. Please try again tomorrow.");
      }
    }
    if (part === "introduction") {
      const text = useAi ? await aiIntroduction(book, notes) : starterIntroduction(book, pages);
      if (!text) throw new HttpError(502, "AI help had nothing to suggest. Please try again.");
      res.json({ text });
    } else if (part === "timeline") {
      res.json({ moments: useAi ? await aiTimeline(book, notes) : datedMoments(notes) });
    } else {
      res.json({ quotes: useAi ? await aiHighlights(book, notes) : pickHighlights(notes) });
    }
  });

  router.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    // Leave errors from the rest of the API untouched.
    const ours = /^\/api\/projects\/[^/]+\/memory-pages(\/|$)/i.test(req.path);
    if (!ours || res.headersSent) return next(err);
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error("Memory pages error:", err);
    res.status(500).json({ error: "Something went wrong" });
  });

  return router;
}
