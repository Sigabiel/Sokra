-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ConceptContext" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conceptId" TEXT NOT NULL,
    "moduleId" TEXT NOT NULL,
    "definitionInContext" TEXT NOT NULL,
    "notation" TEXT,
    "examples" JSONB NOT NULL DEFAULT [],
    "sourceSectionIds" JSONB NOT NULL DEFAULT [],
    "sourceQuotes" JSONB NOT NULL DEFAULT [],
    "weaklySourced" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    "deviceId" TEXT NOT NULL,
    CONSTRAINT "ConceptContext_conceptId_fkey" FOREIGN KEY ("conceptId") REFERENCES "Concept" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ConceptContext_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "Module" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_ConceptContext" ("conceptId", "createdAt", "definitionInContext", "deletedAt", "deviceId", "examples", "id", "moduleId", "notation", "sourceQuotes", "sourceSectionIds", "updatedAt") SELECT "conceptId", "createdAt", "definitionInContext", "deletedAt", "deviceId", "examples", "id", "moduleId", "notation", "sourceQuotes", "sourceSectionIds", "updatedAt" FROM "ConceptContext";
DROP TABLE "ConceptContext";
ALTER TABLE "new_ConceptContext" RENAME TO "ConceptContext";
CREATE UNIQUE INDEX "ConceptContext_conceptId_moduleId_key" ON "ConceptContext"("conceptId", "moduleId");
CREATE TABLE "new_ResearchPage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "site" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kept" BOOLEAN NOT NULL,
    "trust" TEXT,
    "reason" TEXT,
    "credible" BOOLEAN NOT NULL DEFAULT false,
    "credibility" TEXT,
    "documentId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResearchPage_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ResearchRun" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ResearchPage_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "ResearchTask" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_ResearchPage" ("createdAt", "documentId", "id", "kept", "reason", "runId", "site", "taskId", "title", "trust", "url") SELECT "createdAt", "documentId", "id", "kept", "reason", "runId", "site", "taskId", "title", "trust", "url" FROM "ResearchPage";
DROP TABLE "ResearchPage";
ALTER TABLE "new_ResearchPage" RENAME TO "ResearchPage";
CREATE INDEX "ResearchPage_runId_createdAt_idx" ON "ResearchPage"("runId", "createdAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
