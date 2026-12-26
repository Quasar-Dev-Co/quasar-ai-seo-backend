import { googleService } from "../google/google.service.js";
import { hostOf, isoDay, pathOf } from "./portal.live.js";
import { rows } from "./portal.tables.js";

// The AI answer figures of a client website, measured by Google and in the form of a monthly report
// (Results → AI answers). Search Console counts how often AI Overviews and AI Mode showed the website;
// its API gives those numbers apart from normal Google results since December 2026 (scope "generativeAi").

/** Google has no AI numbers from before this day. */
const AI_SINCE = "2026-05-18";
const DAYS = 28;
const WEEKS = 26;
const PAGES = 8;
const WHO = "client-portal"; // googleService does not use the user id to choose an account

const addDays = (day: string, n: number) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000));
const pageKey = (url: string) => `${hostOf(url)}${pathOf(url.replace(/[?#].*$/, ""))}`;
const sayDay = (day: string, language: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(language, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** A readable title from the address, because Search Console knows no page titles. */
function titleOf(url: string): string {
  const path = pathOf(url.replace(/[?#].*$/, "")), last = path.split("/").pop() ?? "";
  let text = last;
  try { text = decodeURIComponent(last); } catch { /* keep it as it is */ }
  text = text.replace(/\.[a-z]{2,5}$/, "").replace(/[-_]+/g, " ").trim();
  return text ? text[0].toUpperCase() + text.slice(1) : path || url;
}

/** A quarter more than now, rounded up to two figures: 1088 → 1400. */
function goalAbove(now: number): number | undefined {
  if (now < 1) return undefined;
  const aim = now * 1.25, step = 10 ** Math.max(0, Math.floor(Math.log10(aim)) - 1);
  return Math.ceil(aim / step) * step;
}

export async function aiAnswerFigures(siteId: string, reportDate?: string) {
  const [site] = await rows<{ url: string; gsc: string | null; ga: string | null }>(
    `SELECT "url", "gscSiteUrl" AS "gsc", "gaPropertyId" AS "ga" FROM "PortalSite" WHERE "id" = $1`, siteId);
  if (!site.gsc) throw new Error(`${site.url} has no Search Console property connected in the client portal, so its AI answers cannot be measured. Tell the user to connect it.`);
  const property = site.gsc;

  // Days without data are left out by Google, so the last day with any Google data is the last measured day.
  const all = await googleService.getSearchConsoleDaily(WHO, property, AI_SINCE, reportDate ?? isoDay(new Date()));
  if (!all.length) throw new Error(`Search Console has no data for ${site.url} yet.`);
  all.sort((a, b) => a.date.localeCompare(b.date));
  const until = all[all.length - 1].date;
  if (reportDate && reportDate !== until) throw new Error(`Search Console has no data for ${reportDate} yet or any more. The last measured day up to then is ${until}: use that as report_date.`);

  const from = addDays(until, 1 - DAYS), prevUntil = addDays(from, -1), prevFrom = addDays(from, -DAYS);
  const prevMeasured = all[0].date <= prevFrom;
  const pagesOf = (start: string, end: string) =>
    googleService.getSearchConsoleByDimension(WHO, property, start, end, { dimensions: ["page"], rowLimit: 5000, scope: "generativeAi" });
  const [daily, pagesNow, pagesPrev, visitors] = await Promise.all([
    googleService.getSearchConsoleDaily(WHO, property, AI_SINCE, until, undefined, undefined, "generativeAi"),
    pagesOf(from, until),
    prevMeasured ? pagesOf(prevFrom, prevUntil) : [],
    site.ga ? chatGptVisitors(site.ga, { from, until, prevFrom, prevUntil }).catch(() => null) : null,
  ]);
  const seen = (start: string, end: string) => daily.reduce((n, d) => (d.date >= start && d.date <= end ? n + d.impressions : n), 0);
  const now = seen(from, until);

  // Whole weeks only, Monday to Sunday: half a week looks like a fall in the chart.
  const weekday = (new Date(`${until}T00:00:00Z`).getUTCDay() + 6) % 7;
  const lastMonday = addDays(until, weekday === 6 ? -6 : -weekday - 7);
  const weekly: Array<{ start: string; value: number }> = [];
  for (let i = WEEKS - 1; i >= 0; i--) {
    const start = addDays(lastMonday, -7 * i);
    if (start >= all[0].date) weekly.push({ start, value: seen(start, addDays(start, 6)) });
  }

  // The same page can be listed with www, http or a #part.
  const add = (list: Array<{ keys: string[]; impressions: number }>) => {
    const pages = new Map<string, { url: string; seen: number; most: number }>();
    for (const { keys: [url], impressions } of list) {
      const key = pageKey(url), page = pages.get(key) ?? { url: "", seen: 0, most: -1 };
      page.seen += impressions;
      if (impressions > page.most) Object.assign(page, { url: url.replace(/#.*$/, ""), most: impressions });
      pages.set(key, page);
    }
    return pages;
  };
  const current = add(pagesNow), before = add(pagesPrev), home = pageKey(site.url);
  const others = [...current].filter(([key, p]) => key !== home && p.seen > 0).sort((a, b) => b[1].seen - a[1].seen).slice(0, PAGES - 1);
  const titles = new Set<string>();
  const pages = [[home, { url: current.get(home)?.url ?? site.url, seen: current.get(home)?.seen ?? 0 }] as const, ...others].map(([key, p]) => {
    let title = key === home ? "Homepage" : titleOf(p.url);
    if (titles.has(title)) title = `${title} (${pathOf(p.url)})`;
    titles.add(title);
    return { title, url: p.url, now: p.seen, ...(prevMeasured ? { prev: before.get(key)?.seen ?? 0 } : {}) };
  });

  const google = all.filter((d) => d.date >= from).reduce((sum, d) => ({ impr: sum.impr + d.impressions, clicks: sum.clicks + d.clicks }), { impr: 0, clicks: 0 });
  const goals = await rows<{ metric: string }>(`SELECT "metric" FROM "PortalGoal" WHERE "siteId" = $1`, siteId);
  const suggested = Object.fromEntries(Object.entries({ ai: now, ...google })
    .filter(([metric]) => !goals.some((g) => g.metric === metric)).map(([metric, n]) => [metric, goalAbove(n)]).filter(([, n]) => n));

  const source = (nl: boolean) => {
    const day = sayDay(until, nl ? "nl-NL" : "en-GB");
    return nl
      ? `Cijfers uit Google Search Console (AI-overzichten en AI-modus)${visitors ? " en Google Analytics" : ""}: 28 dagen tot en met ${day}${prevMeasured ? ", vergeleken met de 28 dagen ervoor" : ""}.`
      : `Figures from Google Search Console (AI Overviews and AI Mode)${visitors ? " and Google Analytics" : ""}: 28 days up to and including ${day}${prevMeasured ? ", compared with the 28 days before" : ""}.`;
  };
  return {
    site: site.url,
    report_date: until,
    period: { from, until, prev_from: prevFrom, prev_until: prevUntil },
    ai: { now, ...(prevMeasured ? { prev: seen(prevFrom, prevUntil) } : {}), ...(visitors ? { chatgpt: visitors } : {}), weekly, pages },
    source_note: { nl: source(true), en: source(false) },
    google_28_days: google,
    suggested_goals: suggested,
    not_measured: [
      ...(prevMeasured ? [] : [`prev: Search Console has data from ${all[0].date} only`]),
      ...(weekly.length >= 4 ? [] : [`weekly: only ${weekly.length} whole weeks have data`]),
      ...(visitors ? [] : [site.ga ? "chatgpt: Analytics did not answer, try again" : "chatgpt: no Analytics connected to this website"]),
    ],
  };
}

/** People who came from ChatGPT, counted the way the portal does. */
async function chatGptVisitors(property: string, p: { from: string; until: string; prevFrom: string; prevUntil: string }): Promise<[number, number]> {
  const report = await googleService.getAnalyticsReport(WHO, property, {
    startDate: p.from, endDate: p.until, prevStartDate: p.prevFrom, prevEndDate: p.prevUntil,
    dimensions: ["sessionSource"], metrics: ["totalUsers"], limit: 100,
    dimensionFilter: { fieldName: "sessionSource", stringFilter: { value: "chatgpt", matchType: "CONTAINS" } },
  });
  const sum = (range: string) => report.rows.filter((r) => r.dimensionValues[r.dimensionValues.length - 1] === range).reduce((n, r) => n + r.metricValues[0], 0);
  return [sum("date_range_0"), sum("date_range_1")];
}
