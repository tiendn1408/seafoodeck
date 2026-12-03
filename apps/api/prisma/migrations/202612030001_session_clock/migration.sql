-- AlterTable
ALTER TABLE "GameSession" ADD COLUMN "timeBudgetMs" INTEGER;

-- AlterTable
ALTER TABLE "Question" ADD COLUMN "shownAt" TIMESTAMP(3);
