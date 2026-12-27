import { Router } from "express";
import { z } from "zod";

import { logger } from "../../config/logger.js";
import { requireAuth, requireSuperUser } from "../auth/auth.middleware.js";
import { announceApproval } from "./portal.realtime.js";
import { rows, run } from "./portal.tables.js";

// Client approvals in the main dashboard (/api/client-approvals), for everyone signed in, like Client
// links: improvements, monthly reports, AI answer checks and speed tests that an AI app added through MCP. They
// are drafts until someone here approves them; the client portal shows approved rows only.
// With auto approve on (a choice of the admin) what an AI app adds is approved at once.

export const clientApprovalsRouter = Router();
clientApprovalsRouter.use(requireAuth);
clientApprovalsRouter.use((_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
});

/** The parts of an improvement an AI app may propose to change. */
const FIX_FIELDS = ["category", "status", "title", "was", "now", "impact", "foundOn", "fixedOn"] as const;
const FIX = `'category', f."category", 'status', f."status", 'title', f."title", 'was', f."was", 'now', f."now", 'impact', f."impact", 'foundOn', f."foundOn", 'fixedOn', f."fixedOn"`;
/** Changes with the content, so nobody approves a text that was changed after they read it. */
const VERSION = `md5(jsonb_build_object(${FIX}, 'pending', f."pending")::text)`;
const FIX_ROW = `f."id", f."siteId", s."name" AS "siteName", s."url" AS "siteUrl", jsonb_build_object(${FIX}) AS "fix", f."pending", f."createdAt", f."approvedAt", f."approvedBy", ${VERSION} AS "version"`;
const GEO_ROW = `g."id", g."siteId", s."name" AS "siteName", s."url" AS "siteUrl", g."query", g."platform", g."mentioned", g."position", g."citedUrl", g."answerExcerpt", g."checkedAt", g."createdAt", g."approvedAt", g."approvedBy"`;
const SPEED_ROW = `p."id", p."siteId", s."name" AS "siteName", s."url" AS "siteUrl", p."score", p."lcpMs", p."tbtMs", p."cls", p."checkedAt", p."createdAt", p."approvedAt", p."approvedBy"`;

const REPORT = `'reportDate', r."reportDate", 'title', r."title", 'note', r."note", 'ai', r."ai", 'goals', r."goals"`;
const REPORT_VERSION = `md5(jsonb_build_object(${REPORT}, 'pending', r."pending")::text)`;
const REPORT_ROW = `r."id", r."siteId", s."name" AS "siteName", s."url" AS "siteUrl", jsonb_build_object(${REPORT}) AS "report", r."pending", r."createdAt", r."approvedAt", r."approvedBy", ${REPORT_VERSION} AS "version",
  (SELECT COALESCE(jsonb_object_agg(o."metric", o."target"), '{}'::jsonb) FROM "PortalGoal" o WHERE o."siteId" = r."siteId") AS "goalsNow"`;

export const WAITING = `
  (SELECT COUNT(*)::int FROM "PortalFix" f JOIN "PortalSite" s ON s."id" = f."siteId" WHERE s."active" AND (f."approval" = 'draft' OR f."pending" IS NOT NULL))
  + (SELECT COUNT(*)::int FROM "PortalReport" r JOIN "PortalSite" s ON s."id" = r."siteId" WHERE s."active" AND (r."approval" = 'draft' OR r."pending" IS NOT NULL))
  + (SELECT COUNT(*)::int FROM "GeoResult" g JOIN "PortalSite" s ON s."id" = g."siteId" WHERE s."active" AND g."approval" = 'draft')
  + (SELECT COUNT(*)::int FROM "PortalSpeed" p JOIN "PortalSite" s ON s."id" = p."siteId" WHERE s."active" AND p."approval" = 'draft')`;

// ─── Auto approve ───

/** Off until an admin turns it on. */
async function autoApproveSetting(): Promise<{ on: boolean; by: string | null; at: Date | null }> {
  const [row] = await rows<{ on: boolean; by: string | null; at: Date }>(
    `SELECT "value" = 'true'::jsonb AS "on", "changedBy" AS "by", "changedAt" AS "at" FROM "PortalSetting" WHERE "key" = 'auto_approve'`);
  return row ?? { on: false, by: null, at: null };
}

export const autoApproveOn = async () => (await autoApproveSetting()).on;

/** Shown as "approved by" when no person approved it. The dashboard looks for this text. */
const AUTO = "Auto approve";

/**
 * Approves what an AI app saved just now, when auto approve is on. Says whether the client sees it.
 * Only for new items and changes to visible ones: what was already waiting, or hidden by a person,
 * keeps waiting for a person. When approving fails the item stays a draft.
 */
export async function autoApprove(saved: { fixes?: string[]; reports?: string[]; geo?: string[]; speed?: string[] }): Promise<boolean> {
  try {
    if (!(await autoApproveOn())) return false;
    const items = { fixes: (saved.fixes ?? []).map((id) => ({ id })), reports: (saved.reports ?? []).map((id) => ({ id })), geo: saved.geo ?? [], speed: saved.speed ?? [] };
    return (await approveItems(items, AUTO)) === size(items);
  } catch (error) {
    logger.error({ err: error }, "Auto approve failed; the item waits for approval");
    return false;
  }
}

clientApprovalsRouter.post("/auto", requireSuperUser, async (request, response) => {
  const { on } = z.object({ on: z.boolean() }).parse(request.body), by = request.user!.email;
  await run(`INSERT INTO "PortalSetting" ("key", "value", "changedBy") VALUES ('auto_approve', $1::jsonb, $2)
             ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "changedBy" = EXCLUDED."changedBy", "changedAt" = NOW()`, JSON.stringify(on), by);
  logger.info({ by, on }, "Client approvals: auto approve switched");
  announceApproval();
  response.json({ ok: true, autoApprove: await autoApproveSetting() });
});

// ─── The list ───

clientApprovalsRouter.get("/", async (_request, response) => {
  const speedRows = (approval: "draft" | "approved") => rows(`SELECT ${SPEED_ROW} FROM "PortalSpeed" p JOIN "PortalSite" s ON s."id" = p."siteId"
    WHERE s."active" AND p."approval" = $1 ORDER BY p."checkedAt" DESC, p."id" LIMIT 100`, approval);
  const [fixes, geo, shownFixes, shownGeo, speed, shownSpeed, reports, shownReports, [total], autoApprove] = await Promise.all([
    rows(`SELECT ${FIX_ROW}, f."approval" = 'draft' AS "isNew" FROM "PortalFix" f JOIN "PortalSite" s ON s."id" = f."siteId"
          WHERE s."active" AND (f."approval" = 'draft' OR f."pending" IS NOT NULL) ORDER BY f."createdAt" DESC, f."id" LIMIT 500`),
    rows(`SELECT ${GEO_ROW} FROM "GeoResult" g JOIN "PortalSite" s ON s."id" = g."siteId"
          WHERE s."active" AND g."approval" = 'draft' ORDER BY g."createdAt" DESC, g."checkedAt" DESC, g."id" LIMIT 1000`),
    rows(`SELECT ${FIX_ROW} FROM "PortalFix" f JOIN "PortalSite" s ON s."id" = f."siteId"
          WHERE s."active" AND f."approval" = 'approved' AND f."source" = 'mcp' ORDER BY f."approvedAt" DESC NULLS LAST, f."id" LIMIT 100`),
    rows(`SELECT ${GEO_ROW} FROM "GeoResult" g JOIN "PortalSite" s ON s."id" = g."siteId"
          WHERE s."active" AND g."approval" = 'approved' ORDER BY g."approvedAt" DESC NULLS LAST, g."id" LIMIT 200`),
    speedRows("draft"),
    speedRows("approved"),
    rows(`SELECT ${REPORT_ROW}, r."approval" = 'draft' AS "isNew" FROM "PortalReport" r JOIN "PortalSite" s ON s."id" = r."siteId"
          WHERE s."active" AND (r."approval" = 'draft' OR r."pending" IS NOT NULL) ORDER BY r."reportDate" DESC, r."id" LIMIT 100`),
    rows(`SELECT ${REPORT_ROW} FROM "PortalReport" r JOIN "PortalSite" s ON s."id" = r."siteId"
          WHERE s."active" AND r."approval" = 'approved' AND r."source" = 'mcp' ORDER BY r."reportDate" DESC, r."id" LIMIT 100`),
    rows<{ waiting: number }>(`SELECT ${WAITING} AS "waiting"`),
    autoApproveSetting(),
  ]);
  response.json({ autoApprove, waiting: total?.waiting ?? 0, fixes, reports, geo, speed, approved: { fixes: shownFixes, reports: shownReports, geo: shownGeo, speed: shownSpeed } });
});

const size = (c: { fixes: unknown[]; reports: unknown[]; geo: unknown[]; speed: unknown[] }) => c.fixes.length + c.reports.length + c.geo.length + c.speed.length;
const ids = z.array(z.string().uuid("Unknown item.")).max(1000).default([]);
const versions = z.array(z.object({ id: z.string().uuid("Unknown item."), version: z.string().max(64) })).max(500).default([]);
const choice = z.object({
  fixes: versions,
  reports: versions,
  geo: ids,
  speed: ids,
}).refine((c) => size(c) > 0, "Choose at least one item.");

// "skipped": changed or already handled by someone else since this person loaded the page.
const answer = (asked: number, done: number) => ({ ok: true, done, skipped: asked - done });

type Read = { id: string; version?: string };

/** Makes items visible to the client and says how many. With a version only when the text is still what this person read. */
async function approveItems({ fixes, reports, geo, speed }: { fixes: Read[]; reports: Read[]; geo: string[]; speed: string[] }, by: string): Promise<number> {
  let done = 0;
  for (const { id, version } of fixes) {
    // A proposed change replaces only the fields it contains.
    const set = FIX_FIELDS.map((k) => {
      const value = k === "foundOn" || k === "fixedOn" ? `(f."pending"->>'${k}')::date`
        : k === "category" || k === "status" ? `f."pending"->>'${k}'` : `NULLIF(f."pending"->'${k}', 'null'::jsonb)`;
      return `"${k}" = CASE WHEN f."pending" ? '${k}' THEN ${value} ELSE f."${k}" END`;
    }).join(", ");
    done += await run(
      `UPDATE "PortalFix" f SET ${set}, "pending" = NULL, "approval" = 'approved', "approvedAt" = NOW(), "approvedBy" = $3
       WHERE f."id" = $1 AND (f."approval" = 'draft' OR f."pending" IS NOT NULL) AND ($2::text IS NULL OR ${VERSION} = $2)`, id, version ?? null, by);
  }
  for (const { id, version } of reports) {
    const set = ["title", "note", "ai"].map((k) => `"${k}" = CASE WHEN r."pending" ? '${k}' THEN NULLIF(r."pending"->'${k}', 'null'::jsonb) ELSE r."${k}" END`).join(", ");
    // One statement, so the report and its new goals become visible together.
    const [saved] = await rows<{ n: number }>(
      `WITH "old" AS (SELECT r."id", r."siteId", COALESCE(NULLIF(r."pending"->'goals', 'null'::jsonb), r."goals", '{}'::jsonb) AS "goals" FROM "PortalReport" r
         WHERE r."id" = $1 AND (r."approval" = 'draft' OR r."pending" IS NOT NULL) AND ($2::text IS NULL OR ${REPORT_VERSION} = $2) FOR UPDATE),
       "shown" AS (UPDATE "PortalReport" r SET ${set}, "goals" = NULL, "pending" = NULL, "approval" = 'approved', "approvedAt" = NOW(), "approvedBy" = $3
         FROM "old" WHERE r."id" = "old"."id" RETURNING r."id"),
       "goal" AS (INSERT INTO "PortalGoal" ("siteId", "metric", "target") SELECT "old"."siteId", g."key", g."value"::int FROM "old" JOIN "shown" USING ("id"), jsonb_each_text("old"."goals") g
         ON CONFLICT ("siteId", "metric") DO UPDATE SET "target" = EXCLUDED."target")
       SELECT COUNT(*)::int AS "n" FROM "shown"`, id, version ?? null, by);
    done += saved.n;
  }
  for (const [table, list] of [["GeoResult", geo], ["PortalSpeed", speed]] as const) {
    if (list.length) done += await run(`UPDATE "${table}" SET "approval" = 'approved', "approvedAt" = NOW(), "approvedBy" = $2 WHERE "id" = ANY($1::text[]) AND "approval" = 'draft'`, list, by);
  }
  return done;
}

clientApprovalsRouter.post("/approve", async (request, response) => {
  const input = choice.parse(request.body), by = request.user!.email;
  const done = await approveItems(input, by);
  logger.info({ by, done }, "Client approvals: approved");
  announceApproval();
  response.json(answer(size(input), done));
});

/** Drafts are deleted; a proposed change is dropped and the client keeps seeing the old text. */
clientApprovalsRouter.post("/reject", async (request, response) => {
  const input = choice.parse(request.body), { fixes, reports, geo, speed } = input;
  let done = 0;
  for (const { id, version } of fixes) {
    done += (await run(`DELETE FROM "PortalFix" f WHERE f."id" = $1 AND f."approval" = 'draft' AND ${VERSION} = $2`, id, version))
      || (await run(`UPDATE "PortalFix" f SET "pending" = NULL WHERE f."id" = $1 AND f."pending" IS NOT NULL AND ${VERSION} = $2`, id, version));
  }
  for (const { id, version } of reports) {
    done += (await run(`DELETE FROM "PortalReport" r WHERE r."id" = $1 AND r."approval" = 'draft' AND ${REPORT_VERSION} = $2`, id, version))
      || (await run(`UPDATE "PortalReport" r SET "pending" = NULL WHERE r."id" = $1 AND r."pending" IS NOT NULL AND ${REPORT_VERSION} = $2`, id, version));
  }
  if (geo.length) done += await run(`DELETE FROM "GeoResult" WHERE "id" = ANY($1::text[]) AND "approval" = 'draft'`, geo);
  if (speed.length) done += await run(`DELETE FROM "PortalSpeed" WHERE "id" = ANY($1::text[]) AND "approval" = 'draft'`, speed);
  logger.info({ by: request.user!.email, done }, "Client approvals: rejected");
  announceApproval();
  response.json(answer(size(input), done));
});

/** Hides approved items of AI apps from the client again: back to waiting. Improvements and reports of the team are never touched. */
clientApprovalsRouter.post("/hide", async (request, response) => {
  const input = z.object({ fixes: ids, reports: ids, geo: ids, speed: ids }).parse(request.body);
  const done =
    (await run(`UPDATE "PortalFix" SET "approval" = 'draft', "approvedAt" = NULL, "approvedBy" = NULL
                WHERE "id" = ANY($1::text[]) AND "approval" = 'approved' AND "source" = 'mcp' AND "pending" IS NULL`, input.fixes))
    + (await run(`UPDATE "PortalReport" SET "approval" = 'draft', "approvedAt" = NULL, "approvedBy" = NULL
                  WHERE "id" = ANY($1::text[]) AND "approval" = 'approved' AND "source" = 'mcp' AND "pending" IS NULL`, input.reports))
    + (await run(`UPDATE "GeoResult" SET "approval" = 'draft', "approvedAt" = NULL, "approvedBy" = NULL
                  WHERE "id" = ANY($1::text[]) AND "approval" = 'approved'`, input.geo))
    + (await run(`UPDATE "PortalSpeed" SET "approval" = 'draft', "approvedAt" = NULL, "approvedBy" = NULL
                  WHERE "id" = ANY($1::text[]) AND "approval" = 'approved'`, input.speed));
  logger.info({ by: request.user!.email, done }, "Client approvals: hidden again");
  announceApproval();
  response.json(answer(size(input), done));
});
