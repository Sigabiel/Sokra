-- AlterTable
ALTER TABLE "Concept" ADD COLUMN "mergedIntoId" TEXT;

-- CreateTable
CREATE TABLE "ConceptMatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conceptAId" TEXT NOT NULL,
    "conceptBId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reversed" BOOLEAN NOT NULL DEFAULT false,
    "confidence" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    "deviceId" TEXT NOT NULL,
    CONSTRAINT "ConceptMatch_conceptAId_fkey" FOREIGN KEY ("conceptAId") REFERENCES "Concept" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ConceptMatch_conceptBId_fkey" FOREIGN KEY ("conceptBId") REFERENCES "Concept" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ConceptMatch_conceptAId_conceptBId_key" ON "ConceptMatch"("conceptAId", "conceptBId");
