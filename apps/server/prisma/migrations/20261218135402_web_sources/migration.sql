-- AlterTable
ALTER TABLE "Document" ADD COLUMN "fetchedAt" DATETIME;
ALTER TABLE "Document" ADD COLUMN "site" TEXT;
ALTER TABLE "Document" ADD COLUMN "trust" TEXT;
ALTER TABLE "Document" ADD COLUMN "url" TEXT;
