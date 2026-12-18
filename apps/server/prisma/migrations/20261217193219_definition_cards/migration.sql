-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Card" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "status" TEXT NOT NULL DEFAULT 'active',
    "kind" TEXT NOT NULL DEFAULT 'question',
    "moduleId" TEXT,
    "conceptId" TEXT,
    "conceptContextId" TEXT,
    "sessionId" TEXT,
    "sourceSectionId" TEXT,
    "front" TEXT NOT NULL,
    "back" TEXT NOT NULL,
    "tags" JSONB NOT NULL DEFAULT [],
    "lang" TEXT NOT NULL,
    "retiredAt" DATETIME,
    "scheduleResetAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    "deviceId" TEXT NOT NULL,
    CONSTRAINT "Card_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "Module" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Card_conceptId_fkey" FOREIGN KEY ("conceptId") REFERENCES "Concept" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Card_conceptContextId_fkey" FOREIGN KEY ("conceptContextId") REFERENCES "ConceptContext" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Card_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Card" ("back", "conceptContextId", "conceptId", "createdAt", "deletedAt", "deviceId", "front", "id", "lang", "moduleId", "retiredAt", "scheduleResetAt", "sessionId", "sourceSectionId", "status", "tags", "updatedAt") SELECT "back", "conceptContextId", "conceptId", "createdAt", "deletedAt", "deviceId", "front", "id", "lang", "moduleId", "retiredAt", "scheduleResetAt", "sessionId", "sourceSectionId", "status", "tags", "updatedAt" FROM "Card";
DROP TABLE "Card";
ALTER TABLE "new_Card" RENAME TO "Card";
CREATE INDEX "Card_moduleId_status_idx" ON "Card"("moduleId", "status");
CREATE INDEX "Card_moduleId_conceptId_kind_idx" ON "Card"("moduleId", "conceptId", "kind");
CREATE INDEX "Card_sessionId_idx" ON "Card"("sessionId");
CREATE INDEX "Card_conceptId_idx" ON "Card"("conceptId");
CREATE INDEX "Card_conceptContextId_idx" ON "Card"("conceptContextId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
