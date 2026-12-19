-- AlterTable
ALTER TABLE "ModuleTerm" ADD COLUMN "unlockedAt" DATETIME;

-- AlterTable
ALTER TABLE "Session" ADD COLUMN "repeatTermId" TEXT;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Module" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "semester" TEXT,
    "lecturer" TEXT,
    "examDate" DATETIME,
    "archivedAt" DATETIME,
    "kind" TEXT NOT NULL DEFAULT 'material',
    "goal" TEXT,
    "depth" TEXT,
    "unlocking" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "deletedAt" DATETIME,
    "deviceId" TEXT NOT NULL
);
INSERT INTO "new_Module" ("archivedAt", "createdAt", "deletedAt", "depth", "deviceId", "examDate", "goal", "id", "kind", "lecturer", "name", "semester", "updatedAt") SELECT "archivedAt", "createdAt", "deletedAt", "depth", "deviceId", "examDate", "goal", "id", "kind", "lecturer", "name", "semester", "updatedAt" FROM "Module";
DROP TABLE "Module";
ALTER TABLE "new_Module" RENAME TO "Module";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- Research modules unlock concepts one by one (step 4 of research modules).
UPDATE "Module" SET "unlocking" = true WHERE "kind" = 'research';
