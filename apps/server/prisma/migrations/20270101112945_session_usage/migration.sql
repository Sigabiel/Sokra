-- AlterTable
ALTER TABLE "UsageLog" ADD COLUMN "sessionId" TEXT;

-- CreateIndex
CREATE INDEX "UsageLog_sessionId_idx" ON "UsageLog"("sessionId");
