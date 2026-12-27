-- Replaces the first-party interview prep module with the ported version of
-- Sanjay's interview preparation platform: written tests, AI mock interviews,
-- resume parsing with ATS scoring, and retrieval-grounded questions.
--
-- The old InterviewQuestion / InterviewSession / InterviewAnswer / InterviewMaterial
-- tables are dropped rather than altered. Their data was sample content seeded by
-- earlier migrations, the feature never launched (NEXT_PUBLIC_INTERVIEW_PREP was
-- never set in production), and the new shape shares almost none of their columns.

-- Similarity search runs inside Postgres so retrieval never reads every chunk
-- over the wire. Available on Neon and on the local `prisma dev` server.
CREATE EXTENSION IF NOT EXISTS vector;

-- ─── Remove the old module ──────────────────────────────────────────────────
-- DropForeignKey
ALTER TABLE "InterviewSession" DROP CONSTRAINT "InterviewSession_userId_fkey";

-- DropForeignKey
ALTER TABLE "InterviewAnswer" DROP CONSTRAINT "InterviewAnswer_sessionId_fkey";

-- DropForeignKey
ALTER TABLE "InterviewAnswer" DROP CONSTRAINT "InterviewAnswer_questionId_fkey";

-- DropTable
DROP TABLE "InterviewQuestion";

-- DropTable
DROP TABLE "InterviewSession";

-- DropTable
DROP TABLE "InterviewAnswer";

-- DropTable
DROP TABLE "InterviewMaterial";

-- DropEnum
DROP TYPE "InterviewRound";

-- DropEnum
DROP TYPE "InterviewKind";

-- DropEnum
DROP TYPE "InterviewMode";

-- DropEnum
DROP TYPE "InterviewStatus";

-- DropEnum
DROP TYPE "InterviewMaterialKind";

-- ─── Create the new module ──────────────────────────────────────────────────
-- CreateEnum
CREATE TYPE "InterviewType" AS ENUM ('TECHNICAL', 'HR', 'MANAGERIAL', 'MIXED');

-- CreateEnum
CREATE TYPE "InterviewStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'ABANDONED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PrepDifficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD');

-- CreateEnum
CREATE TYPE "PrepExperience" AS ENUM ('FRESHER', 'JUNIOR', 'MID', 'SENIOR');

-- CreateEnum
CREATE TYPE "InterviewStage" AS ENUM ('WARM_UP', 'CORE', 'DEEP_DIVE', 'WRAP_UP');

-- CreateEnum
CREATE TYPE "MessageRole" AS ENUM ('INTERVIEWER', 'CANDIDATE', 'SYSTEM');

-- CreateEnum
CREATE TYPE "TestStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "TestSection" AS ENUM ('QUANTITATIVE', 'LOGICAL', 'VERBAL', 'DATA_INTERPRETATION', 'TECHNICAL', 'HR', 'GENERAL');

-- CreateEnum
CREATE TYPE "AnswerOption" AS ENUM ('A', 'B', 'C', 'D');

-- CreateEnum
CREATE TYPE "RagStatus" AS ENUM ('PENDING', 'INDEXED', 'FAILED');

-- CreateTable
CREATE TABLE "InterviewCompany" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "industry" TEXT,
    "description" TEXT,
    "interviewStyle" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isCustom" BOOLEAN NOT NULL DEFAULT false,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewCompany_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewRole" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "keySkills" TEXT[],
    "levels" "PrepExperience"[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewPreference" (
    "userId" TEXT NOT NULL,
    "interviewType" "InterviewType" NOT NULL DEFAULT 'TECHNICAL',
    "companyId" TEXT,
    "customCompany" TEXT,
    "roleId" TEXT,
    "customRole" TEXT,
    "experience" "PrepExperience" NOT NULL DEFAULT 'FRESHER',
    "difficulty" "PrepDifficulty" NOT NULL DEFAULT 'MEDIUM',
    "questionCount" INTEGER NOT NULL DEFAULT 5,
    "durationMinutes" INTEGER NOT NULL DEFAULT 20,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewPreference_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "TestTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "section" "TestSection" NOT NULL DEFAULT 'QUANTITATIVE',
    "questionCount" INTEGER NOT NULL DEFAULT 15,
    "durationMinutes" INTEGER NOT NULL DEFAULT 20,
    "difficulty" "PrepDifficulty" NOT NULL DEFAULT 'MEDIUM',
    "sections" JSONB NOT NULL DEFAULT '[]',
    "negativeMarking" BOOLEAN NOT NULL DEFAULT false,
    "negativeMarkValue" DOUBLE PRECISION NOT NULL DEFAULT 0.25,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TestTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestCategory" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestQuestion" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "section" "TestSection" NOT NULL DEFAULT 'GENERAL',
    "topic" TEXT,
    "text" TEXT NOT NULL,
    "optionA" TEXT NOT NULL,
    "optionB" TEXT NOT NULL,
    "optionC" TEXT NOT NULL,
    "optionD" TEXT NOT NULL,
    "correctOption" "AnswerOption" NOT NULL DEFAULT 'A',
    "explanation" TEXT,
    "supportingData" JSONB NOT NULL DEFAULT '{}',
    "difficulty" "PrepDifficulty" NOT NULL DEFAULT 'MEDIUM',
    "minutes" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TestQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "status" "TestStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "companyId" TEXT,
    "roleId" TEXT,
    "difficulty" "PrepDifficulty" NOT NULL DEFAULT 'MEDIUM',
    "durationMinutes" INTEGER NOT NULL DEFAULT 20,
    "negativeMarking" BOOLEAN NOT NULL DEFAULT false,
    "negativeMarkValue" DOUBLE PRECISION NOT NULL DEFAULT 0.25,
    "questionIds" TEXT[],
    "sections" JSONB NOT NULL DEFAULT '[]',
    "autosaveState" JSONB NOT NULL DEFAULT '{}',
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "rawMarks" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "maxMarks" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "accuracy" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalQuestions" INTEGER NOT NULL DEFAULT 0,
    "correctAnswers" INTEGER NOT NULL DEFAULT 0,
    "secondsSpent" INTEGER NOT NULL DEFAULT 0,
    "sectionScores" JSONB NOT NULL DEFAULT '{}',
    "difficultyScores" JSONB NOT NULL DEFAULT '{}',
    "weakTopics" TEXT[],
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),

    CONSTRAINT "TestAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestAnswer" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "selectedOption" "AnswerOption",
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,
    "markedForReview" BOOLEAN NOT NULL DEFAULT false,
    "secondsSpent" INTEGER NOT NULL DEFAULT 0,
    "marksAwarded" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "TestAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewQuestion" (
    "id" TEXT NOT NULL,
    "type" "InterviewType" NOT NULL DEFAULT 'TECHNICAL',
    "text" TEXT NOT NULL,
    "topic" TEXT,
    "domainTags" TEXT[],
    "difficulty" "PrepDifficulty" NOT NULL DEFAULT 'MEDIUM',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "InterviewType" NOT NULL DEFAULT 'TECHNICAL',
    "status" "InterviewStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "companyId" TEXT,
    "customCompany" TEXT,
    "roleId" TEXT,
    "customRole" TEXT,
    "resumeId" TEXT,
    "experience" "PrepExperience" NOT NULL DEFAULT 'FRESHER',
    "difficulty" "PrepDifficulty" NOT NULL DEFAULT 'MEDIUM',
    "maxQuestions" INTEGER NOT NULL DEFAULT 5,
    "durationMinutes" INTEGER NOT NULL DEFAULT 20,
    "stage" "InterviewStage" NOT NULL DEFAULT 'WARM_UP',
    "isInteractive" BOOLEAN NOT NULL DEFAULT true,
    "aiModel" TEXT,
    "overallScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "communication" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "technical" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "secondsSpent" INTEGER NOT NULL DEFAULT 0,
    "isFlagged" BOOLEAN NOT NULL DEFAULT false,
    "flagReason" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActivityAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "InterviewSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewAnswer" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "questionText" TEXT NOT NULL,
    "answerText" TEXT,
    "stage" "InterviewStage" NOT NULL DEFAULT 'CORE',
    "isFollowUp" BOOLEAN NOT NULL DEFAULT false,
    "difficulty" "PrepDifficulty" NOT NULL DEFAULT 'MEDIUM',
    "contextNote" TEXT,
    "secondsSpent" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InterviewAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewMessage" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "role" "MessageRole" NOT NULL DEFAULT 'INTERVIEWER',
    "content" TEXT NOT NULL,
    "stage" "InterviewStage" NOT NULL DEFAULT 'CORE',
    "isFollowUp" BOOLEAN NOT NULL DEFAULT false,
    "chunkIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InterviewMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewReport" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "rubricVersion" TEXT NOT NULL DEFAULT 'v1.0',
    "overallScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ratingBand" TEXT,
    "dimensionScores" JSONB NOT NULL DEFAULT '{}',
    "strengths" TEXT[],
    "weaknesses" TEXT[],
    "questionBreakdown" JSONB NOT NULL DEFAULT '[]',
    "improvementPlan" JSONB NOT NULL DEFAULT '[]',
    "recommendedTopics" TEXT[],
    "resourceIds" TEXT[],
    "summary" TEXT,
    "previousScore" DOUBLE PRECISION,
    "scoreDelta" DOUBLE PRECISION,
    "isPartial" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InterviewReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResumeUpload" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "fileType" TEXT NOT NULL DEFAULT 'pdf',
    "fileSizeBytes" INTEGER NOT NULL DEFAULT 0,
    "extractionMethod" TEXT NOT NULL DEFAULT 'native',
    "aiConsent" BOOLEAN NOT NULL DEFAULT false,
    "isConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "rawText" TEXT NOT NULL,
    "atsScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResumeUpload_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResumeParsed" (
    "resumeId" TEXT NOT NULL,
    "fullName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "location" TEXT,
    "professionalSummary" TEXT,
    "education" JSONB NOT NULL DEFAULT '[]',
    "collegeUniversity" TEXT,
    "degree" TEXT,
    "graduationYear" TEXT,
    "technicalSkills" TEXT[],
    "programmingLanguages" TEXT[],
    "frameworks" TEXT[],
    "technologies" TEXT[],
    "projects" JSONB NOT NULL DEFAULT '[]',
    "workExperience" JSONB NOT NULL DEFAULT '[]',
    "internships" JSONB NOT NULL DEFAULT '[]',
    "certifications" JSONB NOT NULL DEFAULT '[]',
    "achievements" JSONB NOT NULL DEFAULT '[]',
    "positionsOfResponsibility" JSONB NOT NULL DEFAULT '[]',
    "atsAnalysis" JSONB NOT NULL DEFAULT '{}',
    "jdAnalysis" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResumeParsed_pkey" PRIMARY KEY ("resumeId")
);

-- CreateTable
CREATE TABLE "InterviewKnowledge" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "topic" TEXT,
    "type" "InterviewType",
    "company" TEXT,
    "role" TEXT,
    "sourceUrl" TEXT,
    "content" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewKnowledge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RagDocument" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "documentType" TEXT NOT NULL,
    "sourceRef" TEXT NOT NULL,
    "userId" TEXT,
    "resumeId" TEXT,
    "company" TEXT,
    "role" TEXT,
    "topic" TEXT,
    "contentHash" TEXT NOT NULL,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "embeddingModel" TEXT NOT NULL,
    "status" "RagStatus" NOT NULL DEFAULT 'PENDING',
    "errorMessage" TEXT,
    "indexedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RagDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RagChunk" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "chunkIndex" INTEGER NOT NULL DEFAULT 0,
    "text" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "embedding" vector(768),

    CONSTRAINT "RagChunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RagRetrievalLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "sessionId" TEXT,
    "queryText" TEXT NOT NULL,
    "filtersUsed" JSONB NOT NULL DEFAULT '{}',
    "retrievedCount" INTEGER NOT NULL DEFAULT 0,
    "topScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "chunkIds" TEXT[],
    "latencyMs" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RagRetrievalLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewAiConfig" (
    "id" TEXT NOT NULL,
    "maxQuestions" INTEGER NOT NULL DEFAULT 6,
    "sessionDurationMinutes" INTEGER NOT NULL DEFAULT 20,
    "maxTokensPerCall" INTEGER NOT NULL DEFAULT 1024,
    "sessionRecoveryHours" INTEGER NOT NULL DEFAULT 24,
    "rubricVersion" TEXT NOT NULL DEFAULT 'v1.0',
    "promptTemplates" JSONB NOT NULL DEFAULT '{}',
    "technicalRubricWeights" JSONB NOT NULL DEFAULT '{}',
    "hrRubricWeights" JSONB NOT NULL DEFAULT '{}',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewAiConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiCache" (
    "cacheKey" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiCache_pkey" PRIMARY KEY ("cacheKey")
);

-- CreateTable
CREATE TABLE "_InterviewCompanyToInterviewRole" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_InterviewCompanyToInterviewRole_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "InterviewCompany_name_key" ON "InterviewCompany"("name");

-- CreateIndex
CREATE INDEX "InterviewCompany_isActive_idx" ON "InterviewCompany"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InterviewRole_title_key" ON "InterviewRole"("title");

-- CreateIndex
CREATE INDEX "InterviewRole_isActive_idx" ON "InterviewRole"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "TestTemplate_name_key" ON "TestTemplate"("name");

-- CreateIndex
CREATE INDEX "TestTemplate_isActive_idx" ON "TestTemplate"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "TestCategory_slug_key" ON "TestCategory"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "TestCategory_name_key" ON "TestCategory"("name");

-- CreateIndex
CREATE INDEX "TestQuestion_categoryId_section_difficulty_idx" ON "TestQuestion"("categoryId", "section", "difficulty");

-- CreateIndex
CREATE INDEX "TestQuestion_isActive_idx" ON "TestQuestion"("isActive");

-- CreateIndex
CREATE INDEX "TestAttempt_userId_startedAt_idx" ON "TestAttempt"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "TestAttempt_status_expiresAt_idx" ON "TestAttempt"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "TestAnswer_questionId_idx" ON "TestAnswer"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "TestAnswer_attemptId_questionId_key" ON "TestAnswer"("attemptId", "questionId");

-- CreateIndex
CREATE INDEX "InterviewQuestion_type_difficulty_idx" ON "InterviewQuestion"("type", "difficulty");

-- CreateIndex
CREATE INDEX "InterviewQuestion_isActive_idx" ON "InterviewQuestion"("isActive");

-- CreateIndex
CREATE INDEX "InterviewSession_userId_startedAt_idx" ON "InterviewSession"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "InterviewSession_status_expiresAt_idx" ON "InterviewSession"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "InterviewAnswer_sessionId_order_key" ON "InterviewAnswer"("sessionId", "order");

-- CreateIndex
CREATE INDEX "InterviewMessage_sessionId_createdAt_idx" ON "InterviewMessage"("sessionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InterviewReport_sessionId_key" ON "InterviewReport"("sessionId");

-- CreateIndex
CREATE INDEX "ResumeUpload_userId_uploadedAt_idx" ON "ResumeUpload"("userId", "uploadedAt");

-- CreateIndex
CREATE INDEX "InterviewKnowledge_isActive_idx" ON "InterviewKnowledge"("isActive");

-- CreateIndex
CREATE INDEX "RagDocument_status_idx" ON "RagDocument"("status");

-- CreateIndex
CREATE INDEX "RagDocument_userId_idx" ON "RagDocument"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "RagDocument_documentType_sourceRef_userId_key" ON "RagDocument"("documentType", "sourceRef", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "RagChunk_documentId_chunkIndex_key" ON "RagChunk"("documentId", "chunkIndex");

-- CreateIndex
CREATE INDEX "RagRetrievalLog_createdAt_idx" ON "RagRetrievalLog"("createdAt");

-- CreateIndex
CREATE INDEX "AiCache_expiresAt_idx" ON "AiCache"("expiresAt");

-- CreateIndex
CREATE INDEX "_InterviewCompanyToInterviewRole_B_index" ON "_InterviewCompanyToInterviewRole"("B");

-- AddForeignKey
ALTER TABLE "InterviewPreference" ADD CONSTRAINT "InterviewPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewPreference" ADD CONSTRAINT "InterviewPreference_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "InterviewCompany"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewPreference" ADD CONSTRAINT "InterviewPreference_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "InterviewRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestQuestion" ADD CONSTRAINT "TestQuestion_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "TestCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestAttempt" ADD CONSTRAINT "TestAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestAttempt" ADD CONSTRAINT "TestAttempt_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "TestCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestAttempt" ADD CONSTRAINT "TestAttempt_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "InterviewCompany"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestAttempt" ADD CONSTRAINT "TestAttempt_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "InterviewRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestAnswer" ADD CONSTRAINT "TestAnswer_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "TestAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestAnswer" ADD CONSTRAINT "TestAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "TestQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "InterviewCompany"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "InterviewRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_resumeId_fkey" FOREIGN KEY ("resumeId") REFERENCES "ResumeUpload"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewAnswer" ADD CONSTRAINT "InterviewAnswer_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InterviewSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewMessage" ADD CONSTRAINT "InterviewMessage_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InterviewSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewReport" ADD CONSTRAINT "InterviewReport_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InterviewSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResumeUpload" ADD CONSTRAINT "ResumeUpload_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResumeParsed" ADD CONSTRAINT "ResumeParsed_resumeId_fkey" FOREIGN KEY ("resumeId") REFERENCES "ResumeUpload"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RagDocument" ADD CONSTRAINT "RagDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RagChunk" ADD CONSTRAINT "RagChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "RagDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RagRetrievalLog" ADD CONSTRAINT "RagRetrievalLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_InterviewCompanyToInterviewRole" ADD CONSTRAINT "_InterviewCompanyToInterviewRole_A_fkey" FOREIGN KEY ("A") REFERENCES "InterviewCompany"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_InterviewCompanyToInterviewRole" ADD CONSTRAINT "_InterviewCompanyToInterviewRole_B_fkey" FOREIGN KEY ("B") REFERENCES "InterviewRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Approximate-nearest-neighbour index for cosine similarity. Built after the
-- table so the first seed does not pay for incremental index maintenance.
CREATE INDEX "RagChunk_embedding_idx" ON "RagChunk" USING hnsw ("embedding" vector_cosine_ops);
