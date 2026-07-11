-- CreateTable
CREATE TABLE "public"."AuditReport" (
    "id" TEXT NOT NULL,
    "auditJobId" TEXT NOT NULL,
    "overallScore" INTEGER NOT NULL,
    "technicalScore" INTEGER NOT NULL,
    "contentScore" INTEGER NOT NULL,
    "authorityScore" INTEGER NOT NULL,
    "uxScore" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "recommendations" TEXT NOT NULL,
    "reportJson" JSONB NOT NULL,
    "filePath" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AuditReport_auditJobId_key" ON "public"."AuditReport"("auditJobId");

-- CreateIndex
CREATE INDEX "AuditReport_auditJobId_idx" ON "public"."AuditReport"("auditJobId");

-- AddForeignKey
ALTER TABLE "public"."AuditReport" ADD CONSTRAINT "AuditReport_auditJobId_fkey" FOREIGN KEY ("auditJobId") REFERENCES "public"."AuditJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
