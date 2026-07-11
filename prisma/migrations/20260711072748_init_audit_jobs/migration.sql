-- CreateEnum
CREATE TYPE "public"."AuditStatus" AS ENUM ('queued', 'crawling', 'enriching', 'analyzing', 'reporting', 'completed', 'failed');

-- CreateTable
CREATE TABLE "public"."Project" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Website" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Website_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."AuditJob" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "status" "public"."AuditStatus" NOT NULL DEFAULT 'queued',
    "market" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "niche" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "AuditJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Project_slug_key" ON "public"."Project"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Website_url_key" ON "public"."Website"("url");

-- CreateIndex
CREATE UNIQUE INDEX "Website_host_key" ON "public"."Website"("host");

-- CreateIndex
CREATE INDEX "AuditJob_websiteId_createdAt_idx" ON "public"."AuditJob"("websiteId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditJob_status_createdAt_idx" ON "public"."AuditJob"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "public"."Website" ADD CONSTRAINT "Website_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "public"."Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AuditJob" ADD CONSTRAINT "AuditJob_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "public"."Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
