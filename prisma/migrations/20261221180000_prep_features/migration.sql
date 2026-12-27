-- CreateEnum
CREATE TYPE "QuestionReportReason" AS ENUM ('WRONG_ANSWER', 'UNCLEAR', 'TYPO', 'DUPLICATE', 'OFF_TOPIC', 'OTHER');

-- CreateEnum
CREATE TYPE "QuestionReportStatus" AS ENUM ('OPEN', 'RESOLVED', 'DISMISSED');

-- CreateTable
CREATE TABLE "TestQuestionBookmark" (
    "userId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestQuestionBookmark_pkey" PRIMARY KEY ("userId","questionId")
);

-- CreateTable
CREATE TABLE "TestQuestionReport" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" "QuestionReportReason" NOT NULL DEFAULT 'OTHER',
    "note" TEXT,
    "status" "QuestionReportStatus" NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestQuestionReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrepPack" (
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" TEXT,
    "description" TEXT,
    "companyId" TEXT,
    "categorySlug" TEXT NOT NULL DEFAULT 'aptitude',
    "sections" "TestSection"[],
    "difficulties" "PrepDifficulty"[],
    "questionCount" INTEGER NOT NULL DEFAULT 20,
    "durationMinutes" INTEGER NOT NULL DEFAULT 20,
    "negativeMarking" BOOLEAN NOT NULL DEFAULT true,
    "interviewType" "InterviewType",
    "interviewRoleId" TEXT,
    "topics" TEXT[],
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrepPack_pkey" PRIMARY KEY ("slug")
);

-- CreateIndex
CREATE INDEX "TestQuestionBookmark_userId_createdAt_idx" ON "TestQuestionBookmark"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "TestQuestionReport_status_createdAt_idx" ON "TestQuestionReport"("status", "createdAt");

-- CreateIndex
CREATE INDEX "TestQuestionReport_questionId_idx" ON "TestQuestionReport"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "TestQuestionReport_questionId_userId_key" ON "TestQuestionReport"("questionId", "userId");

-- CreateIndex
CREATE INDEX "PrepPack_isActive_sortOrder_idx" ON "PrepPack"("isActive", "sortOrder");

-- AddForeignKey
ALTER TABLE "TestQuestionBookmark" ADD CONSTRAINT "TestQuestionBookmark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestQuestionBookmark" ADD CONSTRAINT "TestQuestionBookmark_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "TestQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestQuestionReport" ADD CONSTRAINT "TestQuestionReport_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "TestQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestQuestionReport" ADD CONSTRAINT "TestQuestionReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrepPack" ADD CONSTRAINT "PrepPack_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "InterviewCompany"("id") ON DELETE SET NULL ON UPDATE CASCADE;

