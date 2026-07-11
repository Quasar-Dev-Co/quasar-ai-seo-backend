-- CreateTable
CREATE TABLE "public"."CrawledPage" (
    "id" TEXT NOT NULL,
    "auditJobId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "statusCode" INTEGER,
    "title" TEXT,
    "metaDescription" TEXT,
    "h1" TEXT,
    "canonicalUrl" TEXT,
    "htmlLang" TEXT,
    "wordCount" INTEGER,
    "internalLinksCount" INTEGER NOT NULL DEFAULT 0,
    "externalLinksCount" INTEGER NOT NULL DEFAULT 0,
    "indexable" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrawledPage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CrawledPage_auditJobId_idx" ON "public"."CrawledPage"("auditJobId");

-- CreateIndex
CREATE INDEX "CrawledPage_url_idx" ON "public"."CrawledPage"("url");

-- AddForeignKey
ALTER TABLE "public"."CrawledPage" ADD CONSTRAINT "CrawledPage_auditJobId_fkey" FOREIGN KEY ("auditJobId") REFERENCES "public"."AuditJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
