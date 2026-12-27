// Must stay first: other modules read the environment as they load.
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { createApp } from "./app";
import { localUploadDir, useLocalFileStorage } from "./storage";

const PORT = process.env.PORT;

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled Rejection:", reason);
});

createApp(new PrismaClient()).listen(PORT, () => {
  console.log(`Server is running on ${PORT}`);
  if (useLocalFileStorage()) {
    console.log(`Local object storage: serving uploads from ${localUploadDir()}`);
  }
});
