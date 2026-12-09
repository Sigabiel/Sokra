-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ModuleTerm" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "outlineNodeId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "conceptId" TEXT,
    "goal" TEXT,
    "suggested" BOOLEAN NOT NULL DEFAULT false,
    "examHint" BOOLEAN NOT NULL DEFAULT false,
    "position" REAL NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    "deviceId" TEXT NOT NULL,
    CONSTRAINT "ModuleTerm_outlineNodeId_fkey" FOREIGN KEY ("outlineNodeId") REFERENCES "ModuleOutlineNode" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ModuleTerm_conceptId_fkey" FOREIGN KEY ("conceptId") REFERENCES "Concept" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ModuleTerm" ("conceptId", "createdAt", "deletedAt", "deviceId", "goal", "id", "label", "outlineNodeId", "position", "updatedAt") SELECT "conceptId", "createdAt", "deletedAt", "deviceId", "goal", "id", "label", "outlineNodeId", "position", "updatedAt" FROM "ModuleTerm";
DROP TABLE "ModuleTerm";
ALTER TABLE "new_ModuleTerm" RENAME TO "ModuleTerm";
CREATE INDEX "ModuleTerm_outlineNodeId_position_idx" ON "ModuleTerm"("outlineNodeId", "position");
CREATE INDEX "ModuleTerm_conceptId_idx" ON "ModuleTerm"("conceptId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
