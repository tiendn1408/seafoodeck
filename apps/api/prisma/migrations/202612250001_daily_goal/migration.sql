-- AlterTable
ALTER TABLE "User" ADD COLUMN "dailyGoal" INTEGER NOT NULL DEFAULT 10;

-- AlterTable
ALTER TABLE "LearningAttempt" ADD COLUMN "speedPoints" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "DailyMark" (
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3),
    "sessionId" TEXT,
    "points" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DailyMark_pkey" PRIMARY KEY ("userId","day","code")
);

-- AddForeignKey
ALTER TABLE "DailyMark" ADD CONSTRAINT "DailyMark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

