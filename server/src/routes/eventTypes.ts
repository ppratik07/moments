/** Event types and their descriptions. */
import { Router, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";

export function createEventTypesRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get("/event-type", async (req: Request, res: Response): Promise<any> => {
    const { name } = req.query;
    if (!name || typeof name !== "string") {
      return res.status(400).json({ error: "Event type name is required" });
    }

    try {
      const eventType = await prisma.eventType.findUnique({
        where: { name: name as string },
      });

      if (!eventType) {
        return res.status(404).json({ error: "Event type not found" });
      }

      if (eventType) {
        return res.json({ description: eventType.description });
      }
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  return router;
}
