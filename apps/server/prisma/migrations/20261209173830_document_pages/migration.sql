-- CreateTable
CREATE TABLE "DocumentPage" (
    "documentId" TEXT NOT NULL,
    "page" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "width" REAL NOT NULL,
    "height" REAL NOT NULL,

    PRIMARY KEY ("documentId", "page"),
    CONSTRAINT "DocumentPage_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Document" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "moduleId" TEXT,
    "title" TEXT NOT NULL,
    "blobHash" TEXT NOT NULL,
    "pageCount" INTEGER,
    "lang" TEXT,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "kind" TEXT,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    "deviceId" TEXT NOT NULL,
    CONSTRAINT "Document_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "Module" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Document_blobHash_fkey" FOREIGN KEY ("blobHash") REFERENCES "Blob" ("hash") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Document" ("blobHash", "createdAt", "deletedAt", "deviceId", "error", "id", "lang", "moduleId", "pageCount", "status", "title", "updatedAt") SELECT "blobHash", "createdAt", "deletedAt", "deviceId", "error", "id", "lang", "moduleId", "pageCount", "status", "title", "updatedAt" FROM "Document";
DROP TABLE "Document";
ALTER TABLE "new_Document" RENAME TO "Document";
CREATE INDEX "Document_moduleId_idx" ON "Document"("moduleId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
