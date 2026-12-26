-- CreateTable
CREATE TABLE "MemorySpace" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "projectId" TEXT,
    "panoramaAssetId" TEXT,
    "thumbnailAssetId" TEXT,
    "initialYaw" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "initialPitch" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shareToken" TEXT,
    "sharePasswordHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemorySpace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaceAsset" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpaceAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Hotspot" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "yaw" DOUBLE PRECISION NOT NULL,
    "pitch" DOUBLE PRECISION NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "assetId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Hotspot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpaceSession" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "isOwner" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpaceSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MemorySpace_shareToken_key" ON "MemorySpace"("shareToken");

-- CreateIndex
CREATE INDEX "MemorySpace_userId_idx" ON "MemorySpace"("userId");

-- CreateIndex
CREATE INDEX "SpaceAsset_spaceId_idx" ON "SpaceAsset"("spaceId");

-- CreateIndex
CREATE INDEX "Hotspot_spaceId_idx" ON "Hotspot"("spaceId");

-- CreateIndex
CREATE INDEX "SpaceSession_spaceId_idx" ON "SpaceSession"("spaceId");

-- CreateIndex
CREATE INDEX "SpaceSession_expiresAt_idx" ON "SpaceSession"("expiresAt");

-- AddForeignKey
ALTER TABLE "MemorySpace" ADD CONSTRAINT "MemorySpace_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "LoginUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaceAsset" ADD CONSTRAINT "SpaceAsset_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "MemorySpace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hotspot" ADD CONSTRAINT "Hotspot_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "MemorySpace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hotspot" ADD CONSTRAINT "Hotspot_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "SpaceAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaceSession" ADD CONSTRAINT "SpaceSession_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "MemorySpace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

