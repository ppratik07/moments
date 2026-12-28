/** Razorpay payments and orders. */
import { Router, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import crypto from "crypto";
import Razorpay from "razorpay";
import { authMiddleware } from "../middleware/middleware";
import { ownsProject, requireOwner } from "../middleware/ownership";

const BOOK_PRICE_PAISE = Number(process.env.BOOK_PRICE_PAISE) || 9900;

export function createPaymentsRouter(prisma: PrismaClient): Router {
  const router = Router();
  const ownerOnly = requireOwner(prisma);
  const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });

  router.post(
    "/api/create-order",
    authMiddleware,
    async (req: Request, res: Response): Promise<any> => {
      const { project_id, shipping_address, shipping_option, amount } = req.body;
      try {
        // Validate inputs
        if (!project_id || !amount) {
          return res
            .status(400)
            .json({
              error:
                "Missing required fields: project_id and amount are required",
            });
        }

        if (amount !== BOOK_PRICE_PAISE) {
          return res.status(400).json({ error: "Incorrect amount" });
        }
        if (!(await ownsProject(prisma, project_id, req.userId))) {
          return res.status(404).json({ error: "Project not found or unauthorized" });
        }

        // Create Razorpay order
        const order = await razorpay.orders.create({
          amount: amount, // Amount in paise (e.g., 10000 paise = ₹100)
          currency: "INR",
          receipt: `od_${project_id}`,
          notes: {
            project_id,
            ...(shipping_option && { shipping_option }), // Include shipping_option only if provided
          },
        });

        res.json({
          order_id: order.id,
          amount: order.amount,
          currency: order.currency,
        });
      } catch (error) {
        console.error("Error creating Razorpay order:", error);
        res.status(500).json({ error: "Failed to create order" });
      }
    }
  );

  router.post(
    "/api/verify-payment",
    authMiddleware,
    async (req, res): Promise<any> => {
      const {
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
        project_id,
        amount,
        shipping_address,
      } = req.body;

      try {
        // Validate required fields
        if (
          !razorpay_order_id ||
          !razorpay_payment_id ||
          !razorpay_signature ||
          !project_id ||
          !amount
        ) {
          return res
            .status(400)
            .json({ success: false, error: "Missing required fields" });
        }

        // Verify signature
        const body = razorpay_order_id + "|" + razorpay_payment_id;
        const expectedSignature = crypto
          .createHmac(
            "sha256",
            process.env.RAZORPAY_KEY_SECRET ||
              (() => {
                throw new Error("RAZORPAY_KEY_SECRET is not defined");
              })()
          )
          .update(body)
          .digest("hex");

        const isSignatureValid = expectedSignature === razorpay_signature;

        if (!(await ownsProject(prisma, project_id, req.userId))) {
          return res.status(404).json({ success: false, error: "Project not found" });
        }
        // The reuse check and the insert must be one step, or simultaneous
        // requests all pass the check. The lock is per order and is released
        // when the transaction ends, across every server instance.
        const reused = await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${String(razorpay_order_id)}))`;
          const other = await tx.payment.findFirst({
            where: {
              orderId: razorpay_order_id,
              verified: true,
              NOT: { project_id, userId: req.userId },
            },
            select: { id: true },
          });
          if (other) return true;

          // Store payment details
          await tx.payment.create({
            data: {
              orderId: razorpay_order_id,
              paymentId: razorpay_payment_id,
              signature: razorpay_signature,
              project_id,
              amount,
              verified: isSignatureValid,
              error_message: isSignatureValid ? null : "Invalid signature",
              shipping_address: shipping_address
                ? JSON.stringify(shipping_address)
                : null,
              userId: req.userId || "unknown", // Use 'unknown' if userId is not available
            },
          });
          return false;
        }, { maxWait: 10_000 });
        if (reused) {
          return res.status(400).json({ success: false, error: "Payment already used" });
        }

        if (isSignatureValid) {
          res.json({ success: true });
        } else {
          res.status(400).json({ success: false, error: "Invalid signature" });
        }
      } catch (error) {
        console.error("Error verifying payment:", error);
        await prisma.payment.create({
          data: {
            orderId: razorpay_order_id || "unknown",
            paymentId: razorpay_payment_id || "unknown",
            signature: razorpay_signature || "unknown",
            project_id: project_id || "unknown",
            amount: amount || 0,
            verified: false,
            error_message:
              error instanceof Error
                ? error.message
                : "Payment verification failed",
            shipping_address: shipping_address
              ? JSON.stringify(shipping_address)
              : null,
            userId: req.userId || "unknown", // Consistent userId handling
          },
        });
        res
          .status(500)
          .json({ success: false, error: "Payment verification failed" });
      }
    }
  );

  router.get(
    "/api/check-payment-status",
    authMiddleware,
    async (req, res): Promise<any> => {
      const { project_id } = req.query;
      const userId = req.userId;
      try {
        if (!project_id || typeof project_id !== "string") {
          return res.status(400).json({ message: "Invalid project_id" });
        }
        if (!userId) {
          return res.status(401).json({ message: "Unauthorized" });
        }
        const payment = await prisma.payment.findFirst({
          where: {
            project_id,
            userId,
            verified: true,
          },
        });
        res.json({ hasPaid: !!payment });
      } catch (error) {
        console.error("Error checking payment status:", error);
        res.status(500).json({ error: "Failed to check payment status" });
      }
    }
  );

  /** The books this person has paid for, newest first, one entry per book. */
  router.get("/api/purchases", authMiddleware, async (req: Request, res: Response): Promise<any> => {
    try {
      const payments = await prisma.payment.findMany({
        where: { userId: req.userId, verified: true },
        orderBy: { createdAt: "desc" },
        distinct: ["project_id"],
        select: { orderId: true, project_id: true, amount: true, createdAt: true },
      });
      const projects = await prisma.loginUser.findMany({
        where: { id: { in: payments.map((payment) => payment.project_id) }, userId: req.userId },
        select: { id: true, projectName: true },
      });
      const names = new Map(projects.map((project) => [project.id, project.projectName]));
      res.json({
        purchases: payments.map(({ orderId, project_id, amount, createdAt }) => ({
          orderId,
          projectId: project_id,
          // Null once the book has been deleted.
          projectName: names.get(project_id) ?? null,
          amount,
          paidAt: createdAt,
        })),
      });
    } catch (error) {
      console.error("Error fetching purchases:", error);
      res.status(500).json({ error: "Failed to fetch purchases" });
    }
  });

  router.get("/api/order", authMiddleware, async (req: Request, res: Response): Promise<any> => {
    const { order_id } = req.query;
    if (!order_id) {
      return res.status(400).json({ error: "Missing order_id" });
    }
    try {
      const order = await prisma.payment.findFirst({
        where: { orderId: String(order_id), userId: req.userId },
        select: {
          orderId: true,
          paymentId: true,
          signature: true,
          project_id: true,
          amount: true,
          error_message: true,
          verified: true,
          shipping_address: true,
        },
      });
      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }

      res.json({
        order_id: order.orderId,
        project_id: order.project_id,
        amount: order.amount || 0,
        status: order.verified ? "confirmed" : "failed",
        error_message: order.error_message || null,
        shipping_address: order.shipping_address
          ? JSON.parse(order.shipping_address)
          : null,
      });
    } catch (error) {
      console.error("Error fetching order:", error);
      res.status(500).json({ error: "Failed to fetch order" });
    }
  });

  router.get(
    "/api/orders/:projectId",
    ownerOnly, async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;
      if (!projectId || typeof projectId !== "string") {
        return res.status(400).json({ message: "Invalid projectId" });
      }
      try {
        const order = await prisma.order.findFirst({
          where: { projectId },
          select: {
            id: true,
            createdAt: true,
            total: true,
          },
        });

        if (!order) {
          return res
            .status(404)
            .json({ message: "No order found for this project" });
        }

        return res.status(200).json({
          orderId: order.id,
          orderDate: order.createdAt.toISOString(),
          total: order.total,
        });
      } catch (error) {
        console.error("Error fetching order:", error);
        res.status(500).json({ message: "Internal Server Error" });
      }
    }
  );

  return router;
}
