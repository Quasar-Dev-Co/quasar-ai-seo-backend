import { explainNetworkFailure, explainWpFailure, readWpError } from "../../lib/wp-errors.js";
import { verifySeoLive, type LiveVerdict } from "../../lib/wp-live-check.js";

// SEO title / meta description / focus keyword of one post or page, for MCP Chat's
// update_post_meta and fix_seo (and the admin MCP's wp_update_seo / wp_fix_seo).
//
// Plugin 2.2.2+ writes the values to every place a page can read them from (Custom Web
// Render, Yoast, Rank Math, SEOPress...) and returns what the page now uses. Older
// plugins only know the Yoast and Rank Math fields, so those are sent too.
// After saving, the live page is read: the reply says "live" only when the page shows
// the new values, and otherwise names the exact reason and what to do.

export const SEO_PLUGIN_ZIP = "quasar-ai-seo-2.2.2.zip";

type Site = { siteUrl: string; token: string };

export type SeoInput = {
  title?: string;
  excerpt?: string;
  slug?: string;
  seoTitle?: string;
  seoDescription?: string;
  focusKeyword?: string;
};

type SeoState = {
  plugin: string;
  supported: boolean;
  custom_render: boolean;
  title: string;
  description: string;
  focus_keyword: string;
};

type MetaReply = {
  updated?: Record<string, { old?: string; new?: string }>;
  permalink?: string;
  post_status?: string;
  seo?: SeoState;
  seo_written_to?: string[];
  cache_purged?: string[];
  plugin_version?: string;
};

const PLUGIN_NAMES: Record<string, string> = {
  yoast: "Yoast SEO", rankmath: "Rank Math", seopress: "SEOPress", aioseo: "All in One SEO", seoframework: "The SEO Framework", squirrly: "Squirrly SEO",
};
const STORE_NAMES: Record<string, string> = { cwr: "Custom Web Render", ...PLUGIN_NAMES };

const api = (site: Site, path: string) => `${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1${path}`;
const headers = (site: Site) => ({ "X-Quasar-Token": site.token, "Content-Type": "application/json" });

/** The plugin request body: the 2.2.2 fields plus the Yoast/Rank Math names older plugins understand. */
export function seoRequestBody(input: SeoInput): Record<string, string> {
  const body: Record<string, string> = {};
  if (input.title) body.title = input.title;
  if (input.excerpt !== undefined) body.excerpt = input.excerpt;
  if (input.slug) body.slug = input.slug;
  if (input.seoTitle !== undefined) Object.assign(body, { seo_title: input.seoTitle, yoast_title: input.seoTitle, rankmath_title: input.seoTitle });
  if (input.seoDescription !== undefined) Object.assign(body, { seo_description: input.seoDescription, yoast_description: input.seoDescription, rankmath_description: input.seoDescription });
  if (input.focusKeyword !== undefined) Object.assign(body, { focus_keyword: input.focusKeyword, yoast_focus_keyword: input.focusKeyword, rankmath_focus_keyword: input.focusKeyword });
  return body;
}

/** Reads SEO arguments under any of the names the tools and older prompts use. */
export function seoInputFromArgs(args: Record<string, unknown>): SeoInput {
  const pick = (...names: string[]) => {
    for (const n of names) {
      const v = args[n];
      if (typeof v === "string" && v.trim() !== "") return v;
    }
    return undefined;
  };
  return {
    title: pick("title"),
    excerpt: typeof args.excerpt === "string" ? args.excerpt : undefined,
    slug: pick("slug"),
    seoTitle: pick("seoTitle", "seo_title", "metaTitle", "meta_title", "yoastTitle", "yoast_title", "rankmathTitle", "rankmath_title"),
    seoDescription: pick("metaDescription", "meta_description", "seoDescription", "seo_description", "yoastDescription", "yoast_description", "rankmathDescription", "rankmath_description"),
    focusKeyword: pick("focusKeyword", "focus_keyword", "yoastFocusKeyword", "yoast_focus_keyword", "rankmathFocusKeyword", "rankmath_focus_keyword"),
  };
}

async function customRenderOn(site: Site, postId: number): Promise<boolean | null> {
  const res = await fetch(api(site, `/posts/${postId}/custom-render`), { headers: headers(site), signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res?.ok) return null;
  const data = (await res.json().catch(() => null)) as { enabled?: boolean; html?: string } | null;
  return data?.enabled === true && !!data.html?.trim();
}

const quote = (s: string | undefined) => (s ? `"${s}"` : "(empty)");

function changeLines(reply: MetaReply): string[] {
  const label: Record<string, string> = {
    title: "Post title", excerpt: "Excerpt", slug: "Slug", seo_title: "SEO title", seo_description: "Meta description", focus_keyword: "Focus keyword",
    yoast_title: "Yoast SEO title", yoast_description: "Yoast meta description", yoast_focus_keyword: "Yoast focus keyword",
    rankmath_title: "Rank Math SEO title", rankmath_description: "Rank Math meta description", rankmath_focus_keyword: "Rank Math focus keyword",
  };
  return Object.entries(reply.updated ?? {}).map(([k, c]) => `- ${label[k] ?? k}: ${quote(c.old)} → ${quote(c.new)}`);
}

/** Why the fresh page still shows the old value, and what to do about it. */
async function explainNotRendered(site: Site, postId: number, reply: MetaReply, verdict: Extract<LiveVerdict, { state: "not_rendered" }>, input: SeoInput): Promise<{ reason: string; fix: string }> {
  const what = verdict.wrong.map((w) => (w === "title" ? "SEO title" : "meta description")).join(" and ");
  const seo = reply.seo;
  if (!seo) {
    // Plugin before 2.2.2: it wrote only the Yoast / Rank Math fields.
    const custom = await customRenderOn(site, postId);
    if (custom) {
      return {
        reason: `This page uses a Quasar custom page design (Custom Web Render). That design shows its own SEO title and description, and the Quasar AI SEO plugin on this site is older than 2.2.2, which only updates the Yoast/Rank Math fields — not the custom design's ${what}.`,
        fix: `Install Quasar AI SEO plugin 2.2.2 (${SEO_PLUGIN_ZIP}) on ${site.siteUrl}: WordPress → Plugins → Add New → Upload Plugin → Replace current with uploaded. Then run this change again. Or set it by hand in WordPress → Custom Web Render → this page → SEO.`,
      };
    }
    return {
      reason: `The Quasar AI SEO plugin on this site is older than 2.2.2 and only updates the Yoast and Rank Math fields. This page takes its ${what} from somewhere else (another SEO plugin, the theme, or an older Custom Web Render value).`,
      fix: `Install Quasar AI SEO plugin 2.2.2 (${SEO_PLUGIN_ZIP}) on ${site.siteUrl}, then run this again: it writes every place a page reads the SEO title from and reports which one is in use.`,
    };
  }
  if (!seo.supported) {
    const name = PLUGIN_NAMES[seo.plugin] ?? seo.plugin;
    return {
      reason: `The site uses ${name}, which keeps SEO titles and descriptions in its own storage that the Quasar connection cannot write.`,
      fix: `Change it in WordPress → edit the post → the ${name} box, or switch the site to Yoast, Rank Math or SEOPress.`,
    };
  }
  const stored = verdict.wrong.includes("title") ? seo.title : seo.description;
  const wanted = verdict.wrong.includes("title") ? input.seoTitle : input.seoDescription;
  if (wanted !== undefined && stored.trim() !== wanted.trim()) {
    return {
      reason: `WordPress stored a different value than was sent: ${quote(stored)} (WordPress removes HTML tags and line breaks from SEO fields).`,
      fix: "Send plain text without HTML.",
    };
  }
  if (seo.custom_render) {
    return {
      reason: `The page is shown through a Quasar custom page design and WordPress has the new ${what}, but the page still renders the old one. A server or CDN cache that ignores query strings is the most likely cause.`,
      fix: "Clear the site's page cache and the CDN cache (for example Cloudflare → Caching → Purge), then reload the page.",
    };
  }
  if (seo.plugin === "none") {
    return {
      reason: `WordPress has the new ${what}, but the page's <title>/meta description comes from the theme or another plugin, which does not use WordPress's SEO fields.`,
      fix: "Install an SEO plugin such as Yoast or Rank Math (then run this again), or change the title in the theme/page builder settings.",
    };
  }
  const name = PLUGIN_NAMES[seo.plugin] ?? seo.plugin;
  return {
    reason: `${name} has the new ${what} stored, but the page shows something else, so another plugin or the theme is overriding ${name}'s output (for example a page builder's own SEO settings).`,
    fix: `Open the page's settings in that page builder/plugin, or check ${name} → Search Appearance for a template that ignores the post's own value.`,
  };
}

/** Saves the fields, checks the live page, and describes the result honestly. */
export async function saveSeoFields(site: Site, postId: number, input: SeoInput): Promise<string> {
  const body = seoRequestBody(input);
  if (!Object.keys(body).length) return "Error: no fields to update. Give at least one of title, excerpt, slug, seoTitle, metaDescription or focusKeyword.";

  const action = `Saving the SEO fields of post ${postId}`;
  let res: Response;
  try {
    res = await fetch(api(site, `/posts/${postId}/meta`), { method: "PATCH", headers: headers(site), body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    return `Failed: ${explainNetworkFailure(error, action, site.siteUrl)} Nothing was changed.`;
  }
  if (!res.ok) return `Failed: ${explainWpFailure(res.status, await readWpError(res), action, site.siteUrl)} Nothing was changed.`;
  const reply = ((await res.json().catch(() => null)) ?? {}) as MetaReply;

  const lines = changeLines(reply);
  const url = reply.permalink ?? "";
  const stores = (reply.seo_written_to ?? []).map((s) => STORE_NAMES[s] ?? s);
  const purged = reply.cache_purged ?? [];
  const facts = [
    stores.length ? `Stored in: ${stores.join(", ")}.` : "",
    purged.length ? `Page cache cleared: ${purged.join(", ")}.` : "",
    url ? `URL: ${url}` : "",
  ].filter(Boolean);

  const checksSeo = input.seoTitle !== undefined || input.seoDescription !== undefined;
  if (!checksSeo) return [`Saved. Post ${postId}:`, ...lines, ...facts].join("\n");

  const verdict = await verifySeoLive(url, reply.post_status ?? "publish", { title: input.seoTitle, description: input.seoDescription });
  switch (verdict.state) {
    case "visible":
      return [`Saved and live. Post ${postId}:`, ...lines, "Checked on the live page: it shows the new values.", ...facts].join("\n");
    case "not_public":
      return [`Saved. Post ${postId}:`, ...lines, `The post is "${verdict.status}" (not published), so there is no public page to check yet; the values show once it is published.`, ...facts].join("\n");
    case "unchecked":
      return [`Saved in WordPress. Post ${postId}:`, ...lines, `The live page could not be checked: ${verdict.reason}. Open it in a private window to confirm.`, ...facts].join("\n");
    case "cached":
      return [
        `Saved in WordPress, but NOT live yet. Post ${postId}:`,
        ...lines,
        `A fresh copy of the page shows the new values, but the normal address still serves the old title ${quote(verdict.live.title)}.`,
        `Reason: a page cache still serves the old copy${verdict.cache ? ` (${verdict.cache})` : ""}. Visitors and Google see the old version until it refreshes.`,
        `What to do: clear the cache for this page${purged.length ? ` — the plugin already asked ${purged.join(", ")} to clear it, so a server or CDN cache (for example Cloudflare) is still holding it` : " in the cache plugin, the hosting panel or the CDN (for example Cloudflare → Caching → Purge)"}.`,
        ...facts,
      ].join("\n");
    case "not_rendered": {
      const { reason, fix } = await explainNotRendered(site, postId, reply, verdict, input);
      const shows = verdict.wrong.map((w) => (w === "title" ? `the title ${quote(verdict.live.title)}` : `the meta description ${quote(verdict.live.description)}`)).join(" and ");
      return [
        `Saved in WordPress, but NOT live: the page does not show it. Post ${postId}:`,
        ...lines,
        `The live page still shows ${shows}.`,
        `Reason: ${reason}`,
        `What to do: ${fix}`,
        ...facts,
      ].join("\n");
    }
  }
}
