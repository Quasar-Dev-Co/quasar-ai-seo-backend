import { randomUUID } from "node:crypto";
import path from "node:path";

import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";

import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { deleteFile, putObject } from "../../lib/storage.js";
import { AuthError } from "../auth/auth.service.js";
import { createPasswordLink } from "./portal.auth.js";
import { clearLive, googleOptions, isoDay } from "./portal.live.js";
import { sendInvite } from "./portal.mail.js";
import { addSite, listContent, listFixes, listReports, SITE, type SiteRow } from "./portal.sites.js";
import { rows, run } from "./portal.tables.js";

// What the team does in the portal. Mounted behind requireTeam in portal.routes.ts.
export const portalTeamRouter = Router();

const text = z.object({
  nl: z.string().trim().min(1).max(2000),
  en: z.string().trim().max(2000).optional().transform((v) => v || undefined),
});
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date.");
const optionalId = z.string().trim().max(300).nullish().transform((v) => v || null);
const json = (value: unknown) => (value == null ? null : JSON.stringify(value));

async function site(request: Request): Promise<SiteRow> {
  const [found] = await rows<SiteRow>(`SELECT ${SITE} FROM "PortalSite" s WHERE s."slug" = $1`, String(request.params.slug));
  if (!found) throw new AuthError("Website not found.", 404);
  return found;
}

// ─── Websites ───

portalTeamRouter.get("/overview", async (_request, response) => {
  const [sites, clients] = await Promise.all([
    rows(
      `SELECT ${SITE},
         (SELECT COUNT(*)::int FROM "PortalThread" t WHERE t."siteId" = s."id" AND t."status" <> 'done' AND NOT
           (SELECT m."fromTeam" FROM "PortalMessage" m WHERE m."threadId" = t."id" ORDER BY m."createdAt" DESC LIMIT 1)) AS "waitingForUs",
         (SELECT COUNT(*)::int FROM "PortalContent" c
           WHERE c."siteId" = s."id" AND c."status" = 'review' AND c."approvedAt" IS NULL) AS "waitingForClient"
       FROM "PortalSite" s ORDER BY s."active" DESC, s."name"`),
    rows(
      `SELECT u."id", u."name", u."email", u."lang", u."active", u."lastLoginAt", u."passwordHash" IS NOT NULL AS "ready",
         COALESCE((SELECT JSON_AGG(s."slug" ORDER BY s."name") FROM "PortalMember" m
           JOIN "PortalSite" s ON s."id" = m."siteId" WHERE m."userId" = u."id"), '[]') AS "sites"
       FROM "PortalUser" u ORDER BY u."name"`),
  ]);
  response.json({ sites, clients });
});

/** What a website can be connected to. Slower, because it asks Google. */
portalTeamRouter.get("/options", async (_request, response) => {
  const [wordpress, google] = await Promise.all([
    prisma.wordPressSite.findMany({
      where: { connected: true },
      select: { id: true, siteName: true, siteUrl: true },
      orderBy: { siteName: "asc" },
    }),
    googleOptions(),
  ]);
  response.json({ wordpress: wordpress.map((w) => ({ id: w.id, name: w.siteName, url: w.siteUrl })), ...google });
});

const WEB_ADDRESS = "Enter the full website address, with https://";

portalTeamRouter.post("/sites", async (request, response) => {
  const body = z.object({
    name: z.string().trim().min(1, "Enter a name.").max(120),
    url: z.string().trim().url(WEB_ADDRESS).max(300).refine((v) => /^https?:\/\//i.test(v), WEB_ADDRESS),
    wordpressSiteId: optionalId,
  }).parse(request.body);
  const { id: _id, ...added } = await addSite(body);
  response.status(201).json(added);
});

portalTeamRouter.patch("/sites/:slug", async (request, response) => {
  const current = await site(request);
  const body = z.object({
    name: z.string().trim().min(1, "Enter a name.").max(120).default(current.name),
    active: z.boolean().default(current.active),
    wordpressSiteId: optionalId.default(current.wordpressSiteId),
    gscSiteUrl: optionalId.default(current.gscSiteUrl),
    gaPropertyId: optionalId.default(current.gaPropertyId),
  }).parse(request.body);
  await run(
    `UPDATE "PortalSite" SET "name" = $2, "active" = $3, "wordpressSiteId" = $4, "gscSiteUrl" = $5, "gaPropertyId" = $6 WHERE "id" = $1`,
    current.id, body.name, body.active, body.wordpressSiteId, body.gscSiteUrl, body.gaPropertyId);
  const moved = (["wordpressSiteId", "gscSiteUrl", "gaPropertyId"] as const).some((key) => body[key] !== current[key]);
  if (moved) await clearLive(current.id);
  response.json({ ok: true });
});

/** The parts of a website the team edits. */
portalTeamRouter.get("/sites/:slug", async (request, response) => {
  const current = await site(request);
  const [reports, fixes, content, goals, drafts] = await Promise.all([
    listReports(current.id),
    listFixes(current.id),
    listContent(current.id),
    rows<{ metric: string; target: number }>(`SELECT "metric", "target" FROM "PortalGoal" WHERE "siteId" = $1`, current.id),
    current.wordpressSiteId
      ? prisma.wordPressPost.findMany({
        where: { siteId: current.wordpressSiteId, status: "draft", wpPostId: { not: null } },
        select: { wpPostId: true, title: true },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
      : [],
  ]);
  response.json({ site: current, reports, fixes, content, goals: Object.fromEntries(goals.map((g) => [g.metric, g.target])), drafts });
});

portalTeamRouter.put("/sites/:slug/goals", async (request, response) => {
  const current = await site(request);
  const target = z.number().int().positive().max(2_000_000_000).nullish();
  const goals = z.object({ impr: target, clicks: target, ai: target }).parse(request.body);
  await prisma.$transaction((["impr", "clicks", "ai"] as const).map((metric) => (goals[metric]
    ? prisma.$executeRawUnsafe(
      `INSERT INTO "PortalGoal" ("siteId", "metric", "target") VALUES ($1, $2, $3::int)
       ON CONFLICT ("siteId", "metric") DO UPDATE SET "target" = EXCLUDED."target"`, current.id, metric, goals[metric])
    : prisma.$executeRawUnsafe(`DELETE FROM "PortalGoal" WHERE "siteId" = $1 AND "metric" = $2`, current.id, metric))));
  response.json({ ok: true });
});

// ─── Client logins ───

async function setSites(userId: string, slugs: string[]): Promise<void> {
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`DELETE FROM "PortalMember" WHERE "userId" = $1`, userId),
    prisma.$executeRawUnsafe(
      `INSERT INTO "PortalMember" ("siteId", "userId") SELECT "id", $1 FROM "PortalSite" WHERE "slug" = ANY($2::text[])`, userId, slugs),
  ]);
}

/** Makes a link to choose a password. It is emailed only when the team member asks for that. */
async function invite(user: { id: string; email: string; name: string; lang: string }, sendEmail: boolean) {
  const link = await createPasswordLink(user.id, 7 * 24);
  return { link, emailed: sendEmail ? await sendInvite(user, link) : false };
}

const slugs = z.array(z.string().max(100)).max(100);

portalTeamRouter.post("/clients", async (request, response) => {
  const body = z.object({
    name: z.string().trim().min(1, "Enter a name.").max(120),
    email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(255),
    lang: z.enum(["nl", "en"]).default("nl"),
    sites: slugs.min(1, "Choose at least one website."),
    sendEmail: z.boolean().default(false),
  }).parse(request.body);
  const teamMember = await prisma.user.findFirst({ where: { email: { equals: body.email, mode: "insensitive" }, role: "super" } });
  if (teamMember) throw new AuthError("This email belongs to a team member, who can already sign in here.", 409);
  const id = randomUUID();
  const added = await run(
    `INSERT INTO "PortalUser" ("id", "email", "name", "lang") VALUES ($1, $2, $3, $4) ON CONFLICT ("email") DO NOTHING`,
    id, body.email, body.name, body.lang);
  if (!added) throw new AuthError("There is already a client with this email address.", 409);
  await setSites(id, body.sites);
  response.status(201).json({ id, ...(await invite({ id, email: body.email, name: body.name, lang: body.lang }, body.sendEmail)) });
});

async function client(request: Request) {
  const [found] = await rows<{ id: string; email: string; name: string; lang: string; active: boolean }>(
    `SELECT "id", "email", "name", "lang", "active" FROM "PortalUser" WHERE "id" = $1`, String(request.params.id));
  if (!found) throw new AuthError("Client not found.", 404);
  return found;
}

portalTeamRouter.patch("/clients/:id", async (request, response) => {
  const current = await client(request);
  const body = z.object({
    name: z.string().trim().min(1, "Enter a name.").max(120).default(current.name),
    active: z.boolean().default(current.active),
    sites: slugs.optional(),
  }).parse(request.body);
  await run(`UPDATE "PortalUser" SET "name" = $2, "active" = $3 WHERE "id" = $1`, current.id, body.name, body.active);
  if (body.sites) await setSites(current.id, body.sites);
  response.json({ ok: true });
});

portalTeamRouter.post("/clients/:id/invite", async (request, response) => {
  const { sendEmail } = z.object({ sendEmail: z.boolean().default(false) }).parse(request.body ?? {});
  const current = await client(request);
  if (!current.active) throw new AuthError("This login is switched off.", 400);
  response.json(await invite(current, sendEmail));
});

// ─── Monthly reports ───

const MAX_PDF_MB = 20;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PDF_MB * 1024 * 1024, files: 1 } });
const pdfUpload = (request: Request, response: Response, next: NextFunction) =>
  upload.single("file")(request, response, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      next(new AuthError(error.code === "LIMIT_FILE_SIZE" ? `The PDF must be ${MAX_PDF_MB} MB or smaller.` : error.message, 413));
    } else {
      next(error);
    }
  });

const count = z.preprocess(
  (v) => (v === "" || v == null ? undefined : Number(v)),
  z.number("Enter a whole number.").int("Enter a whole number.").min(0).max(2_000_000_000).optional());

const removeStored = (key: string) => deleteFile(path.join(path.resolve(env.STORAGE_DIR), ...key.split("/")));

portalTeamRouter.post("/sites/:slug/reports", pdfUpload, async (request, response) => {
  const current = await site(request);
  const body = z.object({
    reportDate: day,
    titleNl: z.string().trim().max(300).optional(),
    titleEn: z.string().trim().max(300).optional(),
    aiNow: count,
    aiPrev: count,
  }).parse(request.body ?? {});
  const file = request.file;
  if (file && file.buffer.subarray(0, 5).toString("latin1") !== "%PDF-") throw new AuthError("Please choose a PDF file.", 400);

  const [old] = await rows<{ fileKey: string | null; approval: string }>(
    `SELECT "fileKey", "approval" FROM "PortalReport" WHERE "siteId" = $1 AND "reportDate" = $2::date`, current.id, body.reportDate);
  if (old?.approval === "draft") throw new AuthError("A report from an AI app for this date waits in Quasar → Client approvals. Approve or reject it first.", 409);

  const id = randomUUID();
  const fileKey = file ? `client-portal/reports/${current.id}/${id}.pdf` : null;
  if (file) await putObject(fileKey!, file.buffer, { contentType: "application/pdf" });
  // Saving a report for the same date again replaces only what was filled in this time.
  await run(
    `INSERT INTO "PortalReport" ("id", "siteId", "reportDate", "title", "ai", "fileKey", "fileName")
     VALUES ($1, $2, $3::date, $4::jsonb, $5::jsonb, $6, $7)
     ON CONFLICT ("siteId", "reportDate") DO UPDATE SET
       "title" = COALESCE(EXCLUDED."title", "PortalReport"."title"),
       "ai" = CASE WHEN EXCLUDED."ai" IS NULL THEN "PortalReport"."ai" ELSE COALESCE("PortalReport"."ai", '{}'::jsonb) || EXCLUDED."ai" END,
       "fileKey" = COALESCE(EXCLUDED."fileKey", "PortalReport"."fileKey"),
       "fileName" = COALESCE(EXCLUDED."fileName", "PortalReport"."fileName"),
       "source" = 'team'`,
    id, current.id, body.reportDate,
    body.titleNl ? json({ nl: body.titleNl, en: body.titleEn || undefined }) : null,
    body.aiNow === undefined ? null : json({ now: body.aiNow, prev: body.aiPrev }),
    fileKey,
    file ? Buffer.from(file.originalname, "latin1").toString("utf8").slice(0, 200) : null);
  if (file && old?.fileKey) await removeStored(old.fileKey);
  response.status(201).json({ ok: true });
});

portalTeamRouter.delete("/sites/:slug/reports/:id", async (request, response) => {
  const current = await site(request);
  const [gone] = await rows<{ fileKey: string | null }>(
    `DELETE FROM "PortalReport" WHERE "id" = $1 AND "siteId" = $2 RETURNING "fileKey"`, String(request.params.id), current.id);
  if (gone?.fileKey) await removeStored(gone.fileKey);
  response.json({ ok: true });
});

// ─── Improvements ───

const fixSchema = z.object({
  category: z.enum(["indexing", "content", "links", "geo", "speed"]),
  status: z.enum(["open", "progress", "fixed"]),
  title: text,
  was: text.nullish(),
  now: text.nullish(),
  impact: text.nullish(),
  foundOn: day,
  fixedOn: day.nullish(),
}).transform((f) => ({ ...f, fixedOn: f.status === "fixed" ? f.fixedOn ?? isoDay(new Date()) : null }));

const fixValues = (f: z.infer<typeof fixSchema>) =>
  [f.category, f.status, json(f.title), json(f.was), json(f.now), json(f.impact), f.foundOn, f.fixedOn];

portalTeamRouter.post("/sites/:slug/fixes", async (request, response) => {
  const current = await site(request);
  const id = randomUUID();
  await run(
    `INSERT INTO "PortalFix" ("id", "siteId", "category", "status", "title", "was", "now", "impact", "foundOn", "fixedOn")
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb, $9::date, $10::date)`,
    id, current.id, ...fixValues(fixSchema.parse(request.body)));
  response.status(201).json({ id });
});

portalTeamRouter.put("/sites/:slug/fixes/:id", async (request, response) => {
  const current = await site(request);
  const changed = await run(
    `UPDATE "PortalFix" SET "category" = $3, "status" = $4, "title" = $5::jsonb, "was" = $6::jsonb, "now" = $7::jsonb,
       "impact" = $8::jsonb, "foundOn" = $9::date, "fixedOn" = $10::date WHERE "id" = $1 AND "siteId" = $2`,
    String(request.params.id), current.id, ...fixValues(fixSchema.parse(request.body)));
  if (!changed) throw new AuthError("Improvement not found.", 404);
  response.json({ ok: true });
});

portalTeamRouter.delete("/sites/:slug/fixes/:id", async (request, response) => {
  const current = await site(request);
  await run(`DELETE FROM "PortalFix" WHERE "id" = $1 AND "siteId" = $2`, String(request.params.id), current.id);
  response.json({ ok: true });
});

// ─── Planned articles ───

const contentSchema = z.object({
  title: z.string().trim().min(1, "Enter a title.").max(300),
  kind: z.enum(["article", "region", "story"]),
  status: z.enum(["planned", "writing", "review", "scheduled"]),
  publishOn: day,
  link: z.string().trim().max(1000).nullish().transform((v) => v || null)
    .refine((v) => !v || /^https?:\/\//i.test(v), "The link must start with https://"),
  wpPostId: z.number().int().positive().nullish().transform((v) => v ?? null),
});

const contentValues = (c: z.infer<typeof contentSchema>) => [c.title, c.kind, c.status, c.publishOn, c.link, c.wpPostId];

portalTeamRouter.post("/sites/:slug/content", async (request, response) => {
  const current = await site(request);
  const id = randomUUID();
  await run(
    `INSERT INTO "PortalContent" ("id", "siteId", "title", "kind", "status", "publishOn", "link", "wpPostId")
     VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8::int)`,
    id, current.id, ...contentValues(contentSchema.parse(request.body)));
  response.status(201).json({ id });
});

portalTeamRouter.put("/sites/:slug/content/:id", async (request, response) => {
  const current = await site(request);
  // Asking for approval again (to "review" from another status) clears the old approval.
  const changed = await run(
    `UPDATE "PortalContent" SET
       "approvedAt" = CASE WHEN $5 = 'review' AND "status" <> 'review' THEN NULL ELSE "approvedAt" END,
       "approvedBy" = CASE WHEN $5 = 'review' AND "status" <> 'review' THEN NULL ELSE "approvedBy" END,
       "title" = $3, "kind" = $4, "status" = $5, "publishOn" = $6::date, "link" = $7, "wpPostId" = $8::int
     WHERE "id" = $1 AND "siteId" = $2`,
    String(request.params.id), current.id, ...contentValues(contentSchema.parse(request.body)));
  if (!changed) throw new AuthError("Article not found.", 404);
  response.json({ ok: true });
});

portalTeamRouter.delete("/sites/:slug/content/:id", async (request, response) => {
  const current = await site(request);
  await run(`DELETE FROM "PortalContent" WHERE "id" = $1 AND "siteId" = $2`, String(request.params.id), current.id);
  response.json({ ok: true });
});
