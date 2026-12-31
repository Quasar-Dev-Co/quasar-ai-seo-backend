import { prisma } from "../../lib/prisma.js";

// Like the other newer tables, these create themselves. They only ever add: nothing here
// changes or reads the structure of the main app's tables.

const TABLES = [
  // A client website. Numbers and posts are read live through the ids on the right.
  `CREATE TABLE IF NOT EXISTS "PortalSite" (
     "id" TEXT PRIMARY KEY,
     "slug" TEXT NOT NULL UNIQUE,
     "name" TEXT NOT NULL,
     "url" TEXT NOT NULL,
     "wordpressSiteId" TEXT,
     "gscSiteUrl" TEXT,
     "gaPropertyId" TEXT,
     "active" BOOLEAN NOT NULL DEFAULT TRUE,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  // A client's login. Team members use their main app account instead.
  `CREATE TABLE IF NOT EXISTS "PortalUser" (
     "id" TEXT PRIMARY KEY,
     "email" TEXT NOT NULL UNIQUE CHECK ("email" = LOWER("email")),
     "name" TEXT NOT NULL,
     "passwordHash" TEXT,
     "lang" TEXT NOT NULL DEFAULT 'nl' CHECK ("lang" IN ('nl', 'en')),
     "active" BOOLEAN NOT NULL DEFAULT TRUE,
     "linkHash" TEXT,
     "linkExpires" TIMESTAMPTZ,
     "lastLoginAt" TIMESTAMPTZ,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  // Which client may see which website.
  `CREATE TABLE IF NOT EXISTS "PortalMember" (
     "siteId" TEXT NOT NULL REFERENCES "PortalSite" ON DELETE CASCADE,
     "userId" TEXT NOT NULL REFERENCES "PortalUser" ON DELETE CASCADE,
     PRIMARY KEY ("siteId", "userId")
   )`,
  // Monthly report: the PDF (in file storage) and the AI figures, which no Google API provides.
  `CREATE TABLE IF NOT EXISTS "PortalReport" (
     "id" TEXT PRIMARY KEY,
     "siteId" TEXT NOT NULL REFERENCES "PortalSite" ON DELETE CASCADE,
     "reportDate" DATE NOT NULL,
     "title" JSONB,
     "note" JSONB,
     "ai" JSONB,
     "fileKey" TEXT,
     "fileName" TEXT,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     UNIQUE ("siteId", "reportDate")
   )`,
  `CREATE TABLE IF NOT EXISTS "PortalFix" (
     "id" TEXT PRIMARY KEY,
     "siteId" TEXT NOT NULL REFERENCES "PortalSite" ON DELETE CASCADE,
     "category" TEXT NOT NULL CHECK ("category" IN ('indexing', 'content', 'links', 'geo', 'speed')),
     "status" TEXT NOT NULL CHECK ("status" IN ('open', 'progress', 'fixed')),
     "title" JSONB NOT NULL,
     "was" JSONB,
     "now" JSONB,
     "impact" JSONB,
     "foundOn" DATE NOT NULL,
     "fixedOn" DATE,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE TABLE IF NOT EXISTS "PortalGoal" (
     "siteId" TEXT NOT NULL REFERENCES "PortalSite" ON DELETE CASCADE,
     "metric" TEXT NOT NULL CHECK ("metric" IN ('impr', 'clicks', 'ai')),
     "target" INTEGER NOT NULL CHECK ("target" > 0),
     PRIMARY KEY ("siteId", "metric")
   )`,
  // Planned articles that are not in WordPress's own schedule yet, and the client's approval.
  `CREATE TABLE IF NOT EXISTS "PortalContent" (
     "id" TEXT PRIMARY KEY,
     "siteId" TEXT NOT NULL REFERENCES "PortalSite" ON DELETE CASCADE,
     "wpPostId" INTEGER,
     "title" TEXT NOT NULL,
     "kind" TEXT NOT NULL DEFAULT 'article' CHECK ("kind" IN ('article', 'region', 'story')),
     "status" TEXT NOT NULL CHECK ("status" IN ('planned', 'writing', 'review', 'scheduled')),
     "publishOn" DATE NOT NULL,
     "link" TEXT,
     "approvedAt" TIMESTAMPTZ,
     "approvedBy" TEXT,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE TABLE IF NOT EXISTS "PortalThread" (
     "id" TEXT PRIMARY KEY,
     "siteId" TEXT NOT NULL REFERENCES "PortalSite" ON DELETE CASCADE,
     "type" TEXT NOT NULL CHECK ("type" IN ('update', 'question', 'comment')),
     "status" TEXT NOT NULL DEFAULT 'new' CHECK ("status" IN ('new', 'progress', 'done')),
     "title" TEXT NOT NULL,
     "linked" TEXT,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE TABLE IF NOT EXISTS "PortalMessage" (
     "id" TEXT PRIMARY KEY,
     "threadId" TEXT NOT NULL REFERENCES "PortalThread" ON DELETE CASCADE,
     "fromTeam" BOOLEAN NOT NULL,
     "authorId" TEXT NOT NULL,
     "authorName" TEXT NOT NULL,
     "body" TEXT NOT NULL,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  // Last answer from Google and WordPress, so pages open fast and keep working when they are down.
  `CREATE TABLE IF NOT EXISTS "PortalCache" (
     "siteId" TEXT NOT NULL REFERENCES "PortalSite" ON DELETE CASCADE,
     "key" TEXT NOT NULL,
     "data" JSONB NOT NULL,
     "fetchedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     PRIMARY KEY ("siteId", "key")
   )`,
  // Links from the main dashboard that open one website's portal without a login.
  `CREATE TABLE IF NOT EXISTS "PortalLink" (
     "id" TEXT PRIMARY KEY,
     "siteId" TEXT NOT NULL REFERENCES "PortalSite" ON DELETE CASCADE,
     "name" TEXT NOT NULL,
     "email" TEXT NOT NULL,
     "lang" TEXT NOT NULL DEFAULT 'nl' CHECK ("lang" IN ('nl', 'en')),
     "active" BOOLEAN NOT NULL DEFAULT TRUE,
     "expiresAt" TIMESTAMPTZ,
     "createdBy" TEXT NOT NULL,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     "sentAt" TIMESTAMPTZ,
     "openedAt" TIMESTAMPTZ,
     "opens" INTEGER NOT NULL DEFAULT 0
   )`,
  // Visitors of the portal who have no link leave their details here; the team reads them under
  // Enquiries in the main dashboard.
  `CREATE TABLE IF NOT EXISTS "PortalEnquiry" (
     "id" TEXT PRIMARY KEY,
     "name" TEXT,
     "email" TEXT NOT NULL,
     "website" TEXT,
     "message" TEXT,
     "lang" TEXT NOT NULL DEFAULT 'nl' CHECK ("lang" IN ('nl', 'en')),
     "status" TEXT NOT NULL DEFAULT 'new' CHECK ("status" IN ('new', 'done')),
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     "doneAt" TIMESTAMPTZ,
     "doneBy" TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS "PortalEnquiry_created_idx" ON "PortalEnquiry" ("createdAt" DESC)`,
  `CREATE INDEX IF NOT EXISTS "PortalLink_site_idx" ON "PortalLink" ("siteId")`,
  `CREATE INDEX IF NOT EXISTS "PortalMember_user_idx" ON "PortalMember" ("userId")`,
  `CREATE INDEX IF NOT EXISTS "PortalFix_site_idx" ON "PortalFix" ("siteId")`,
  `CREATE INDEX IF NOT EXISTS "PortalContent_site_idx" ON "PortalContent" ("siteId", "publishOn")`,
  `CREATE INDEX IF NOT EXISTS "PortalThread_site_idx" ON "PortalThread" ("siteId", "createdAt" DESC)`,
  `CREATE INDEX IF NOT EXISTS "PortalMessage_thread_idx" ON "PortalMessage" ("threadId", "createdAt")`,
  // Live chat (portal.chat.ts): when each side last read a question, and the last message an
  // email reminder was sent for, so each unanswered message is emailed once.
  `ALTER TABLE "PortalThread" ADD COLUMN IF NOT EXISTS "teamReadAt" TIMESTAMPTZ`,
  `ALTER TABLE "PortalThread" ADD COLUMN IF NOT EXISTS "clientReadAt" TIMESTAMPTZ`,
  `ALTER TABLE "PortalThread" ADD COLUMN IF NOT EXISTS "remindedFor" TEXT`,
  // Phones and browsers that get a push notification when the team answers.
  `CREATE TABLE IF NOT EXISTS "PortalPushSubscription" (
     "id" TEXT PRIMARY KEY,
     "endpoint" TEXT NOT NULL UNIQUE,
     "p256dh" TEXT NOT NULL,
     "auth" TEXT NOT NULL,
     "personKind" TEXT NOT NULL CHECK ("personKind" IN ('link', 'user')),
     "personId" TEXT NOT NULL,
     "lang" TEXT NOT NULL DEFAULT 'nl',
     "userAgent" TEXT,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     "lastSentAt" TIMESTAMPTZ
   )`,
  `CREATE INDEX IF NOT EXISTS "PortalPushSubscription_person_idx" ON "PortalPushSubscription" ("personKind", "personId")`,
  // Approval (portal.approvals.ts): what an AI app adds through MCP is a draft until the team approves
  // it; the portal shows approved rows only. "pending" holds an AI app's change to an improvement the
  // client already sees: the old text stays visible until the change is approved.
  `ALTER TABLE "PortalFix" ADD COLUMN IF NOT EXISTS "approval" TEXT NOT NULL DEFAULT 'approved' CHECK ("approval" IN ('draft', 'approved'))`,
  `ALTER TABLE "PortalFix" ADD COLUMN IF NOT EXISTS "pending" JSONB`,
  `ALTER TABLE "PortalFix" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'team'`,
  `ALTER TABLE "PortalFix" ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMPTZ`,
  `ALTER TABLE "PortalFix" ADD COLUMN IF NOT EXISTS "approvedBy" TEXT`,
  // The same for monthly reports; "pending" can hold a new title, note and ai.
  `ALTER TABLE "PortalReport" ADD COLUMN IF NOT EXISTS "approval" TEXT NOT NULL DEFAULT 'approved' CHECK ("approval" IN ('draft', 'approved'))`,
  `ALTER TABLE "PortalReport" ADD COLUMN IF NOT EXISTS "pending" JSONB`,
  `ALTER TABLE "PortalReport" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'team'`,
  `ALTER TABLE "PortalReport" ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMPTZ`,
  `ALTER TABLE "PortalReport" ADD COLUMN IF NOT EXISTS "approvedBy" TEXT`,
  // New goals that wait together with the report; approving moves them to "PortalGoal".
  `ALTER TABLE "PortalReport" ADD COLUMN IF NOT EXISTS "goals" JSONB`,
  // One question asked to one AI platform, and whether it named the client.
  `CREATE TABLE IF NOT EXISTS "GeoResult" (
     "id" TEXT PRIMARY KEY,
     "siteId" TEXT NOT NULL REFERENCES "PortalSite" ON DELETE CASCADE,
     "siteUrl" TEXT NOT NULL,
     "brandName" TEXT,
     "query" TEXT NOT NULL,
     "platform" TEXT NOT NULL CHECK ("platform" IN ('chatgpt', 'google_ai', 'perplexity', 'gemini', 'other')),
     "mentioned" BOOLEAN NOT NULL,
     "position" INTEGER CHECK ("position" > 0),
     "citedUrl" TEXT,
     "answerExcerpt" TEXT,
     "checkedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     "source" TEXT NOT NULL DEFAULT 'mcp' CHECK ("source" IN ('manual', 'openaeo', 'mcp')),
     "createdBy" TEXT,
     "approval" TEXT NOT NULL DEFAULT 'draft' CHECK ("approval" IN ('draft', 'approved')),
     "approvedAt" TIMESTAMPTZ,
     "approvedBy" TEXT,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS "GeoResult_site_idx" ON "GeoResult" ("siteId", "checkedAt" DESC)`,
  `CREATE INDEX IF NOT EXISTS "GeoResult_url_idx" ON "GeoResult" ("siteUrl", "checkedAt" DESC)`,
  // One speed test of the homepage on a mobile phone, done by Google PageSpeed (portal.speed.ts).
  `CREATE TABLE IF NOT EXISTS "PortalSpeed" (
     "id" TEXT PRIMARY KEY,
     "siteId" TEXT NOT NULL REFERENCES "PortalSite" ON DELETE CASCADE,
     "url" TEXT NOT NULL,
     "score" INTEGER NOT NULL CHECK ("score" BETWEEN 0 AND 100),
     "lcpMs" INTEGER NOT NULL,
     "tbtMs" INTEGER NOT NULL,
     "cls" DOUBLE PRECISION NOT NULL,
     "checkedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     "createdBy" TEXT,
     "approval" TEXT NOT NULL DEFAULT 'draft' CHECK ("approval" IN ('draft', 'approved')),
     "approvedAt" TIMESTAMPTZ,
     "approvedBy" TEXT,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS "PortalSpeed_site_idx" ON "PortalSpeed" ("siteId", "checkedAt" DESC)`,
  // A customer, made once in the main dashboard; their links point to it. "email" is lowercase.
  `CREATE TABLE IF NOT EXISTS "PortalClient" (
     "id" TEXT PRIMARY KEY,
     "name" TEXT NOT NULL,
     "email" TEXT NOT NULL UNIQUE,
     "lang" TEXT NOT NULL DEFAULT 'nl' CHECK ("lang" IN ('nl', 'en')),
     "createdBy" TEXT NOT NULL,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
  `ALTER TABLE "PortalLink" ADD COLUMN IF NOT EXISTS "clientId" TEXT REFERENCES "PortalClient"`,
  `CREATE INDEX IF NOT EXISTS "PortalLink_client_idx" ON "PortalLink" ("clientId")`,
  // A greeting card for one website of one client (portal.greetings.ts). "generatingAt" and "emailingAt" are set
  // while the image is made or the email is sent, so neither happens twice.
  `CREATE TABLE IF NOT EXISTS "PortalGreeting" (
     "id" TEXT PRIMARY KEY,
     "clientId" TEXT NOT NULL REFERENCES "PortalClient" ON DELETE CASCADE,
     "siteId" TEXT REFERENCES "PortalSite" ON DELETE CASCADE,
     "occasion" TEXT NOT NULL,
     "lang" TEXT NOT NULL DEFAULT 'nl' CHECK ("lang" IN ('nl', 'en')),
     "imageUrl" TEXT,
     "imagePath" TEXT,
     "siteFacts" JSONB,
     "message" TEXT NOT NULL,
     "status" TEXT NOT NULL DEFAULT 'draft' CHECK ("status" IN ('draft', 'generated', 'sent')),
     "showOnPortal" BOOLEAN NOT NULL DEFAULT FALSE,
     "showFrom" DATE NOT NULL,
     "showUntil" DATE NOT NULL,
     "emailSentAt" TIMESTAMPTZ,
     "emailSentTo" TEXT,
     "generatingAt" TIMESTAMPTZ,
     "emailingAt" TIMESTAMPTZ,
     "error" TEXT,
     "createdBy" TEXT NOT NULL,
     "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     UNIQUE ("clientId", "siteId", "occasion")
   )`,
  `CREATE INDEX IF NOT EXISTS "PortalGreeting_site_idx" ON "PortalGreeting" ("siteId")`,
  // Choices of the admin for all clients, for example "auto_approve" (portal.approvals.ts).
  `CREATE TABLE IF NOT EXISTS "PortalSetting" (
     "key" TEXT PRIMARY KEY,
     "value" JSONB NOT NULL,
     "changedBy" TEXT,
     "changedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
   )`,
];

/**
 * Gives every link without a client profile one, by email address; name and language come from the
 * newest link. Safe to run again: links that have a profile and existing profiles are left alone.
 */
export const LINK_CLIENTS = [
  `INSERT INTO "PortalClient" ("id", "name", "email", "lang", "createdBy", "createdAt")
   SELECT DISTINCT ON (LOWER(TRIM("email"))) gen_random_uuid()::text, "name", LOWER(TRIM("email")), "lang", "createdBy", "createdAt"
   FROM "PortalLink" WHERE "clientId" IS NULL ORDER BY LOWER(TRIM("email")), "createdAt" DESC
   ON CONFLICT ("email") DO NOTHING`,
  `UPDATE "PortalLink" l SET "clientId" = c."id" FROM "PortalClient" c WHERE l."clientId" IS NULL AND c."email" = LOWER(TRIM(l."email"))`,
];

let ready: Promise<void> | null = null;

export function ensurePortalTables(): Promise<void> {
  ready ??= prisma
    .$transaction([...TABLES, ...LINK_CLIENTS].map((sql) => prisma.$executeRawUnsafe(sql)))
    .then(() => undefined)
    .catch((error) => { ready = null; throw error; });
  return ready;
}

/** Rows of a query on the portal tables. Values always go in as parameters ($1, $2, ...). */
export async function rows<T>(sql: string, ...params: unknown[]): Promise<T[]> {
  await ensurePortalTables();
  return prisma.$queryRawUnsafe<T[]>(sql, ...params);
}

export async function run(sql: string, ...params: unknown[]): Promise<number> {
  await ensurePortalTables();
  return prisma.$executeRawUnsafe(sql, ...params);
}
