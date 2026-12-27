import express, { Express } from "express";
import cors from "cors";
import type { PrismaClient } from "@prisma/client";
import { createApiRouter } from "./routes";
import { ensureUploadDir, localUploadDir, useLocalFileStorage } from "./storage";

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/**
 * The deployed frontend only. In local development any local port will do,
 * because Next.js picks another one when 3000 is taken.
 */
function allowedOrigins() {
  const frontend = process.env.FRONTEND_URL;
  return frontend && LOCAL_ORIGIN.test(frontend.replace(/\/$/, "")) ? LOCAL_ORIGIN : frontend;
}

/** Builds the app without starting it. */
export function createApp(prisma: PrismaClient): Express {
  const app = express();

  app.use(
    cors({
      origin: allowedOrigins(),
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
