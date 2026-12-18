-- Existing rows get '[]' for the new JSON columns: SQLite reads the generated DEFAULT [] as an empty identifier.
-- AlterTable
ALTER TABLE "ResearchRun" ADD COLUMN "appliedAt" DATETIME;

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
CREATE INDEX "Card_sessionId_idx" ON "Card"("sessionId");
CREATE INDEX "Card_conceptId_idx" ON "Card"("conceptId");
CREATE INDEX "Card_conceptContextId_idx" ON "Card"("conceptContextId");
CREATE TABLE "new_ConceptContext" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conceptId" TEXT NOT NULL,
    "moduleId" TEXT NOT NULL,
    "definitionInContext" TEXT NOT NULL,
    "notation" TEXT,
    "examples" JSONB NOT NULL DEFAULT [],
    "sourceSectionIds" JSONB NOT NULL DEFAULT [],
    "sourceQuotes" JSONB NOT NULL DEFAULT [],
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    "deviceId" TEXT NOT NULL,
    CONSTRAINT "ConceptContext_conceptId_fkey" FOREIGN KEY ("conceptId") REFERENCES "Concept" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ConceptContext_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "Module" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_ConceptContext" ("conceptId", "createdAt", "definitionInContext", "deletedAt", "deviceId", "examples", "id", "moduleId", "notation", "sourceSectionIds", "sourceQuotes", "updatedAt") SELECT "conceptId", "createdAt", "definitionInContext", "deletedAt", "deviceId", "examples", "id", "moduleId", "notation", "sourceSectionIds", '[]', "updatedAt" FROM "ConceptContext";
DROP TABLE "ConceptContext";
ALTER TABLE "new_ConceptContext" RENAME TO "ConceptContext";
CREATE UNIQUE INDEX "ConceptContext_conceptId_moduleId_key" ON "ConceptContext"("conceptId", "moduleId");
CREATE TABLE "new_ModuleOutlineNode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "moduleId" TEXT NOT NULL,
    "parentId" TEXT,
    "position" REAL NOT NULL,
    "title" TEXT NOT NULL,
    "sourceSectionIds" JSONB NOT NULL DEFAULT [],
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    "deviceId" TEXT NOT NULL,
    CONSTRAINT "ModuleOutlineNode_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "Module" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ModuleOutlineNode_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ModuleOutlineNode" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ModuleOutlineNode" ("createdAt", "deletedAt", "deviceId", "id", "moduleId", "parentId", "position", "title", "sourceSectionIds", "updatedAt") SELECT "createdAt", "deletedAt", "deviceId", "id", "moduleId", "parentId", "position", "title", '[]', "updatedAt" FROM "ModuleOutlineNode";
DROP TABLE "ModuleOutlineNode";
ALTER TABLE "new_ModuleOutlineNode" RENAME TO "ModuleOutlineNode";
CREATE INDEX "ModuleOutlineNode_moduleId_parentId_position_idx" ON "ModuleOutlineNode"("moduleId", "parentId", "position");
CREATE TABLE "new_ModuleTerm" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outlineNodeId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "conceptId" TEXT,
    "goal" TEXT,
    "suggested" BOOLEAN NOT NULL DEFAULT false,
    "examHint" BOOLEAN NOT NULL DEFAULT false,
    "state" TEXT NOT NULL DEFAULT 'in_rotation',
    "position" REAL NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    "deviceId" TEXT NOT NULL,
    CONSTRAINT "ModuleTerm_outlineNodeId_fkey" FOREIGN KEY ("outlineNodeId") REFERENCES "ModuleOutlineNode" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ModuleTerm_conceptId_fkey" FOREIGN KEY ("conceptId") REFERENCES "Concept" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ModuleTerm" ("conceptId", "createdAt", "deletedAt", "deviceId", "examHint", "goal", "id", "label", "outlineNodeId", "position", "suggested", "updatedAt") SELECT "conceptId", "createdAt", "deletedAt", "deviceId", "examHint", "goal", "id", "label", "outlineNodeId", "position", "suggested", "updatedAt" FROM "ModuleTerm";
DROP TABLE "ModuleTerm";
ALTER TABLE "new_ModuleTerm" RENAME TO "ModuleTerm";
CREATE INDEX "ModuleTerm_outlineNodeId_position_idx" ON "ModuleTerm"("outlineNodeId", "position");
CREATE INDEX "ModuleTerm_conceptId_idx" ON "ModuleTerm"("conceptId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
