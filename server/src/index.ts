import "dotenv/config";
import express from "express";
import path from "path";
import cors from "cors";
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { v4 as uuidv4 } from "uuid";
import { PrismaClient } from "@prisma/client";
import { Request, Response, NextFunction } from "express";
import { authMiddleware } from "./middleware/middleware";
import Stripe from "stripe";
import axios from "axios";
import { Courier } from "../types/types";
import Razorpay from "razorpay";
import crypto from "crypto";
import { generateBookHtml } from "./services/generateBookHtml";
import { Resend } from "resend";
import { EmailTemplate } from "./utils/template/emailTemplate";
import { createSpacesRouter } from "./routes/spaces";
import { createBoothRouter } from "./routes/booth";
import { createPhotoSortRouter } from "./routes/photoSort";
import { createWritingRouter } from "./routes/writing";
import { ownsProject, requireProjectOwner } from "./middleware/ownership";
import { clientIp, isKeyInUse, isUploadKey, sniffPhoto } from "./utils/uploads";
import { createLimiter } from "./services/spaceSecurity";
import {
  deleteObject,
  ensureUploadDir,
  localUploadDir,
  publicImageUrlForKey,
  putObject,
  useLocalFileStorage,
} from "./storage";

const app = express();
const PORT = process.env.PORT;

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
// app.options('*', (req, res) => {
//   res.status(204).end();
// });
app.use(express.json());

if (useLocalFileStorage()) {
  void ensureUploadDir();
  app.use("/uploads", express.static(localUploadDir()));
}

const prisma = new PrismaClient();
const ownerOnly = [authMiddleware, requireProjectOwner(prisma)];
const uploadLimit = createLimiter(60, 15 * 60 * 1000);
const emailLimit = createLimiter(20, 15 * 60 * 1000);
const recipientLimit = createLimiter(3, 24 * 60 * 60 * 1000);
const BOOK_PRICE_PAISE = Number(process.env.BOOK_PRICE_PAISE) || 9900;

interface AuthRequest extends Request {
  userId?: string;
}

// S3/R2 Client Configuration
const s3 = new S3Client({
  region: "auto",
  endpoint: process.env.R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
  },
});
// if (!process.env.STRIPE_SECRET_KEY) {
//   throw new Error("STRIPE_SECRET_KEY is not defined in the environment variables");
// }
// const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

function stripQueryParams(url: string) {
  const index = url.indexOf("?");
  return index !== -1 ? url.substring(0, index) : url;
}

/** Booth guests only give a name, which is saved as the signature. */
const contributorNameOf = (contribution: {
  fromBooth: boolean;
  signature: string;
  fillYourDetails: { first_name: string } | null;
}) =>
  contribution.fillYourDetails?.first_name ||
  (contribution.fromBooth && contribution.signature) ||
  "Anonymous";

// Existing Endpoints (unchanged)
app.get("/event-type", async (req: Request, res: Response): Promise<any> => {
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

app.post(
  "/api/users",
  authMiddleware,
  async (req: Request, res: Response): Promise<any> => {
    const { projectName, bookName, dueDate, eventType, eventDescription } =
      req.body;
    try {
      const userDetails = await prisma.loginUser.create({
        data: {
          projectName,
          bookName,
          dueDate: dueDate ? new Date(dueDate) : null,
          eventType,
          eventDescription,
          userId: req.userId || "",
        },
      });

      return res.status(201).json({
        message: "Data saved successfully",
        userId: req.userId,
        projectId: userDetails.id,
      });
    } catch (error) {
      console.error("Failed to create project:", error);
      res.status(500).json({ error: "Server error" });
    }
  }
);

app.get("/api/get-presign-url", authMiddleware, async (req: Request, res: Response): Promise<void> => {
  const fileType = req.query.fileType as string;

  if (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(fileType ?? "")) {
    res.status(400).json({ error: "fileType must be an image type" });
    return;
  }

  const fileExtension = fileType.split("/")[1];
  const key = `${uuidv4()}.${fileExtension}`;

  const command = new PutObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME!,
    Key: key,
    ContentType: fileType,
  });

  try {
    const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 60 });
    res.json({ uploadUrl, key });
  } catch (error) {
    console.error("Error generating presigned URL:", error);
    res.status(500).json({ error: "Could not generate upload URL" });
  }
});

app.post(
  "/api/upload-contribution-image",
  express.raw({
    type: (req) => req.headers["content-type"]?.startsWith("image/") ?? false,
    limit: "5mb",
  }),
  async (req: Request, res: Response): Promise<void> => {
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      res.status(400).json({ error: "Missing image data" });
      return;
    }

    if (!uploadLimit.allow(clientIp(req))) {
      res.status(429).json({ error: "Too many uploads. Please try again shortly." });
      return;
    }
    const photo = sniffPhoto(body);
    if (!photo) {
      res.status(415).json({ error: "That file is not a supported image" });
      return;
    }
    const key = `${uuidv4()}.${photo.ext}`;

    try {
      await putObject(key, body, photo.contentType);
      res.json({ key, url: publicImageUrlForKey(key) });
    } catch (error) {
      console.error("Error uploading contribution image:", error);
      res.status(500).json({ error: "Failed to upload image" });
    }
  }
);

process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection:", reason);
});

// Contributors are anonymous, so this only removes uploads not yet saved anywhere.
app.delete("/api/delete-image", async (req, res): Promise<any> => {
  const { key } = req.query;
  if (!isUploadKey(key)) {
    return res.status(400).json({ error: "Missing or invalid key parameter" });
  }
  try {
    if (await isKeyInUse(prisma, key)) {
      return res.status(403).json({ error: "This image is in use and cannot be deleted" });
    }
    await deleteObject(key);
    res.status(200).json({ message: "Image deleted successfully" });
  } catch (error) {
    console.error("Error deleting image from R2:", error);
    res.status(500).json({ error: "Failed to delete image" });
  }
});

app.get(
  "/api/user-projects",
  authMiddleware,
  async (req: Request, res: Response): Promise<any> => {
    try {
      const userId = req.userId;
      if (!userId) {
        return res.status(400).json({ error: "User ID is required" });
      }
      const projects = await prisma.loginUser.findMany({
        where: { userId },
        select: {
          id: true,
          projectName: true,
          bookName: true,
          createdAt: true,
          eventType: true,
          eventDescription: true,
          imageKey: true,
          uploadUrl: true,
        },
      });
      return res.status(200).json({ projects });
    } catch (error) {
      console.error("Error fetching user projects:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

app.get(
  "/api/user-projects/:projectId",
  async (req: Request, res: Response, next: NextFunction): Promise<any> => {
    // Signed-in owners are served by the fuller handler further down (with the
    // deadline). This one is what contributors see through an invite link.
    if (req.headers.authorization) return next();

    const { projectId } = req.params;

    if (!projectId || typeof projectId !== "string") {
      return res.status(400).json({ message: "Invalid projectId" });
    }

    try {
      const project = await prisma.loginUser.findUnique({
        where: { id: projectId },
        select: {
          id: true,
          projectName: true,
          bookName: true,
          createdAt: true,
          eventType: true,
          eventDescription: true,
          imageKey: true,
          uploadUrl: true,
        },
      });

      if (!project) {
        return res.status(404).json({ message: "Project not found" });
      }

      return res.status(200).json({ project });
    } catch (error) {
      console.error("Error fetching user projects:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

app.post(
  "/api/users/:projectId/upload-cover",
  authMiddleware,
  express.raw({
    type: (req) => req.headers["content-type"]?.startsWith("image/") ?? false,
    limit: "12mb",
  }),
  async (req: AuthRequest, res: Response): Promise<any> => {
    const { projectId } = req.params;
    const body = req.body;

    if (!projectId || typeof projectId !== "string") {
      return res.status(400).json({ error: "Invalid projectId" });
    }
    if (!Buffer.isBuffer(body) || body.length === 0) {
      return res.status(400).json({ error: "Missing image data" });
    }

    const photo = sniffPhoto(body);
    if (!photo) {
      return res.status(415).json({ error: "That file is not a supported image" });
    }
    const key = `${uuidv4()}.${photo.ext}`;
    const uploadUrl = publicImageUrlForKey(key);

    try {
      const project = await prisma.loginUser.findUnique({
        where: { id: projectId },
        select: { id: true, userId: true },
      });

      if (!project) {
        return res.status(404).json({ error: "Project not found" });
      }
      if (project.userId !== req.userId) {
        return res.status(403).json({ error: "Not allowed to update this project" });
      }

      await putObject(key, body, photo.contentType);

      const updatedProject = await prisma.loginUser.update({
        where: { id: projectId },
        data: { imageKey: key, uploadUrl },
      });

      return res.status(200).json({
        message: "Image uploaded successfully",
        key,
        uploadUrl,
        project: updatedProject,
      });
    } catch (error) {
      console.error("Failed to upload cover image:", error);
      return res.status(500).json({ error: "Upload failed" });
    }
  }
);

app.patch(
  "/api/users/:projectId/upload-image",
  ownerOnly, async (req: Request, res: Response): Promise<any> => {
    const { projectId } = req.params;
    const { imageKey, uploadUrl } = req.body;
    if (!imageKey || !uploadUrl) {
      return res.status(400).json({ error: "Missing imageKey or uploadUrl" });
    }

    try {
      const updatedProject = await prisma.loginUser.update({
        where: { id: projectId },
        data: {
          imageKey,
          uploadUrl,
        },
      });
      res.json({
        message: "Image updated successfully",
        project: updatedProject,
      });
    } catch (error) {
      console.error("Failed to update image info:", error);
      res.status(500).json({ error: "Server error" });
    }
  }
);

app.post(
  "/api/user-information",
  async (req: Request, res: Response): Promise<any> => {
    const { firstName, lastName, email } = req.body;
    if (!firstName || !lastName || !email) {
      res.status(400).json({ message: "All fields are required" });
    }
    const user = await prisma.userInformation.create({
      data: {
        first_name: firstName,
        last_name: lastName,
        email,
      },
    });
    return res.status(200).send({
      message: "User information filled successfully",
    });
  }
);

app.post("/api/save-contribution", async (req, res): Promise<any> => {
  try {
    const { projectId, signature, pages, fillYourDetailsId } = req.body;

    if (!projectId || !signature || !pages) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    if (fillYourDetailsId) {
      const fillYourDetails = await prisma.fillYourDetails.findUnique({
        where: { id: fillYourDetailsId },
      });
      if (!fillYourDetails || fillYourDetails.projectId !== projectId) {
        return res
          .status(400)
          .json({ error: "FillYourDetails record not found" });
      }
    }

    for (const page of pages) {
      if (page.layoutId < 0) {
        return res.status(400).json({ error: "Invalid layoutId" });
      }
      if (
        !Array.isArray(page.images) ||
        page.images.some(
          (img: unknown) => img !== null && typeof img !== "string"
        )
      ) {
        return res.status(400).json({ error: "Invalid images array" });
      }
    }

    const project = await prisma.loginUser.findUnique({
      where: { id: projectId },
      select: { id: true },
    });
    if (!project) {
      return res.status(404).json({
        error:
          "Project not found. This invite link may be outdated—ask the book owner for a new link or create a project first.",
      });
    }

    const contribution = await prisma.contribution.create({
      data: {
        projectId,
        signature,
        fillYourDetailsId, // Optional, may be null
        pages: {
          create: pages.map(
            (page: {
              guid: string;
              layoutId: string;
              images: string[];
              message: string;
              components: {
                type: string;
                position?: any;
                size: any;
                styles?: any;
                editor?: any;
                value: string;
                image_url: string;
                original?: any;
              }[];
            }) => ({
              guid: page.guid,
              layoutId: page.layoutId,
              images: page.images.map(stripQueryParams),
              message: page.message,
              components: {
                create: page.components.map((component) => {
                  const cleanedImageUrl = component.image_url
                    ? stripQueryParams(component.image_url)
                    : component.image_url;
                  return {
                    type: component.type,
                    position: component.position || null,
                    size: component.size,
                    styles: component.styles || null,
                    editor: component.editor || null,
                    value: component.value,
                    imageUrl: cleanedImageUrl,
                    original: component.original || null,
                  };
                }),
              },
            })
          ),
        },
      },
    });

    res.status(200).json({
      message: "Contribution saved successfully",
      contributionId: contribution.id,
    });
  } catch (error) {
    console.error("Error saving contribution:", error);
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2003"
    ) {
      return res.status(404).json({
        error:
          "Project not found. This invite link may be outdated—ask the book owner for a new link.",
      });
    }
    res.status(500).json({ error: "Failed to save contribution" });
  }
});

app.post(
  "/api/submit-information",
  async (req: Request, res: Response): Promise<any> => {
    const {
      firstName,
      lastName,
      email,
      relationship,
      excludeOnline,
      notifyMe,
      projectId,
    } = req.body;

    if (!firstName || !lastName || !email || !relationship) {
      return res.status(400).json({ message: "All fields are required" });
    }

    try {
      const user = await prisma.fillYourDetails.create({
        data: {
          first_name: firstName,
          last_name: lastName,
          email,
          relationship,
          ExcludeFromOnlineVersion: excludeOnline,
          ExcludeFromPromotion: notifyMe,
          projectId,
        },
      });

      return res.status(200).json({
        message: "User information saved successfully",
        user,
      });
    } catch (error) {
      console.error("Error saving user information:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  }
);

app.get("/contributions/count/:projectId", ownerOnly, async (req: Request, res: Response) => {
  const { projectId } = req.params;

  try {
    const count = await prisma.contribution.count({
      where: { projectId },
    });
    res.json({ projectId, count });
  } catch (error) {
    console.error("Error getting contribution count:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.get(
  "/api/deadline/:projectId",
  ownerOnly, async (req: Request, res: Response): Promise<any> => {
    const { projectId } = req.params;

    if (!projectId || typeof projectId !== "string") {
      return res.status(400).json({ message: "Invalid projectId" });
    }

    try {
      const deadline = await prisma.contributionDeadlines.findFirst({
        where: {
          projectId,
          deadline_enabled: true,
        },
        select: {
          actual_deadline: true,
          calculate_date: true,
          deadline_enabled: true,
        },
      });

      if (!deadline) {
        return res
          .status(404)
          .json({ message: "No active deadline found for this project" });
      }

      const deadlineDate = deadline.actual_deadline ?? deadline.calculate_date;

      return res.status(200).json({
        deadline: deadlineDate ? deadlineDate.toISOString() : null,
        deadline_enabled: deadline.deadline_enabled,
      });
    } catch (error) {
      console.error("Error fetching deadline:", error);
      return res.status(500).json({ message: "Internal Server Error" });
    }
  }
);

app.get(
  "/api/lastcontribution/:projectId",
  ownerOnly, async (req: Request, res: Response): Promise<any> => {
    const { projectId } = req.params;

    if (!projectId || typeof projectId !== "string") {
      return res.status(400).json({ message: "Invalid projectId" });
    }

    try {
      const lastContribution = await prisma.contribution.findFirst({
        where: { projectId },
        orderBy: { createdAt: "desc" },
        take: 1,
      });

      if (!lastContribution) {
        return res.status(404).json({ message: "No contributions found" });
      }

      return res.status(200).json({
        lastContributionDate: lastContribution.createdAt.toISOString(),
      });
    } catch (error) {
      console.error("Error fetching last contribution:", error);
      return res.status(500).json({ message: "Internal Server Error" });
    }
  }
);

app.post(
  "/api/feedback",
  authMiddleware,
  async (req: Request, res: Response): Promise<any> => {
    const { projectId, content }: { projectId: string; content: string } =
      req.body;

    if (
      !projectId ||
      !content ||
      typeof projectId !== "string" ||
      typeof content !== "string"
    ) {
      return res.status(400).json({ message: "Invalid projectId or content" });
    }
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    if (!(await ownsProject(prisma, projectId, userId))) {
      return res.status(404).json({ message: "Project not found or unauthorized" });
    }
    try {
      const feedback = await prisma.feedback.create({
        data: {
          userId,
          projectId,
          content,
        },
      });
      return res
        .status(201)
        .json({ message: "Feedback submitted successfully", feedback });
    } catch (error) {
      console.error("Error saving feedback:", error);
      return res.status(500).json({ message: "Internal Server Error" });
    }
  }
);

app.get(
  "/api/project-status/:projectId",
  ownerOnly, async (req: Request, res: Response): Promise<any> => {
    const { projectId } = req.params;

    if (!projectId || typeof projectId !== "string") {
      return res.status(400).json({ message: "Invalid projectId" });
    }

    try {
      const order = await prisma.order.findFirst({
        where: { projectId },
      });

      const status = order ? "printing" : "gathering";

      return res.status(200).json({ status });
    } catch (error) {
      console.error("Error fetching project status:", error);
      return res.status(500).json({ message: "Internal Server Error" });
    }
  }
);

app.get(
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

app.get(
  "/api/contributions/:projectId",
  ownerOnly, async (req: Request, res: Response): Promise<any> => {
    const { projectId } = req.params;

    if (!projectId || typeof projectId !== "string") {
      return res.status(400).json({ message: "Invalid projectId" });
    }

    try {
      const contributions = await prisma.contribution.findMany({
        where: { projectId },
        include: {
          pages: {
            include: {
              components: {
                select: {
                  type: true,
                  imageUrl: true,
                  value: true,
                },
              },
            },
          },
          fillYourDetails: {
            select: {
              first_name: true,
              last_name: true,
              email: true,
              relationship: true,
              ExcludeFromOnlineVersion: true,
              ExcludeFromPromotion: true,
            },
          },
        },
      });

      if (!contributions) {
        return res.status(404).json({ message: "Contributions not found" });
      }

      return res.status(200).json({
        totalContributions: contributions.length,
        contributions,
      });
    } catch (error) {
      console.error("Error fetching contributions:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

app.post(
  "/api/layouts",
  authMiddleware,
  async (req: Request, res: Response): Promise<any> => {
    const { projectId, layouts } = req.body;
    const userId = req.userId;

    if (!projectId || !userId || !Array.isArray(layouts)) {
      return res
        .status(400)
        .json({ error: "Missing projectId, userId, or invalid layouts" });
    }

    try {
      const project = await prisma.loginUser.findFirst({
        where: { id: projectId, userId },
      });

      if (!project) {
        return res
          .status(404)
          .json({ error: "Project not found or unauthorized" });
      }

      await prisma.$transaction(async (tx) => {
        await tx.layout.deleteMany({
          where: { projectId },
        });

        if (layouts.length === 0) {
          return;
        }

        await tx.layout.createMany({
          data: layouts.map((layout) => ({
            id: uuidv4(),
            projectId,
            userId,
            pageType: layout.pageType,
            isPreview: layout.isPreview,
            section: layout.section ?? null,
            config: layout.config,
          })),
        });
      });

      res.status(201).json({
        message: "Layouts saved successfully",
        count: layouts.length,
      });
    } catch (error) {
      console.error("Error saving layouts:", error);
      res.status(500).json({ error: "Failed to save layouts" });
    }
  }
);
app.get(
  "/api/layouts/:projectId",
  ownerOnly, async (req: Request, res: Response): Promise<void> => {
    const { projectId } = req.params;

    if (!projectId || typeof projectId !== "string") {
      res.status(400).json({ error: "Missing or invalid projectId" });
      return;
    }

    try {
      // Verify project exists and belongs to user
      const project = await prisma.loginUser.findFirst({
        where: { id: projectId },
      });

      if (!project) {
        res.status(404).json({ error: "Project not found or unauthorized" });
        return;
      }

      // Fetch the first front cover layout
      const frontCover = await prisma.layout.findFirst({
        where: {
          projectId,
          pageType: "front_cover",
          isPreview: true,
        },
      });

      if (!frontCover) {
        res.status(200).json(null); // Return null instead of empty array
      } else {
        res.status(200).json(frontCover);
      }
    } catch (error) {
      console.error("Error fetching front cover:", error);
      res.status(500).json({ error: "Failed to fetch front cover" });
    }
  }
);
// Updated /api/preview/:projectId to return JSON
app.get(
  "/api/preview/:projectId",
  ownerOnly, async (req: Request, res: Response): Promise<any> => {
    const { projectId } = req.params;
    if (!projectId || typeof projectId !== "string") {
      return res
        .status(400)
        .json({ message: "Invalid projectId or unauthorized" });
    }

    try {
      const project = await prisma.loginUser.findUnique({
        where: { id: projectId },
        select: { projectName: true },
      });
      if (!project) {
        return res
          .status(404)
          .json({ message: "Project not found or unauthorized" });
      }

      const contributionsData = await prisma.contribution.findMany({
        where: { projectId },
        include: {
          pages: {
            include: {
              components: {
                select: {
                  type: true,
                  imageUrl: true,
                  value: true,
                  position: true, // Include position
                  size: true, // Include size
                  styles: true, // Include styles
                },
              },
            },
          },
          fillYourDetails: {
            select: {
              first_name: true,
              last_name: true,
              email: true,
              relationship: true,
              ExcludeFromOnlineVersion: true,
              ExcludeFromPromotion: true,
            },
          },
        },
      });

      const pages = await Promise.all(
        contributionsData.map(async (contrib) => {
          const contributorName =
            contributorNameOf(contrib);
          const excludedFromBook = false;

          if (excludedFromBook) return [];

          return await Promise.all(
            contrib.pages.map(async (page) => {
              const components = await Promise.all(
                page.components.map(async (comp) => {
                  if (comp.type === "photo" && comp.imageUrl) {
                    const cleanedImageUrl = stripQueryParams(comp.imageUrl);
                    try {
                      const keyMatch =
                        cleanedImageUrl.match(/memorylane\/(.+)$/);
                      const key = keyMatch ? keyMatch[1] : cleanedImageUrl;
                      const command = new GetObjectCommand({
                        Bucket: process.env.R2_BUCKET_NAME!,
                        Key: key,
                      });
                      const signedUrl = await getSignedUrl(s3, command, {
                        expiresIn: 3600,
                      });
                      return { ...comp, imageUrl: signedUrl };
                    } catch (error) {
                      console.error(
                        "Error generating signed URL for",
                        cleanedImageUrl,
                        ":",
                        error
                      );
                      return { ...comp, imageUrl: "" };
                    }
                  }
                  return comp;
                })
              );

              return {
                contributorName,
                components, // Return full components array with position, size, styles
              };
            })
          );
        })
      );

      // Flatten the pages array
      const flattenedPages = pages.flat();

      res.status(200).json({
        projectName: project.projectName,
        pages: flattenedPages,
      });
    } catch (error) {
      console.error("Error generating preview:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// Updated /api/pdf/:projectId
app.get(
  "/api/pdf/:projectId",
  ownerOnly, async (req: Request, res: Response): Promise<any> => {
    const { projectId } = req.params;
    if (!projectId || typeof projectId !== "string") {
      return res
        .status(400)
        .json({ message: "Invalid projectId or unauthorized" });
    }

    try {
      const payment = await prisma.payment.findFirst({
        where: { project_id: projectId, userId: req.userId, verified: true },
        select: { id: true },
      });
      if (!payment) {
        return res.status(402).json({ message: "Payment is required to download this book" });
      }
      if (!process.env.DOCRAPTER_API_KEY) {
        console.error("DOCRAPTER_API_KEY is not set");
        return res.status(500).json({ error: "PDF generation is not configured" });
      }

      const project = await prisma.loginUser.findUnique({
        where: { id: projectId },
        select: { projectName: true },
      });
      if (!project) {
        return res
          .status(404)
          .json({ message: "Project not found or unauthorized" });
      }

      // Fetch front cover layout
      const frontCover = await prisma.layout.findFirst({
        where: {
          projectId,
          pageType: "front_cover",
          isPreview: true,
        },
      });

      // Generate signed URL for front cover image (if exists)
      let frontCoverImageUrl = "";
      if (
        frontCover?.config &&
        typeof frontCover.config === "object" &&
        "imageKey" in frontCover.config
      ) {
        const cleanedImageUrl = stripQueryParams(
          frontCover.config.imageKey as string
        );
        try {
          const keyMatch = cleanedImageUrl.match(/memorylane\/(.+)$/);
          const key = keyMatch ? keyMatch[1] : cleanedImageUrl;
          const command = new GetObjectCommand({
            Bucket: process.env.R2_BUCKET_NAME!,
            Key: key,
          });
          frontCoverImageUrl = await getSignedUrl(s3, command, {
            expiresIn: 3600,
          });
        } catch (error) {
          console.error("Error generating signed URL for front cover:", error);
          frontCoverImageUrl =
            "https://via.placeholder.com/300x200?text=Image+Not+Found";
        }
      }

      const contributionsData = await prisma.contribution.findMany({
        where: { projectId },
        include: {
          pages: {
            include: {
              components: {
                select: {
                  type: true,
                  imageUrl: true,
                  value: true,
                  size: true, // Include size
                  position: true, // Include position
                  styles: true, // Include styles
                },
              },
            },
          },
          fillYourDetails: {
            select: {
              first_name: true,
              last_name: true,
            },
          },
        },
      });

      //console.log('Contributions Data for PDF:', JSON.stringify(contributionsData, null, 2));

      const contributions = await Promise.all(
        contributionsData.map(async (contrib) => {
          const pages = await Promise.all(
            contrib.pages.map(async (page) => {
              const components = await Promise.all(
                page.components.map(async (comp) => {
                  if (comp.type === "photo" && comp.imageUrl) {
                    const cleanedImageUrl = stripQueryParams(comp.imageUrl);
                    try {
                      const keyMatch =
                        cleanedImageUrl.match(/memorylane\/(.+)$/);
                      const key = keyMatch ? keyMatch[1] : cleanedImageUrl;
                      const command = new GetObjectCommand({
                        Bucket: process.env.R2_BUCKET_NAME!,
                        Key: key,
                      });
                      const signedUrl = await getSignedUrl(s3, command, {
                        expiresIn: 3600,
                      });
                      return { ...comp, imageUrl: signedUrl };
                    } catch (error) {
                      console.error(
                        "Error generating signed URL for",
                        cleanedImageUrl,
                        ":",
                        error
                      );
                      return { ...comp, imageUrl: "" };
                    }
                  }
                  return comp;
                })
              );
              return { ...page, components };
            })
          );
          return {
            id: contrib.id,
            contributorName: contributorNameOf(contrib),
            excludedFromBook: false,
            pages,
          };
        })
      );

      const html = generateBookHtml({
        projectName: project.projectName,
        contributions,
        frontCover: frontCover
          ? {
              title: (frontCover.config as any)?.title || "No Title",
              imageUrl: frontCoverImageUrl,
              description: (frontCover.config as any)?.description || "",
              titleStyle: (frontCover.config as any)?.titleStyle || {},
              imageStyle: (frontCover.config as any)?.imageStyle || {},
              descriptionStyle:
                (frontCover.config as any)?.descriptionStyle || {},
              containerStyle: (frontCover.config as any)?.containerStyle || {},
              hoverEffects: (frontCover.config as any)?.hoverEffects || {},
            }
          : null,
      });

      const docRaptorRequest = {
          user_credentials: process.env.DOCRAPTER_API_KEY,
          doc: {
            document_content: html,
            type: "pdf",
            test: process.env.NODE_ENV !== "production",
            prince_options: {
              media: "print",
              baseurl:
                process.env.R2_ENDPOINT ||
                "https://memorylane.db134517dd79f4a26d091b4dcda7e499.r2.cloudflarestorage.com",
            },
          },
      };

      const response = await axios.post(
        "https://api.docraptor.com/docs",
        docRaptorRequest,
        { responseType: "arraybuffer", validateStatus: () => true }
      );
      if (response.status !== 200) {
        console.error("DocRaptor error:", Buffer.from(response.data).toString());
        return res
          .status(response.status)
          .json({ error: "DocRaptor API error" });
      }

      res.set({
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="book.pdf"',
      });
      res.send(Buffer.from(response.data));
    } catch (error) {
      console.error("Error generating PDF:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

// app.post('/api/create-checkout-session', async (req: Request, res: Response): Promise<any> => {
//   try {
//     const session = await stripe.checkout.sessions.create({
//       payment_method_types: ['card'],
//       line_items: [
//         {
//           price_data: {
//             currency: 'usd',
//             product_data: {
//               name: 'Book',
//             },
//             unit_amount: 2500, // $25.00
//           },
//           quantity: 1,
//         },
//       ],
//       mode: 'payment',
//       success_url: `${req.headers.origin}/success`,
//       cancel_url: `${req.headers.origin}/cancel`,
//     });

//     res.status(200).json({ id: session.id });
//   } catch (err) {
//     res.status(500).json({ message : 'Error creating checkout',error : err });
//   }
// })

app.get(
  "/api/user-projects/:projectId",
  authMiddleware,
  async (req: Request, res: Response): Promise<any> => {
    const { projectId } = req.params;
    const userId = req.userId;
    //console.log('Fetching project for user:', userId, 'Project ID:', projectId);
    if (!projectId || typeof projectId !== "string") {
      return res.status(400).json({ message: "Invalid projectId" });
    }

    if (!userId) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    try {
      const project = await prisma.loginUser.findFirst({
        where: {
          id: projectId,
          userId, // Ensure project belongs to authenticated user
        },
        select: {
          projectName: true,
          imageKey: true,
          eventDescription: true,
          deadlines: {
            where: {
              deadline_enabled: true, // Fetch only enabled deadlines
            },
            orderBy: {
              updatedAt: "desc", // Get the most recent deadline
            },
            take: 1, // Limit to one deadline
            select: {
              actual_deadline: true,
              calculate_date: true,
              deadline_enabled: true,
            },
          },
        },
      });

      if (!project) {
        return res
          .status(404)
          .json({ message: "Project not found or unauthorized" });
      }

      // Determine deadlineDate (prefer actual_deadline, fallback to calculate_date)
      const deadline =
        project.deadlines.length > 0
          ? project.deadlines[0].actual_deadline ??
            project.deadlines[0].calculate_date
          : null;

      return res.status(200).json({
        project: {
          projectName: project.projectName,
          imageKey: project.imageKey,
          eventDescription: project.eventDescription || "",
          deadlineDate: deadline ? deadline.toISOString() : null,
        },
      });
    } catch (error) {
      console.error("Error fetching project:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

app.patch(
  "/api/user-projects/:projectId",
  authMiddleware,
  async (req: Request, res: Response): Promise<any> => {
    const { projectId } = req.params;
    const { deadlineDate } = req.body;
    const userId = req.userId;

    if (!projectId || typeof projectId !== "string") {
      return res.status(400).json({ message: "Invalid projectId" });
    }

    if (!userId) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    if (!deadlineDate || typeof deadlineDate !== "string") {
      return res
        .status(400)
        .json({ message: "Invalid or missing deadlineDate" });
    }

    const parsedDate = new Date(deadlineDate);
    if (isNaN(parsedDate.getTime())) {
      return res.status(400).json({ message: "Invalid deadlineDate format" });
    }

    // Ensure deadline is in the future
    const now = new Date();
    now.setHours(0, 0, 0, 0); // Normalize to midnight
    if (parsedDate < now) {
      return res
        .status(400)
        .json({ message: "deadlineDate must be in the future" });
    }

    try {
      // Verify project exists and belongs to the user
      const project = await prisma.loginUser.findFirst({
        where: {
          id: projectId,
          userId,
        },
        select: {
          projectName: true,
          imageKey: true,
        },
      });

      if (!project) {
        return res
          .status(404)
          .json({ message: "Project not found or unauthorized" });
      }

      // Check if a deadline record exists
      const existingDeadline = await prisma.contributionDeadlines.findFirst({
        where: {
          projectId,
          deadline_enabled: true,
        },
      });

      if (!existingDeadline) {
        // Create a new deadline record
        await prisma.contributionDeadlines.create({
          data: {
            id: uuidv4(),
            projectId,
            actual_deadline: parsedDate,
            deadline_enabled: true,
          },
        });
      } else {
        // Update existing deadline
        await prisma.contributionDeadlines.update({
          where: { id: existingDeadline.id },
          data: {
            actual_deadline: parsedDate,
            updatedAt: new Date(), // Explicitly update timestamp
          },
        });
      }

      // Fetch updated project to return consistent response
      const updatedProject = await prisma.loginUser.findFirst({
        where: { id: projectId },
        select: {
          projectName: true,
          imageKey: true,
          deadlines: {
            where: { deadline_enabled: true },
            orderBy: { updatedAt: "desc" },
            take: 1,
            select: {
              actual_deadline: true,
              calculate_date: true,
            },
          },
        },
      });

      const deadline =
        (updatedProject?.deadlines?.length ?? 0) > 0
          ? updatedProject?.deadlines?.[0]?.actual_deadline ??
            updatedProject?.deadlines?.[0]?.calculate_date
          : null;

      return res.status(200).json({
        project: {
          projectName: updatedProject?.projectName,
          imageKey: updatedProject?.imageKey,
          deadlineDate: deadline ? deadline.toISOString() : null,
        },
      });
    } catch (error) {
      console.error("Error updating project deadline:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
);
// DELETE /api/user-projects/:projectId
app.delete(
  "/api/user-projects/:projectId",
  authMiddleware,
  async (req: Request, res: Response): Promise<any> => {
    const { projectId } = req.params;
    const userId = req.userId;

    // Validate projectId
    if (!projectId || typeof projectId !== "string") {
      return res.status(400).json({ message: "Invalid projectId" });
    }

    // Validate userId
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const transaction = await prisma.$transaction(async (prisma) => {
      // Verify project exists and belongs to the user
      const project = await prisma.loginUser.findFirst({
        where: {
          id: projectId,
          userId,
        },
        select: {
          id: true, // Only need ID to confirm existence
        },
      });

      if (!project) {
        throw new Error("Project not found or unauthorized");
      }

      // Delete related PrintJob records
      await prisma.printJob.deleteMany({
        where: {
          projectId,
        },
      });

      // Delete related Order records
      await prisma.order.deleteMany({
        where: {
          projectId,
        },
      });

      // Delete related Contribution records (cascades to Page and Component due to onDelete: Cascade)
      await prisma.contribution.deleteMany({
        where: {
          projectId,
        },
      });

      // Delete related ContributionDeadlines records
      await prisma.contributionDeadlines.deleteMany({
        where: {
          projectId,
        },
      });

      // Delete related Layout records
      await prisma.layout.deleteMany({
        where: {
          projectId,
        },
      });

      // Delete the project
      await prisma.loginUser.delete({
        where: {
          id: projectId,
        },
      });
    });

    try {
      await transaction;
      // Return 204 No Content for successful deletion
      return res.status(204).send();
    } catch (error: any) {
      console.error("Error deleting project:", error);
      if (error.message === "Project not found or unauthorized") {
        return res
          .status(404)
          .json({ message: "Project not found or unauthorized" });
      }
      return res.status(500).json({ error: "Internal server error" });
    }
  }
);

app.patch(
  "/api/update-contribution/:contributionId",
  async (req: Request, res: Response): Promise<any> => {
    try {
      const { contributionId } = req.params;
      const { fillYourDetailsId } = req.body;

      if (!contributionId || !fillYourDetailsId) {
        return res
          .status(400)
          .json({ error: "Missing contributionId or fillYourDetailsId" });
      }

      // Validate Contribution exists
      const contribution = await prisma.contribution.findUnique({
        where: { id: contributionId },
      });
      if (!contribution) {
        return res.status(404).json({ error: "Contribution not found" });
      }

      // Prevent updating if fillYourDetailsId is already set
      if (contribution.fillYourDetailsId) {
        return res
          .status(400)
          .json({ error: "Contribution already linked to FillYourDetails" });
      }
      // Validate FillYourDetails exists
      const fillYourDetails = await prisma.fillYourDetails.findUnique({
        where: { id: fillYourDetailsId },
      });
      if (!fillYourDetails) {
        return res
          .status(400)
          .json({ error: "FillYourDetails record not found" });
      }
      if (fillYourDetails.projectId !== contribution.projectId) {
        return res.status(400).json({ error: "Details belong to another book" });
      }

      // Update Contribution with fillYourDetailsId
      const updatedContribution = await prisma.contribution.update({
        where: { id: contributionId },
        data: {
          fillYourDetails: {
            connect: { id: fillYourDetailsId },
          },
        },
      });

      res.status(200).json({
        message: "Contribution updated successfully",
        contributionId: updatedContribution.id,
      });
    } catch (error) {
      console.error("Error updating contribution:", error);
      res.status(500).json({ error: "Failed to update contribution" });
    }
  }
);

app.post(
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

app.post(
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

app.post(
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

app.get("/api/order", authMiddleware, async (req: Request, res: Response): Promise<any> => {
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

app.post(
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
      // Step 4: Authenticate with Lulu API
      const base64LuluKey = `${process.env.LULU_BASE_ENCODED_KEY}`;
      const luluTokenResponse = await axios.post(
        "https://api.sandbox.lulu.com/auth/realms/glasstree/protocol/openid-connect/token",
        new URLSearchParams({ grant_type: "client_credentials" }),
        {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: base64LuluKey,
          },
        }
      );
      const luluAccessToken = luluTokenResponse.data.access_token;
      //console.log('Lulu Access Token:', luluAccessToken);
      // Step 5: Upload PDF to Lulu
      const formData = new FormData();
      formData.append(
        "file",
        new Blob([Buffer.from(pdfResponse.data)]),
        `book-${projectId}.pdf`
      );

      const uploadResponse = await axios.post(
        "https://api.lulu.com/files/",
        formData,
        {
          headers: {
            Authorization: `Bearer ${luluAccessToken}`,
            "Content-Type": "multipart/form-data",
          },
        }
      );
      //console.log('File Upload Response:', uploadResponse.data);
      const fileId = uploadResponse.data.id;
      //console.log('File uploaded to Lulu:', fileId);
      // Step 6: Create print job
      const printJobResponse = await axios.post(
        "https://api.lulu.com/print-jobs/",
        {
          line_items: [
            {
              page_count: project.totalPages || 100, // Use totalPages or fallback
              product: "PAPERBACK_60X90_40", // 6x9 paperback, adjust as needed
              file: fileId,
            },
          ],
          shipping_address: {
            name: shipping_address?.name || "Customer Name",
            street_line_1: shipping_address?.line1 || "123 Main St",
            city: shipping_address?.city || "Anytown",
            state_code: shipping_address?.state || "NY",
            country_code: shipping_address?.country || "US",
            postal_code: shipping_address?.postal_code || "12345",
          },
          shipping_level: "EXPRESS", // Adjust as needed
        },
        {
          headers: {
            Authorization: `Bearer ${luluAccessToken}`,
            "Content-Type": "application/json",
          },
        }
      );
      // Step 7: Store print job in PrintJob model
      const printJob = await prisma.printJob.create({
        data: {
          lulu_job_id: String(printJobResponse.data.id),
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

app.get(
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

const resend = new Resend(process.env.RESEND_API_KEY);

// Nothing from the request reaches the email: it can only go to the address a
// contributor saved, naming the book they contributed to.
app.post("/api/email/contribution", async (req: Request, res: Response): Promise<any> => {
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
      react: EmailTemplate({ projectName }),
    });

    if (error) return res.status(500).json({ error });

    return res.status(200).json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Could not submit contribution" });
  }
});


// 360° Immersive Memory Spaces
app.use(createSpacesRouter(prisma));
app.use(createBoothRouter(prisma));
app.use(createPhotoSortRouter(prisma));
app.use(createWritingRouter(prisma));

// Health check endpoint
app.get("/api/health", (req: Request, res: Response) => {
  res.status(200).json({ status: "ok" });
});

// Listening to the server
app.listen(PORT, () => {
  console.log(`Server is running on ${PORT}`);
  if (useLocalFileStorage()) {
    console.log(
      `Local object storage: serving uploads from ${path.join(process.cwd(), "uploads")}`
    );
  }
});
