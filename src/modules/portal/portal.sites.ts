import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

import { env } from "../../config/env.js";
import { AuthError } from "../auth/auth.service.js";
import type { PortalPerson } from "./portal.auth.js";
import { portalKey } from "./portal.config.js";
import { geoForPortal } from "./portal.geo.js";
import { hostOf, isoDay, liveData, matchGoogle, type LiveSite } from "./portal.live.js";
import { speedForPortal } from "./portal.speed.js";
import { rows, run } from "./portal.tables.js";

export type Text = { nl: string; en?: string };
export type SiteRow = LiveSite & { slug: string; name: string; active: boolean };

/** Figures from the monthly report; Google has no API for how often its AI answers show a website. */
export type AiFigures = {
  now?: number;
  prev?: number | null;
  chatgpt?: [number, number] | null;
  weekly?: Array<{ start: string; value: number | null }> | null;
  pages?: Array<{ title: string; url?: string | null; now: number; prev?: number | null }> | null;
  checks?: Array<{ question: string; aio: [string, Text] | null; gpt: [string, Text] | null; google: [string, Text] | null }> | null;
};

export const SITE = `s."id", s."slug", s."name", s."url", s."wordpressSiteId", s."gscSiteUrl", s."gaPropertyId", s."active"`;
/** A date column as plain YYYY-MM-DD, without time zone surprises. */
const DAY = (column: string) => `TO_CHAR("${column}", 'YYYY-MM-DD') AS "${column}"`;

const WORKS = (l: string) => `${l}."active" AND (${l}."expiresAt" IS NULL OR ${l}."expiresAt" > NOW())`;
/** Ids of the working links that show website $1: its own links, and the other links of the same email addresses. */
export const LINKS_FOR_SITE = `SELECT a."id" FROM "PortalLink" a WHERE ${WORKS("a")} AND EXISTS (
  SELECT 1 FROM "PortalLink" b WHERE b."siteId" = $1 AND ${WORKS("b")} AND LOWER(b."email") = LOWER(a."email"))`;

export function sitesFor(person: PortalPerson): Promise<SiteRow[]> {
  // Someone with a link sees every website that has a working link for the same email address, the one of this link first.
  if (person.siteId) {
    return rows<SiteRow>(
      `SELECT ${SITE} FROM "PortalSite" s WHERE s."active" AND (s."id" = $1 OR EXISTS (
         SELECT 1 FROM "PortalLink" l WHERE l."siteId" = s."id" AND ${WORKS("l")} AND LOWER(l."email") = LOWER($2)))
       ORDER BY (s."id" = $1) DESC, s."name"`, person.siteId, person.email);
  }
  return person.role === "team"
    ? rows<SiteRow>(`SELECT ${SITE} FROM "PortalSite" s WHERE s."active" ORDER BY s."name"`)
    : rows<SiteRow>(
      `SELECT ${SITE} FROM "PortalSite" s JOIN "PortalMember" m ON m."siteId" = s."id"
       WHERE m."userId" = $1 AND s."active" ORDER BY s."name"`, person.id);
}

/**
 * The website, if this person may see it. Otherwise the same "not found" as a website that does not exist.
 * Found by its id (what the portal uses in its addresses) or by its slug (older versions of the portal).
 */
export async function siteFor(person: PortalPerson, key: string): Promise<SiteRow> {
  const site = (await sitesFor(person)).find((s) => s.id === key || s.slug === key);
  if (!site) throw new AuthError("Website not found.", 404);
  return site;
}

/** Adds a website to the portal and connects it to its Google data. */
export async function addSite(input: { name: string; url: string; wordpressSiteId: string | null }) {
  const base = hostOf(input.url).replace(/\.[a-z.]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "site";
  const taken = new Set((await rows<{ slug: string }>(`SELECT "slug" FROM "PortalSite"`)).map((r) => r.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  const google = await matchGoogle(input.url);
  const id = randomUUID();
  await run(
    `INSERT INTO "PortalSite" ("id", "slug", "name", "url", "wordpressSiteId", "gscSiteUrl", "gaPropertyId") VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    id, slug, input.name, input.url, input.wordpressSiteId, google.gscSiteUrl, google.gaPropertyId);
  // Start reading now, so the first visit is fast.
  void liveData({ id, url: input.url, wordpressSiteId: input.wordpressSiteId, ...google }).catch(() => undefined);
  return { id, slug, ...google };
}

// ─── Links to report files ───
// A plain link in the browser cannot send a login, so it carries a signature that expires.

const LINK_HOURS = 12;
const signature = (reportId: string, expires: number) =>
  createHmac("sha256", portalKey("file")).update(`${reportId}:${expires}`).digest("base64url");

function fileLink(reportId: string): string {
  // Rounded to the hour, so reloading the page gives the same link.
  const expires = (Math.floor(Date.now() / 3_600_000) + LINK_HOURS) * 3600;
  return `${env.APP_URL.replace(/\/+$/, "")}/api/portal/reports/${reportId}/file?expires=${expires}&signature=${signature(reportId, expires)}`;
}

export function fileLinkValid(reportId: string, expires: number, given: string): boolean {
  if (!Number.isInteger(expires) || expires * 1000 < Date.now()) return false;
  const a = Buffer.from(signature(reportId, expires));
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ─── Parts of a website's page ───

type ReportRow = {
  id: string; reportDate: string; title: Text | null; note: Text | null; ai: AiFigures | null; fileKey: string | null; fileName: string | null;
};

/** Approved ones only, like listFixes. */
export async function listReports(siteId: string) {
  const list = await rows<ReportRow>(
    `SELECT "id", ${DAY("reportDate")}, "title", "note", "ai", "fileKey", "fileName" FROM "PortalReport"
     WHERE "siteId" = $1 AND "approval" = 'approved' ORDER BY "PortalReport"."reportDate" DESC`, siteId);
  return list.map(({ fileKey, ...report }) => ({ ...report, file: fileKey ? fileLink(report.id) : null }));
}

type FixRow = {
  id: string; category: string; status: string; title: Text; was: Text | null; now: Text | null; impact: Text | null;
  foundOn: string; fixedOn: string | null;
};
/** Approved ones only: drafts from AI apps wait under Client approvals in the main dashboard. */
export const listFixes = (siteId: string) => rows<FixRow>(
  `SELECT "id", "category", "status", "title", "was", "now", "impact", ${DAY("foundOn")}, ${DAY("fixedOn")} FROM "PortalFix"
   WHERE "siteId" = $1 AND "approval" = 'approved' ORDER BY "PortalFix"."fixedOn" DESC NULLS LAST, "createdAt" DESC, "id"`, siteId);

type ContentRow = {
  id: string; wpPostId: number | null; title: string; kind: string; status: string; publishOn: string; link: string | null;
  approvedAt: Date | null; approvedBy: string | null;
};
export const listContent = (siteId: string) => rows<ContentRow>(
  `SELECT "id", "wpPostId", "title", "kind", "status", ${DAY("publishOn")}, "link", "approvedAt", "approvedBy" FROM "PortalContent"
   WHERE "siteId" = $1 ORDER BY "PortalContent"."publishOn", "createdAt"`, siteId);

export async function listThreads(siteId: string) {
  const [threads, messages] = await Promise.all([
    rows<{ id: string; type: string; status: string; title: string; linked: string | null; teamReadAt: Date | null; clientReadAt: Date | null }>(
      `SELECT "id", "type", "status", "title", "linked", "teamReadAt", "clientReadAt" FROM "PortalThread" WHERE "siteId" = $1 ORDER BY "createdAt" DESC`, siteId),
    rows<{ id: string; threadId: string; fromTeam: boolean; authorName: string; body: string; createdAt: Date }>(
      `SELECT m."id", m."threadId", m."fromTeam", m."authorName", m."body", m."createdAt" FROM "PortalMessage" m
       JOIN "PortalThread" t ON t."id" = m."threadId" WHERE t."siteId" = $1 ORDER BY m."createdAt", m."id"`, siteId),
  ]);
  return threads.map(({ teamReadAt, clientReadAt, ...t }) => ({
    ...t,
    // Live chat: when the other side last read this question, for "Seen".
    seenByTeam: teamReadAt, seenByClient: clientReadAt,
    messages: messages
      .filter((m) => m.threadId === t.id)
      .map((m) => ({ id: m.id, from: m.fromTeam ? "team" : "client", name: m.authorName, text: m.body, at: m.createdAt })),
  }));
}

/** Everything the portal shows for one website. */
export async function sitePage(site: SiteRow) {
  const [live, reports, fixes, goals, content, threads, geo, speed] = await Promise.all([
    liveData(site),
    listReports(site.id),
    listFixes(site.id),
    rows<{ metric: string; target: number }>(`SELECT "metric", "target" FROM "PortalGoal" WHERE "siteId" = $1`, site.id),
    listContent(site.id),
    listThreads(site.id),
    geoForPortal(site.id),
    speedForPortal(site.id),
  ]);

  const online = new Set(live.posts?.published.map((p) => p.id));
  const planned = new Map(content.filter((c) => c.wpPostId).map((c) => [c.wpPostId, c]));
  const scheduled = [
    // Once an article is online it is listed there, not here.
    ...content.filter((c) => !(c.wpPostId && online.has(c.wpPostId))).map((c) => ({
      id: c.id, title: c.title, kind: c.kind, date: c.publishOn, link: c.link,
      status: c.status === "review" && c.approvedAt ? "scheduled" : c.status,
    })),
    ...(live.posts?.scheduled ?? []).filter((p) => !planned.has(p.id)).map((p) => ({
      id: `wp-${p.id}`, title: p.title, kind: "article", date: p.date, link: null, status: "scheduled",
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const aiReport = reports.find((r) => r.ai);
  return {
    id: site.id,
    name: site.name,
    url: site.url,
    connected: { google: Boolean(site.gscSiteUrl), posts: Boolean(site.wordpressSiteId) },
    updated: live.google?.until ?? isoDay(new Date()),
    google: live.google,
    chatgpt: live.chatgpt,
    ai: aiReport ? { date: aiReport.reportDate, ...aiReport.ai } : null,
    geo,
    reports: reports.map(({ ai: _ai, ...report }) => report),
    goals: Object.fromEntries(goals.map((g) => [g.metric, g.target])),
    fixes,
    speed,
    scheduled,
    published: live.posts
      ? live.posts.published.map((p) => ({ ...p, kind: planned.get(p.id)?.kind ?? "article" }))
      : null,
    threads,
  };
}
