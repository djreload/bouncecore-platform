CREATE TABLE "RpsMatch" (
  "id" TEXT NOT NULL,
  "roomId" TEXT NOT NULL,
  "challengerId" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "challengerDisplayName" TEXT NOT NULL,
  "targetDisplayName" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "state" JSONB NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  "endedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RpsMatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RpsMatch_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "ChatRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RpsMatch_challengerId_fkey" FOREIGN KEY ("challengerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RpsMatch_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "RpsMatch_challengerId_status_idx" ON "RpsMatch"("challengerId", "status");
CREATE INDEX "RpsMatch_targetId_status_idx" ON "RpsMatch"("targetId", "status");
CREATE INDEX "RpsMatch_status_expiresAt_idx" ON "RpsMatch"("status", "expiresAt");
CREATE INDEX "RpsMatch_roomId_createdAt_idx" ON "RpsMatch"("roomId", "createdAt");
