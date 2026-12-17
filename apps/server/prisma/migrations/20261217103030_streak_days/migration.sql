-- CreateTable
CREATE TABLE "StreakDay" (
    "day" TEXT NOT NULL PRIMARY KEY,
    "status" TEXT NOT NULL,
    "due" INTEGER NOT NULL,
    "reviews" INTEGER NOT NULL,
    "goal" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deviceId" TEXT NOT NULL
);
