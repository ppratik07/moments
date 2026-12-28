/** Emails sent to contributors. */
import { Router, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { Resend } from "resend";
import { createLimiter } from "../services/spaceSecurity";
import { contributionEmail } from "../utils/template/contributionEmail";
import { clientIp } from "../utils/uploads";

export function createEmailRouter(prisma: PrismaClient): Router {
  const router = Router();
  const resend = new Resend(process.env.RESEND_API_KEY);
  const emailLimit = createLimiter(20, 15 * 60 * 1000);
  const recipientLimit = createLimiter(3, 24 * 60 * 60 * 1000);

  // Nothing from the request reaches the email: it can only go to the address a
  // contributor saved, naming the book they contributed to.
  router.post("/api/email/contribution", async (req: Request, res: Response): Promise<any> => {
    const { contributionId } = req.body;
    if (!contributionId || typeof contributionId !== "string") {
      return res.status(400).json({ error: "Missing contributionId" });
    }
    if (!emailLimit.allow(clientIp(req))) {
      return res.status(429).json({ error: "Too many emails. Please try again later." });
    }

    const contribution = await prisma.contribution.findUnique({
      where: { id: contributionId },
      select: {
        project: { select: { projectName: true } },
        fillYourDetails: { select: { email: true } },
      },
    });
    const email = contribution?.fillYourDetails?.email;
    if (!contribution || !email) {
      return res.status(404).json({ error: "Contribution not found" });
    }
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) || email.length > 254) {
      return res.status(400).json({ error: "Invalid email address" });
    }
    if (!recipientLimit.allow(email.toLowerCase())) {
      return res.status(429).json({ error: "Too many emails. Please try again later." });
    }
    const projectName = contribution.project.projectName.slice(0, 120);

    try {
      const { data, error } = await resend.emails.send({
        from: `MemoryLane <${process.env.RESEND_SENDER_EMAIL || "onboarding@resend.dev"}>`,
        to: email,
        subject: `🎉 Thank You for Contributing to ${projectName}!`,
        html: contributionEmail(projectName),
      });

      if (error) {
        console.error("Resend did not send the email:", error.name, error.message);
        return res.status(500).json({ error });
      }

      return res.status(200).json(data);
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Could not submit contribution" });
    }
  });

  return router;
}
