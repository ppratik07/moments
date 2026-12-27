-- AlterTable
ALTER TABLE "LoginUser" ADD COLUMN     "boothToken" TEXT;

-- AlterTable
ALTER TABLE "Contribution" ADD COLUMN     "fromBooth" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "LoginUser_boothToken_key" ON "LoginUser"("boothToken");

-- CreateIndex
CREATE INDEX "Contribution_projectId_createdAt_idx" ON "Contribution"("projectId", "createdAt");
