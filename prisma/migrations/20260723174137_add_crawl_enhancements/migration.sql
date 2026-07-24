-- AlterTable
ALTER TABLE "public"."CrawledPage" ADD COLUMN     "aiCrawlerAccess" JSONB,
ADD COLUMN     "httpsEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isMobileFriendly" BOOLEAN,
ADD COLUMN     "loadTimeMs" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "robotsTxtContent" TEXT,
ADD COLUMN     "schemaTypes" JSONB;
