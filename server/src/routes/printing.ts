/** Printing and shipping. */
import { Router, Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import axios from "axios";
import { orderPrint } from "../services/lulu";
import type { Courier } from "../../types/types";
import { requireOwner } from "../middleware/ownership";

export function createPrintingRouter(prisma: PrismaClient): Router {
  const router = Router();
  const ownerOnly = requireOwner(prisma);

  router.post(
    "/api/shipping-options",
    async (req: Request, res: Response): Promise<any> => {
      const { shipping_address } = req.body;

      try {
        // Validate shipping address
        if (!shipping_address || !shipping_address.postal_code) {
          return res
            .status(400)
            .json({ error: "Shipping address with postal code is required" });
        }

        // Prepare query parameters for Shiprocket GET request
        const queryParams = {
          pickup_postcode: process.env.WAREHOUSE_POSTCODE, // Your warehouse postcode
          delivery_postcode: shipping_address.postal_code,
          weight: 0.5, // Example: 500g for a book (adjust as needed)
          cod: 0, // Prepaid order
          // Optional: Add more parameters for filtering (e.g., length, breadth, height)
        };

        // Call Shiprocket's serviceability API (GET request)
        const shiprocketResponse = await axios.get(
          "https://apiv2.shiprocket.in/v1/external/courier/serviceability/",
          {
            params: queryParams,
            headers: {
              Authorization: `Bearer ${process.env.SHIPROCKET_API_TOKEN}`,
            },
          }
        );

        if (shiprocketResponse.data.status !== 200) {
          return res.status(400).json({ error: "No shipping options available" });
        }

        // Map Shiprocket response to frontend format
        const shippingOptions =
          shiprocketResponse.data.data.available_courier_companies.map(
            (courier: Courier) => ({
              id: courier.courier_company_id,
              name: courier.courier_name,
              amount: Math.round(courier.freight_charge * 100), // Convert to paise
              estimated_days: courier.estimated_delivery_days || "3-5", // Fallback if not provided
            })
          );
        res.json({ shipping_options: shippingOptions });
      } catch (error) {
        if (axios.isAxiosError(error)) {
          console.error(
            "Error fetching shipping options:",
            error.response?.data || error.message
          );
        } else {
          console.error("Error fetching shipping options:", error);
        }
        res.status(400).json({ error: "Unable to fetch shipping options" });
      }
    }
  );

  router.post(
    "/api/print/:projectId",
    ownerOnly,
    async (req: Request, res: Response): Promise<any> => {
      const { projectId } = req.params;
      const { order_id } = req.body;

      if (
        !projectId ||
        typeof projectId !== "string" ||
        !order_id ||
        typeof order_id !== "string"
      ) {
        return res
          .status(400)
          .json({ error: "Missing or invalid projectId or order_id" });
      }

      try {
        // Step 1: Fetch order details to get shipping_address
        const order = await prisma.payment.findFirst({
          where: { orderId: order_id, project_id: projectId, userId: req.userId, verified: true },
          select: { id: true, shipping_address: true },
        });
        if (!order) {
          return res.status(404).json({ error: "Order not found" });
        }

        // The success page calls this on every load: never print twice.
        const existing = await prisma.printJob.findFirst({
          where: { paymentId: order.id },
        });
        if (existing) {
          return res.json({ success: true, print_job_id: existing.lulu_job_id });
        }

        const shipping_address = order.shipping_address
          ? JSON.parse(order.shipping_address)
          : null;
        // Step 2: Fetch project details to get totalPages
        const project = await prisma.loginUser.findUnique({
          where: { id: projectId },
          select: { totalPages: true },
        });

        if (!project) {
          return res.status(404).json({ error: "Project not found" });
        }

        // Step 3: Fetch PDF from /api/pdf/:projectId (internal call)
        const pdfResponse = await axios.get(
          `${
            process.env.INTERNAL_BACKEND_URL || "http://localhost:8080"
          }/api/pdf/${projectId}`,
          {
            responseType: "arraybuffer",
            headers: { Authorization: req.headers.authorization },
          }
        );
        // Step 4: Send it to the printer
        const luluJobId = await orderPrint({
          projectId,
          pdf: Buffer.from(pdfResponse.data),
          pageCount: project.totalPages || 100, // Use totalPages or fallback
          shippingAddress: shipping_address,
        });
        // Step 5: Store print job in PrintJob model
        const printJob = await prisma.printJob.create({
          data: {
            lulu_job_id: luluJobId,
            paymentId: order.id, // PrintJob links to Payment.id, not the Razorpay id
            projectId,
          },
        });
        res.json({ success: true, print_job_id: printJob.lulu_job_id });
      } catch (error) {
        console.error("Error creating print job:", error);
        res.status(500).json({ error: "Failed to create print job" });
      }
    }
  );

  return router;
}
