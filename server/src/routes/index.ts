import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { createEventTypesRouter } from "./eventTypes";
import { createProjectsRouter } from "./projects";
import { createProjectCoversRouter } from "./projectCovers";
import { createProjectDeadlinesRouter } from "./projectDeadlines";
import { createUploadsRouter } from "./uploads";
import { createContributionsRouter } from "./contributions";
import { createEmailRouter } from "./email";
import { createFeedbackRouter } from "./feedback";
import { createLayoutsRouter } from "./layouts";
import { createBookRouter } from "./book";
import { createBookPlanRouter } from "./bookPlan";
import { createMemoryPagesRouter } from "./memoryPages";
import { createPaymentsRouter } from "./payments";
import { createPrintingRouter } from "./printing";
import { createSpacesRouter } from "./spaces";
import { createBoothRouter } from "./booth";
import { createPhotoSortRouter } from "./photoSort";
import { createWritingRouter } from "./writing";

/** Every API route. Each router declares its own full paths. */
export function createApiRouter(prisma: PrismaClient): Router {
  const router = Router();
  router.use(createEventTypesRouter(prisma));
  router.use(createProjectsRouter(prisma));
  router.use(createProjectCoversRouter(prisma));
  router.use(createProjectDeadlinesRouter(prisma));
  router.use(createUploadsRouter(prisma));
  router.use(createContributionsRouter(prisma));
  router.use(createEmailRouter(prisma));
  router.use(createFeedbackRouter(prisma));
  router.use(createLayoutsRouter(prisma));
  router.use(createBookRouter(prisma));
  router.use(createBookPlanRouter(prisma));
  router.use(createMemoryPagesRouter(prisma));
  router.use(createPaymentsRouter(prisma));
  router.use(createPrintingRouter(prisma));
  router.use(createSpacesRouter(prisma));
  router.use(createBoothRouter(prisma));
  router.use(createPhotoSortRouter(prisma));
  router.use(createWritingRouter(prisma));

  router.get("/api/health", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });

  return router;
}
