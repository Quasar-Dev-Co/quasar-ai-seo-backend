import * as cheerio from "cheerio";

// After an SEO title / meta description is saved: does the live page show it, and if
// not, why. Two copies of the page are read: a fresh one (a cache-busting query, so
// WordPress renders it now) and the normal address (what visitors and Google get).
// Fresh copy old  → WordPress itself still renders the old value (custom page design on
//                   an older plugin, SEO plugin we can't write, theme sets the title).
// Fresh new, normal old → a page cache still serves the old copy.

export type LiveSeo = { title: string; description: string };

export type LiveRead =
  | { ok: true; status: number; seo: LiveSeo; cache: string | null; html: string }
  | { ok: false; reason: string };

const UA = "Mozilla/5.0 (compatible; QuasarSEOCheck/1.0; +https://seo.quasarasoft.com)";

/** Reads one copy of a page. `fresh` adds a query that page caches don't have stored. */
export async function readLivePage(url: string, fresh: boolean): Promise<LiveRead> {
  if (!/^https?:\/\//i.test(url)) return { ok: false, reason: "the post has no public address" };
  const target = fresh ? `${url}${url.includes("?") ? "&" : "?"}quasar_check=${Date.now()}` : url;
  let res: Response;
  try {
    res = await fetch(target, {
      headers: { "User-Agent": UA, Accept: "text/html", ...(fresh ? { "Cache-Control": "no-cache", Pragma: "no-cache" } : {}) },
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    const e = error as { name?: string; message?: string };
    return { ok: false, reason: e?.name === "TimeoutError" ? "the page did not load within 15 seconds" : `the page could not be loaded (${e?.message || "network error"})` };
  }
  const html = await res.text().catch(() => "");
  if (!res.ok) {
    const blocked = res.status === 403 || res.status === 429 || res.status === 503;
    return { ok: false, reason: `the page answered HTTP ${res.status}${blocked ? " (the site or its firewall blocks automated visits)" : ""}` };
  }
  const $ = cheerio.load(html);
  const title = ($("head > title").first().text() || $("title").first().text()).trim();
  const description = ($('meta[name="description" i]').first().attr("content") ?? "").trim();
  return { ok: true, status: res.status, seo: { title, description }, cache: detectCache(res.headers, html), html };
}

/** Which page cache served a response, from its headers or the comment cache plugins add. */
export function detectCache(headers: Headers, html: string): string | null {
  const h = (name: string) => headers.get(name) ?? "";
  const found: string[] = [];
  if (h("x-litespeed-cache")) found.push(`LiteSpeed Cache (${h("x-litespeed-cache")})`);
  if (h("cf-cache-status")) found.push(`Cloudflare (${h("cf-cache-status")})`);
  if (h("x-proxy-cache")) found.push(`server cache (${h("x-proxy-cache")})`);
  if (h("x-kinsta-cache")) found.push(`Kinsta cache (${h("x-kinsta-cache")})`);
  if (h("x-cache")) found.push(`CDN/Varnish cache (${h("x-cache")})`);
  if (h("x-wpe-cached") || h("x-cacheable")) found.push("WP Engine cache");
  if (/WP Rocket/i.test(html)) found.push("WP Rocket");
  if (/W3 Total Cache/i.test(html)) found.push("W3 Total Cache");
  if (/WP-Super-Cache|WP Super Cache/i.test(html)) found.push("WP Super Cache");
  if (/WP Fastest Cache/i.test(html)) found.push("WP Fastest Cache");
  return found.length ? found.join(", ") : null;
}

/** Compares how browsers show text: entities decoded, curly quotes/dashes plain, spaces collapsed. */
export function sameText(a: string, b: string): boolean {
  return norm(a) === norm(b);
}

export function containsText(haystack: string, needle: string): boolean {
  return !!norm(needle) && norm(haystack).includes(norm(needle));
}

function norm(s: string): string {
  return s
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export type SeoExpectation = { title?: string; description?: string };

export type LiveVerdict =
  | { state: "visible" }
  | { state: "not_public"; status: string }
  | { state: "unchecked"; reason: string }
  | { state: "cached"; cache: string | null; live: LiveSeo }
  | { state: "not_rendered"; live: LiveSeo; wrong: Array<"title" | "description"> };

/** What the live page shows for the values that were just saved. */
export async function verifySeoLive(url: string, postStatus: string, expected: SeoExpectation): Promise<LiveVerdict> {
  if (postStatus && postStatus !== "publish") return { state: "not_public", status: postStatus };
  const wants = (seo: LiveSeo) => {
    const wrong: Array<"title" | "description"> = [];
    if (expected.title !== undefined && expected.title.trim() && !sameText(seo.title, expected.title) && !containsText(seo.title, expected.title)) wrong.push("title");
    if (expected.description !== undefined && expected.description.trim() && !sameText(seo.description, expected.description)) wrong.push("description");
    return wrong;
  };
  const fresh = await readLivePage(url, true);
  if (!fresh.ok) return { state: "unchecked", reason: fresh.reason };
  const wrongFresh = wants(fresh.seo);
  if (wrongFresh.length) return { state: "not_rendered", live: fresh.seo, wrong: wrongFresh };
  const normal = await readLivePage(url, false);
  if (normal.ok && wants(normal.seo).length) return { state: "cached", cache: normal.cache, live: normal.seo };
  return { state: "visible" };
}
