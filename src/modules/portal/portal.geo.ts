import { PERIODS } from "./portal.live.js";
import { rows } from "./portal.tables.js";

// AI answers (GEO): how often AI platforms name a client, from the checks in "GeoResult". The portal
// and the MCP tool geo_report use the same function, so they always show the same numbers.

export const GEO_PLATFORMS = ["chatgpt", "google_ai", "perplexity", "gemini", "other"] as const;
export type GeoPlatform = (typeof GEO_PLATFORMS)[number];
export type Approval = "draft" | "approved";

const rate = (mentions: number, checks: number) => (checks ? Math.round((mentions / checks) * 1000) / 10 : 0);

export async function geoSummary(siteId: string, days: number, approval?: Approval) {
  const found = await rows<{ platform: GeoPlatform; checks: number; mentions: number }>(
    `SELECT "platform", COUNT(*)::int AS "checks", (COUNT(*) FILTER (WHERE "mentioned"))::int AS "mentions" FROM "GeoResult"
     WHERE "siteId" = $1 AND "checkedAt" > NOW() - $2::int * INTERVAL '1 day' AND ($3::text IS NULL OR "approval" = $3)
     GROUP BY "platform" ORDER BY COUNT(*) DESC, "platform"`, siteId, days, approval ?? null);
  const checks = found.reduce((n, p) => n + p.checks, 0), mentions = found.reduce((n, p) => n + p.mentions, 0);
  return { checks, mentions, rate: rate(mentions, checks), platforms: found.map((p) => ({ ...p, rate: rate(p.mentions, p.checks) })) };
}

/** What the client sees: approved checks only. Null when there are none, so the page can say so. */
export async function geoForPortal(siteId: string) {
  const latest = await rows<{ id: string; query: string; platform: GeoPlatform; mentioned: boolean; position: number | null; citedUrl: string | null; excerpt: string | null; at: Date }>(
    `SELECT "id", "query", "platform", "mentioned", "position", "citedUrl", LEFT("answerExcerpt", 400) AS "excerpt", "checkedAt" AS "at" FROM "GeoResult"
     WHERE "siteId" = $1 AND "approval" = 'approved' ORDER BY "checkedAt" DESC, "id" LIMIT 30`, siteId);
  if (!latest.length) return null;
  const periods = await Promise.all(Object.entries(PERIODS).map(async ([key, days]) => [key, await geoSummary(siteId, days, "approved")] as const));
  return { periods: Object.fromEntries(periods), latest };
}
