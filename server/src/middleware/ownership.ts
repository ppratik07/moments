import type { NextFunction, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { authMiddleware } from "./middleware";

/**
 * Use after authMiddleware on routes with a :projectId that only the book's
 * owner may reach. Answers 404 for both "missing" and "not yours".
 */
export function requireProjectOwner(prisma: PrismaClient) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!(await ownsProject(prisma, req.params.projectId, req.userId))) {
      res.status(404).json({ message: "Project not found or unauthorized" });
      return;
    }
    next();
  };
}

/** Sign-in plus ownership, for routes with a :projectId. */
export const requireOwner = (prisma: PrismaClient) => [authMiddleware, requireProjectOwner(prisma)];

export async function ownsProject(
  prisma: PrismaClient,
  projectId: unknown,
  userId: string | undefined
): Promise<boolean> {
  if (typeof projectId !== "string" || !projectId || !userId) return false;
  const project = await prisma.loginUser.findFirst({
    where: { id: projectId, userId },
    select: { id: true },
  });
  return !!project;
}
