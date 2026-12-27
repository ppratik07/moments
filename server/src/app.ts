import express, { Express } from "express";
import cors from "cors";
import type { PrismaClient } from "@prisma/client";
import { createApiRouter } from "./routes";
import { ensureUploadDir, localUploadDir, useLocalFileStorage } from "./storage";

/** Builds the app without starting it. */
export function createApp(prisma: PrismaClient): Express {
  const app = express();

  app.use(
    cors({
      origin: process.env.FRONTEND_URL,
      methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "token"],
      credentials: true,
      preflightContinue: false,
      optionsSuccessStatus: 204,
    })
  );
  app.use(express.json());

  if (useLocalFileStorage()) {
    void ensureUploadDir();
    app.use("/uploads", express.static(localUploadDir()));
  }

  app.use(createApiRouter(prisma));
  return app;
}
