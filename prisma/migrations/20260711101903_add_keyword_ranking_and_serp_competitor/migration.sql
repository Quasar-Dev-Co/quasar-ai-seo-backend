-- CreateTable
CREATE TABLE "public"."KeywordRanking" (
    "id" TEXT NOT NULL,
    "auditJobId" TEXT NOT NULL,
    "keyword" TEXT NOT NULL,
    "searchVolume" INTEGER NOT NULL DEFAULT 0,
    "competition" DOUBLE PRECISION,
    "cpc" DOUBLE PRECISION,
    "position" INTEGER,
    "url" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KeywordRanking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."SerpCompetitor" (
    "id" TEXT NOT NULL,
    "auditJobId" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "visibility" DOUBLE PRECISION,
    "estimatedTraffic" INTEGER,
    "keywordsCount" INTEGER,
    "relevance" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SerpCompetitor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KeywordRanking_auditJobId_idx" ON "public"."KeywordRanking"("auditJobId");

-- CreateIndex
CREATE INDEX "KeywordRanking_keyword_idx" ON "public"."KeywordRanking"("keyword");

-- CreateIndex
CREATE INDEX "SerpCompetitor_auditJobId_idx" ON "public"."SerpCompetitor"("auditJobId");

-- CreateIndex
CREATE INDEX "SerpCompetitor_domain_idx" ON "public"."SerpCompetitor"("domain");

-- AddForeignKey
ALTER TABLE "public"."KeywordRanking" ADD CONSTRAINT "KeywordRanking_auditJobId_fkey" FOREIGN KEY ("auditJobId") REFERENCES "public"."AuditJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."SerpCompetitor" ADD CONSTRAINT "SerpCompetitor_auditJobId_fkey" FOREIGN KEY ("auditJobId") REFERENCES "public"."AuditJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
