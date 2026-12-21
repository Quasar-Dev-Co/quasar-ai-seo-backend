import { load as loadHtml } from "cheerio";

import { logger } from "../../config/logger.js";
import { prisma } from "../../lib/prisma.js";
import { googleService } from "../google/google.service.js";
import { rows, run } from "./portal.tables.js";

// Live numbers and posts for a client website, read through the Google accounts and WordPress
// sites already connected in the main app. The last good answer is kept in PortalCache: pages
// open straight away with it while a fresh one is fetched, and still work when Google is down.

export type LiveSite = { id: string; url: string; wordpressSiteId: string | null; gscSiteUrl: string | null; gaPropertyId: string | null };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FIRST_LOAD_MS = 25_000;
const RETRY_AFTER_MS = 2 * 60_000;

/** The three periods of the portal, in days. */
export const PERIODS = { "1m": 28, "3m": 91, "6m": 182 } as const;
type PerPeriod<T> = Record<keyof typeof PERIODS, T>;

export const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY));
export const hostOf = (url: string) =>
  url.replace(/^(https?:\/\/|sc-domain:)/, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase();
export const pathOf = (url: string) => url.replace(/^https?:\/\/[^/]+/, "").replace(/\/+$/, "").toLowerCase();

// ─── Cache ───

const loading = new Map<string, Promise<unknown>>();
const failedAt = new Map<string, number>();

function refresh<T>(siteId: string, key: string, load: () => Promise<T>): Promise<T | null> {
  const id = `${siteId}:${key}`;
  const busy = loading.get(id) as Promise<T | null> | undefined;
  if (busy) return busy;
  if (Date.now() - (failedAt.get(id) ?? 0) < RETRY_AFTER_MS) return Promise.resolve(null);
  const job = load()
    .then(async (data) => {
      await run(
        `INSERT INTO "PortalCache" ("siteId", "key", "data") VALUES ($1, $2, $3::jsonb)
         ON CONFLICT ("siteId", "key") DO UPDATE SET "data" = EXCLUDED."data", "fetchedAt" = NOW()`,
        siteId, key, JSON.stringify(data));
      failedAt.delete(id);
      return data;
    })
    .catch((error) => {
      failedAt.set(id, Date.now());
      logger.warn({ siteId, key, error: error instanceof Error ? error.message : error }, "Portal: live data could not be read");
      return null;
    })
    .finally(() => loading.delete(id));
  loading.set(id, job);
  return job;
}

async function cached<T>(siteId: string, key: string, maxAgeMs: number, load: () => Promise<T>): Promise<T | null> {
  const [hit] = await rows<{ data: T; fetchedAt: Date }>(
    `SELECT "data", "fetchedAt" FROM "PortalCache" WHERE "siteId" = $1 AND "key" = $2`, siteId, key);
  if (hit) {
    if (Date.now() - hit.fetchedAt.getTime() > maxAgeMs) void refresh(siteId, key, load);
    return hit.data;
  }
  // Nothing saved yet: wait for the first answer, but not forever (it is saved when it arrives).
  return Promise.race([
    refresh(siteId, key, load),
    new Promise<null>((done) => { setTimeout(() => done(null), FIRST_LOAD_MS).unref(); }),
  ]);
}

/** Forget saved answers, after a site is connected to something else. */
export async function clearLive(siteId: string): Promise<void> {
  for (const key of failedAt.keys()) if (key.startsWith(`${siteId}:`)) failedAt.delete(key);
  await run(`DELETE FROM "PortalCache" WHERE "siteId" = $1`, siteId);
}

// ─── Google Search Console ───

type Total = { seen: number; visits: number };
export type GoogleNumbers = {
  until: string;
  totals: PerPeriod<{ now: Total; prev: Total | null }>;
  weeks: Array<{ start: string } & Total>;
  months: Array<{ month: string } & Total>;
  keywords: Array<{ keyword: string; position: number; now: Total; prev: Total }>;
  pages: Array<{ url: string } & Total>;
};

const WHO = "client-portal"; // googleService does not use the user id to choose an account

async function loadGoogle(property: string): Promise<GoogleNumbers> {
  const today = isoDay(new Date());
  // Two periods of 6 months, plus a few days because Google is 2-3 days behind.
  const daily = await googleService.getSearchConsoleDaily(WHO, property, addDays(today, -2 * PERIODS["6m"] - 7), today);
  if (daily.length === 0) throw new Error("Search Console has no data for this website.");
  daily.sort((a, b) => a.date.localeCompare(b.date));
  const first = daily[0].date;
  const until = daily[daily.length - 1].date;

  const between = (from: string, to: string): Total => daily.reduce(
    (sum, d) => (d.date >= from && d.date <= to ? { seen: sum.seen + d.impressions, visits: sum.visits + d.clicks } : sum),
    { seen: 0, visits: 0 });
  const total = (days: number) => {
    const from = addDays(until, 1 - days);
    const prevFrom = addDays(from, -days);
    return { now: between(from, until), prev: first <= prevFrom ? between(prevFrom, addDays(from, -1)) : null };
  };

  const weeks: GoogleNumbers["weeks"] = [];
  for (let i = PERIODS["6m"] / 7 - 1; i >= 0; i--) {
    const start = addDays(until, -7 * i - 6);
    if (addDays(start, 6) >= first) weeks.push({ start, ...between(start, addDays(start, 6)) });
  }
  const months: GoogleNumbers["months"] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(`${until.slice(0, 7)}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - i);
    const month = isoDay(d).slice(0, 7);
    if (`${month}-31` >= first) months.push({ month, ...between(`${month}-01`, `${month}-31`) });
  }

  const from = addDays(until, -27);
  const query = (dimension: string, start: string, end: string) =>
    googleService.getSearchConsoleByDimension(WHO, property, start, end, { dimensions: [dimension], rowLimit: 5000 });
  const [queries, before, pages] = await Promise.all([
    query("query", from, until),
    query("query", addDays(from, -28), addDays(from, -1)),
    query("page", from, until),
  ]);
  const earlier = new Map(before.map((r) => [r.keys[0], r]));
  const best = <T extends { clicks: number; impressions: number }>(list: T[], n: number) =>
    [...list].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, n);

  return {
    until,
    totals: { "1m": total(PERIODS["1m"]), "3m": total(PERIODS["3m"]), "6m": total(PERIODS["6m"]) },
    weeks,
    months,
    keywords: best(queries, 8).map((r) => {
      const old = earlier.get(r.keys[0]);
      return {
        keyword: r.keys[0],
        position: r.position,
        now: { seen: r.impressions, visits: r.clicks },
        prev: { seen: old?.impressions ?? 0, visits: old?.clicks ?? 0 },
      };
    }),
    pages: best(pages, 8).map((r) => ({ url: r.keys[0], seen: r.impressions, visits: r.clicks })),
  };
}

// ─── Google Analytics: people who came from ChatGPT ───

export type ChatGptVisitors = PerPeriod<{ now: number; prev: number }>;

async function loadChatGpt(property: string): Promise<ChatGptVisitors> {
  const count = async (days: number) => {
    const report = await googleService.getAnalyticsReport(WHO, property, {
      startDate: `${days}daysAgo`,
      endDate: "yesterday",
      prevStartDate: `${2 * days}daysAgo`,
      prevEndDate: `${days + 1}daysAgo`,
      dimensions: ["sessionSource"],
      metrics: ["totalUsers"],
      limit: 100,
      dimensionFilter: { fieldName: "sessionSource", stringFilter: { value: "chatgpt", matchType: "CONTAINS" } },
    });
    // With two date ranges, Google adds which range a row belongs to as the last dimension.
    const sum = (range: string) => report.rows
      .filter((r) => r.dimensionValues[r.dimensionValues.length - 1] === range)
      .reduce((n, r) => n + r.metricValues[0], 0);
    return { now: sum("date_range_0"), prev: sum("date_range_1") };
  };
  const [one, three, six] = await Promise.all([count(PERIODS["1m"]), count(PERIODS["3m"]), count(PERIODS["6m"])]);
  return { "1m": one, "3m": three, "6m": six };
}

// ─── WordPress: what is online and what is scheduled ───

export type SitePosts = {
  published: Array<{ id: number; title: string; url: string; image: string | null; date: string }>;
  scheduled: Array<{ id: number; title: string; date: string }>;
};
type PluginPost = { id: number; title: string; date: string; permalink: string; featured_img: string | null };

const plainText = (html: string) => loadHtml(`<p>${html}</p>`).text().trim();
const webUrl = (value: string | null) => (value && /^https?:\/\//i.test(value) ? value : null);

async function loadPosts(wordpressSiteId: string): Promise<SitePosts> {
  const site = await prisma.wordPressSite.findUnique({ where: { id: wordpressSiteId }, select: { siteUrl: true, token: true } });
  if (!site) throw new Error("This WordPress site is no longer connected in the main app.");
  const page = async (status: string, n: number): Promise<PluginPost[]> => {
    const res = await fetch(
      `${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1/posts?status=${status}&per_page=100&page=${n}`,
      { headers: { "X-Quasar-Token": site.token }, signal: AbortSignal.timeout(45_000) });
    if (!res.ok) throw new Error(`WordPress answered HTTP ${res.status}.`);
    return ((await res.json()) as { posts?: PluginPost[] }).posts ?? [];
  };

  const today = isoDay(new Date());
  const oldest = addDays(today, -PERIODS["6m"] - 7);
  const recent = async () => {
    const found: PluginPost[] = [];
    for (let n = 1; n <= 5; n++) {
      const batch = await page("publish", n);
      found.push(...batch.filter((p) => p.date.slice(0, 10) >= oldest));
      if (batch.length < 100 || batch[batch.length - 1].date.slice(0, 10) < oldest) break;
    }
    return found;
  };
  const [published, future] = await Promise.all([recent(), page("future", 1)]);
  return {
    published: published.map((p) => ({
      id: p.id,
      title: plainText(p.title),
      url: webUrl(p.permalink) ?? site.siteUrl,
      image: webUrl(p.featured_img),
      date: p.date.slice(0, 10),
    })),
    scheduled: future
      .map((p) => ({ id: p.id, title: plainText(p.title), date: p.date.slice(0, 10) }))
      .filter((p) => p.date >= today),
  };
}

// ─── Everything for one website ───

export type Live = { google: GoogleNumbers | null; chatgpt: ChatGptVisitors | null; posts: SitePosts | null };

export async function liveData(site: LiveSite): Promise<Live> {
  const [google, chatgpt, posts] = await Promise.all([
    site.gscSiteUrl ? cached(site.id, "google", 6 * HOUR, () => loadGoogle(site.gscSiteUrl!)) : null,
    site.gaPropertyId ? cached(site.id, "chatgpt", 12 * HOUR, () => loadChatGpt(site.gaPropertyId!)) : null,
    site.wordpressSiteId ? cached(site.id, "posts", HOUR, () => loadPosts(site.wordpressSiteId!)) : null,
  ]);
  return { google, chatgpt, posts };
}

// ─── Finding the right Google properties for a website ───

export async function googleOptions(): Promise<{ searchConsole: string[]; analytics: Array<{ id: string; name: string; urls: string[] }> }> {
  const [sites, properties] = await Promise.all([
    googleService.getSearchConsoleSites(WHO).catch(() => []),
    googleService.getAnalyticsProperties(WHO).catch(() => []),
  ]);
  return {
    searchConsole: sites.map((s) => s.siteUrl),
    analytics: properties.map((p) => ({ id: p.propertyId, name: p.displayName, urls: p.websiteUrls })),
  };
}

export async function matchGoogle(url: string): Promise<{ gscSiteUrl: string | null; gaPropertyId: string | null }> {
  const options = await googleOptions();
  const host = hostOf(url);
  const path = pathOf(url);
  // A site in a subfolder needs its own property; the whole domain's numbers include other sites.
  const candidates = options.searchConsole.filter((p) =>
    hostOf(p) === host && (p.startsWith("sc-domain:") ? !path : pathOf(p) === path));
  // http/https/www variants can all exist while only one has the data.
  const today = isoDay(new Date());
  const seen = await Promise.all(candidates.map((p) => googleService
    .getSearchConsoleDaily(WHO, p, addDays(today, -60), today)
    .then((days) => days.reduce((n, d) => n + d.impressions, 0), () => -1)));
  return {
    gscSiteUrl: candidates[seen.indexOf(Math.max(...seen))] ?? null,
    gaPropertyId: options.analytics.find((p) => p.urls.some((u) => hostOf(u) === host && pathOf(u) === path))?.id ?? null,
  };
}
