-- CreateEnum
CREATE TYPE "public"."AgentJobStatus" AS ENUM ('pending', 'running', 'completed', 'failed');

-- CreateEnum
CREATE TYPE "public"."GeneratedFileType" AS ENUM ('pdf', 'docx', 'xlsx', 'csv', 'image', 'other');

-- CreateTable
CREATE TABLE "public"."Skill" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "fileName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL DEFAULT 0,
    "fileCount" INTEGER NOT NULL DEFAULT 0,
    "mainFile" TEXT NOT NULL DEFAULT 'SKILL.md',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Skill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."AgentJob" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "skillId" TEXT,
    "prompt" TEXT NOT NULL,
    "status" "public"."AgentJobStatus" NOT NULL DEFAULT 'pending',
    "result" TEXT,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."GeneratedFile" (
    "id" TEXT NOT NULL,
    "agentJobId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "fileType" "public"."GeneratedFileType" NOT NULL,
    "mimeType" TEXT NOT NULL DEFAULT 'application/octet-stream',
    "fileSize" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GeneratedFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Skill_userId_idx" ON "public"."Skill"("userId");

-- CreateIndex
CREATE INDEX "Skill_userId_slug_idx" ON "public"."Skill"("userId", "slug");

-- CreateIndex
CREATE INDEX "AgentJob_userId_idx" ON "public"."AgentJob"("userId");

-- CreateIndex
CREATE INDEX "AgentJob_status_idx" ON "public"."AgentJob"("status");

-- CreateIndex
CREATE INDEX "GeneratedFile_agentJobId_idx" ON "public"."GeneratedFile"("agentJobId");

-- AddForeignKey
ALTER TABLE "public"."Skill" ADD CONSTRAINT "Skill_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AgentJob" ADD CONSTRAINT "AgentJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AgentJob" ADD CONSTRAINT "AgentJob_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "public"."Skill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."GeneratedFile" ADD CONSTRAINT "GeneratedFile_agentJobId_fkey" FOREIGN KEY ("agentJobId") REFERENCES "public"."AgentJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
