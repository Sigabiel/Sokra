-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Section" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "documentId" TEXT NOT NULL,
    "parentId" TEXT,
    "outlineNodeId" TEXT,
    "role" TEXT NOT NULL DEFAULT 'content',
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "pageStart" INTEGER NOT NULL,
    "pageEnd" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Section_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Section_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Section" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Section_outlineNodeId_fkey" FOREIGN KEY ("outlineNodeId") REFERENCES "ModuleOutlineNode" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Section" ("createdAt", "documentId", "id", "outlineNodeId", "pageEnd", "pageStart", "position", "text", "title") SELECT "createdAt", "documentId", "id", "outlineNodeId", "pageEnd", "pageStart", "position", "text", "title" FROM "Section";
DROP TABLE "Section";
ALTER TABLE "new_Section" RENAME TO "Section";
CREATE INDEX "Section_documentId_position_idx" ON "Section"("documentId", "position");
CREATE INDEX "Section_parentId_idx" ON "Section"("parentId");
CREATE INDEX "Section_outlineNodeId_idx" ON "Section"("outlineNodeId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
