import type { WordPressSite } from "@prisma/client";

import { logger } from "../../config/logger.js";
import { addLink, findText, insertText, listBlocks, normalizePlain, normalizeVisible, parseHtml, suggestBlocks, type PatchError } from "../../lib/html-patch.js";
import { openContentChannel } from "../../lib/wp-content.js";
import { explainNetworkFailure, explainWpFailure, readWpError } from "../../lib/wp-errors.js";
import { readLivePage } from "../../lib/wp-live-check.js";

// MCP Chat: small edits to an existing post or page — add a sentence before or after
// a paragraph, or link some anchor text — without rewriting the rest of the post.
//
// The post's exact stored HTML is read, the edit is made in place (see html-patch.ts),
// and only the body is saved back (see wp-content.ts: the plugin's exact-content route,
// or core WordPress). Title, excerpt, slug, SEO fields, categories and featured image
// are never sent, so they can't change.

export const PATCH_CONTENT_TOOLS = [
  {
    type: "function",
    function: {
      name: "patch_post_content",
      description:
        "Make a small edit to an existing WordPress post or page and keep everything else exactly as it is (formatting, blocks, images, tables, links, SEO fields, design). " +
        "It can: insert a sentence or paragraph before or after an existing sentence/paragraph (insert_before / insert_after), and/or turn existing anchor text into a link (link_text + link_url). " +
        "Use this — never update_post with the full content — whenever the user wants to add, link or adjust a small part of an existing post. " +
        "Call it with only post_id first to see the post's paragraphs, then copy an exact sentence from that list into find_text. Use dry_run: true to preview without saving.",
      parameters: {
        type: "object",
        properties: {
          post_id: { type: "number", description: "WordPress ID of the post or page to edit." },
          find_text: { type: "string", description: "An exact sentence or paragraph that is in the post now (as visitors read it; formatting tags are ignored). It must be unique in the post, or pass occurrence. Required for insert_before / insert_after; for a link it narrows where link_text is searched." },
          occurrence: { type: "number", description: "Which match of find_text to use (1 = first) when the text appears more than once." },
          insert_before: { type: "string", description: "Text/HTML to insert before find_text. May contain simple HTML such as <a href=\"…\">…</a>, <strong>, <em>." },
          insert_after: { type: "string", description: "Text/HTML to insert after find_text. May contain simple HTML such as <a href=\"…\">…</a>, <strong>, <em>." },
          placement: {
            type: "string",
            enum: ["auto", "same_paragraph", "new_paragraph"],
            description: "Where inserted text goes. same_paragraph: right next to find_text inside its paragraph. new_paragraph: as its own paragraph before/after the paragraph (or heading, list, table) that holds find_text. auto (default): new_paragraph when find_text is a whole paragraph or heading, otherwise same_paragraph.",
          },
          link_text: { type: "string", description: "Existing anchor text in the post to turn into a link (exact words). Must be unique, or inside find_text, or pass link_occurrence." },
          link_url: { type: "string", description: "Address the anchor text should link to (https://… or a site-relative /path/)." },
          link_occurrence: { type: "number", description: "Which match of link_text to link (1 = first) when it appears more than once." },
          link_new_tab: { type: "boolean", description: "Open the link in a new tab (adds target=\"_blank\" rel=\"noopener\"). Default false." },
          link_rel: { type: "string", description: "Optional rel value, e.g. \"nofollow\" or \"sponsored\"." },
          allow_duplicate: { type: "boolean", description: "Insert even if the same text is already somewhere in the post. Default false." },
          dry_run: { type: "boolean", description: "Show exactly what would change without saving. Default false." },
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the chat's website automatically)." },
          siteUrl: { type: "string", description: "The WordPress site URL (optional — uses the chat's website automatically)." },
        },
        required: ["post_id"],
      },
    },
  },
] as const;

type Site = Pick<WordPressSite, "siteUrl" | "token" | "wpUsername" | "appPassword">;

type PluginPost = { title: string; postType: string; status: string; content: string; permalink: string };

const pluginApi = (site: Site, path: string) => `${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1${path}`;
const pluginHeaders = (site: Site) => ({ "X-Quasar-Token": site.token, "Content-Type": "application/json" });

async function readPluginPost(site: Site, postId: number): Promise<PluginPost | string> {
  const action = `Reading post ${postId}`;
  let res: Response;
  try {
    res = await fetch(pluginApi(site, `/posts/${postId}/meta`), { headers: pluginHeaders(site), signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    return `Failed: ${explainNetworkFailure(error, action, site.siteUrl)} Nothing was changed.`;
  }
  if (!res.ok) {
    const body = await readWpError(res);
    if (res.status === 404 && body.code === "not_found") return `Error: post ${postId} was not found on ${site.siteUrl}.`;
    return `Failed: ${explainWpFailure(res.status, body, action, site.siteUrl)} Nothing was changed.`;
  }
  const data = (await res.json().catch(() => null)) as { meta?: Record<string, unknown> } | null;
  const m = data?.meta;
  if (!m) return `Failed to read post ${postId}: the WordPress plugin returned no data.`;
  const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
  return { title: s(m.title), postType: s(m.post_type) || "post", status: s(m.status), content: s(m.content), permalink: s(m.permalink) };
}

async function customRenderEnabled(site: Site, postId: number): Promise<boolean> {
  const res = await fetch(pluginApi(site, `/posts/${postId}/custom-render`), { headers: pluginHeaders(site), signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res?.ok) return false;
  const data = (await res.json().catch(() => null)) as { enabled?: boolean } | null;
  return data?.enabled === true;
}

async function fetchPublicPage(url: string): Promise<string | null> {
  if (!/^https?:\/\//i.test(url)) return null;
  const busted = `${url}${url.includes("?") ? "&" : "?"}quasar_check=${Date.now()}`;
  const res = await fetch(busted, { headers: { "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res?.ok) return null;
  return res.text().catch(() => null);
}

function builtWithElementor(html: string, postId: number): boolean {
  return new RegExp(`data-elementor-id=["']${postId}["']`).test(html) && /data-elementor-type=["']wp-(post|page)["']/.test(html);
}

function context(raw: string, at: number, inserted: string): string {
  const before = raw.slice(Math.max(0, at - 140), at);
  const after = raw.slice(at + inserted.length, at + inserted.length + 140);
  return `…${before}[[NEW]]${inserted}[[/NEW]]${after}…`;
}

function describeFailure(err: PatchError, rendered: string, needle: string): string {
  let out = `Error: ${err.error}`;
  if (err.suggestions?.length) out += `\n\nClosest text in the post:\n${err.suggestions.map((s) => `- ${s}`).join("\n")}`;
  if (needle && /not found/.test(err.error) && rendered && parseHtml(rendered).text.includes(normalizeVisible(needle))) {
    out += "\n\nThis text is shown on the page but is not in the post body itself — it comes from a reusable block, pattern, shortcode, template or page builder, so it can't be edited with this tool.";
  }
  return out + "\n\nNothing was changed.";
}

/** A failed save, said once: "Failed: <reason> Nothing was changed." */
function failed(message: string): string {
  return /nothing (on the post )?was changed/i.test(message) ? `Failed: ${message}` : `Failed: ${message} Nothing was changed.`;
}

const host = (url: string) => url.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").toLowerCase();

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : undefined);

/**
 * Why a write must not go to `site`: the chat named another website, or several sites are
 * connected and none was named (the lookup would otherwise fall back to a guessed site).
 */
export function siteProblem(args: Record<string, unknown>, site: { siteUrl: string }, connectedSites: number): string | null {
  const wantedSite = str(args.siteUrl).trim();
  const [a, b] = [host(wantedSite), host(site.siteUrl)];
  if (wantedSite && !str(args.siteId) && a !== b && !a.endsWith(`.${b}`) && !b.endsWith(`.${a}`)) {
    return `Error: ${wantedSite} is not one of the connected WordPress sites, so nothing was changed. Connect it on the WordPress sites page first.`;
  }
  if (!wantedSite && !str(args.siteId) && connectedSites > 1) {
    return "Error: several WordPress sites are connected. Say which website this is for (pass siteUrl), so the right site is changed. Nothing was changed.";
  }
  return null;
}

/**
 * site: the site the chat resolved for this call. connectedSites: how many WordPress sites
 * the user has connected, so an edit by post ID never lands on a guessed site.
 */
export async function executePatchPostContent(args: Record<string, unknown>, site: Site | null, connectedSites: number): Promise<string> {
  const postId = Number(args.post_id ?? args.postId ?? 0);
  const find = str(args.find_text).trim();
  const before = str(args.insert_before);
  const after = str(args.insert_after);
  const linkText = str(args.link_text).trim();
  const linkUrl = str(args.link_url).trim();
  const placement = ["auto", "same_paragraph", "new_paragraph"].includes(str(args.placement)) ? (str(args.placement) as "auto" | "same_paragraph" | "new_paragraph") : "auto";
  const dryRun = args.dry_run === true;

  if (!postId) return "Error: post_id is required.";
  if (!site) return "No connected WordPress site found. Connect the site on the WordPress sites page first.";
  const wrongSite = siteProblem(args, site, connectedSites);
  if (wrongSite) return wrongSite;
  if (before.trim() && after.trim()) return "Error: use either insert_before or insert_after in one call, not both.";
  if (!!linkText !== !!linkUrl) return "Error: link_text and link_url must be given together.";
  const insert = (before.trim() || after.trim()) ? { text: before.trim() ? before : after, where: before.trim() ? "before" as const : "after" as const } : null;
  if (insert && !find) return "Error: find_text is required to know where to insert the text.";

  const meta = await readPluginPost(site, postId);
  if (typeof meta === "string") return meta;
  if (meta.status === "trash") return `Error: post ${postId} is in the WordPress trash. Restore it first.`;

  // Read-only: show the paragraphs so the exact find_text can be chosen.
  if (!insert && !linkText) {
    const blocks = listBlocks(parseHtml(meta.content));
    let out = `Post ${postId} "${meta.title}" (${meta.postType}, ${meta.status}) — ${blocks.length} text blocks. Copy exact text from here into find_text / link_text:\n`;
    for (const [n, b] of blocks.entries()) {
      const line = `\n[${n + 1}] <${b.tag}> ${b.text.length > 600 ? `${b.text.slice(0, 600)}…` : b.text}`;
      if (out.length + line.length > 25_000) { out += `\n… (${blocks.length - n} more blocks not shown)`; break; }
      out += line;
    }
    return out;
  }

  const opened = await openContentChannel(site, postId, meta.postType).catch((e) => ({ ok: false as const, status: 0, message: explainNetworkFailure(e, `Reading post ${postId}`, site.siteUrl) }));
  if (!opened.ok) return failed(opened.message);
  const channel = opened.value;
  const post = channel.post;

  if (await customRenderEnabled(site, postId)) {
    return `Failed: post ${postId} uses a custom page design (custom render), so visitors see that HTML instead of the post body. Change it with update_custom_render instead. Nothing was changed.`;
  }
  const livePage = post.status === "publish" ? await fetchPublicPage(post.link) : null;
  if (post.builder === "elementor" || builtWithElementor(post.rendered, postId) || (livePage && builtWithElementor(livePage, postId))) {
    return `Failed: post ${postId} is built with Elementor. Elementor keeps the visible page separately and rewrites the post body when the page is saved there, so this edit would not show and would be lost. Make this change in the Elementor editor. Nothing was changed.`;
  }

  let raw = post.raw;
  const changes: Array<{ summary: string; at: number; inserted: string }> = [];
  const notes: string[] = [];

  let scope: { rawStart: number; rawEnd: number } | undefined;
  if (find && linkText) {
    const matches = findText(parseHtml(raw), find);
    const occ = num(args.occurrence);
    if (matches.length === 1 || (occ && matches[occ - 1])) scope = matches[occ ? occ - 1 : 0];
    else if (!insert) {
      const err: PatchError = matches.length
        ? { ok: false, error: `The text occurs ${matches.length} times. Use a longer, unique piece of text, or pass the occurrence number.` }
        : { ok: false, error: `The text "${find}" was not found in the post.`, suggestions: suggestBlocks(parseHtml(raw), find) };
      return describeFailure(err, post.rendered, find);
    }
  }

  if (linkText) {
    const linked = addLink(raw, {
      linkText, url: linkUrl, newTab: args.link_new_tab === true, rel: str(args.link_rel).trim() || undefined,
      occurrence: num(args.link_occurrence), within: scope,
    });
    if (!linked.ok) return describeFailure(linked, post.rendered, linkText);
    if ("noop" in linked) notes.push(linked.summary);
    else { raw = linked.raw; changes.push(linked); }
  }

  if (insert) {
    const inserted = insertText(raw, {
      findText: find, occurrence: num(args.occurrence), text: insert.text, where: insert.where, placement,
      allowDuplicate: args.allow_duplicate === true,
    });
    if (!inserted.ok) return describeFailure(inserted, post.rendered, find);
    // A link added above sits before this insert point when it comes earlier in the post.
    for (const c of changes) if (c.at >= inserted.at) c.at += inserted.inserted.length;
    raw = inserted.raw;
    changes.push(inserted);
  }

  const header = `Post ${postId} "${meta.title}" (${meta.postType}, ${post.status})`;
  if (!changes.length) return `${header}: ${notes.join(" ") || "nothing to change."}`;

  const detail = changes.map((c, n) => `${n + 1}. ${c.summary}\n   HTML around the change: ${context(raw, c.at, c.inserted)}`).join("\n");
  if (dryRun) {
    return `DRY RUN — nothing was saved.\n${header}. These changes would be made (${raw.length - post.raw.length} characters added; everything else stays byte-for-byte the same):\n${detail}${notes.length ? `\n${notes.join(" ")}` : ""}`;
  }

  // The channel refuses to save when the post changed in WordPress after it was read.
  const saved = await channel.write(raw).catch((e) => ({ ok: false as const, status: 0, message: explainNetworkFailure(e, `Saving post ${postId}`, site.siteUrl) }));
  if (!saved.ok) return failed(saved.message);

  const exact = saved.value.raw === raw;
  // A plugin save may tidy markup formatting; the visible text must still be what was sent.
  const tidied = !exact && saved.value.reformatted === true && parseHtml(saved.value.raw).text === parseHtml(raw).text;
  if (!exact && !tidied) logger.warn({ postId, site: site.siteUrl }, "WordPress altered the post HTML while saving a partial edit");

  let live = "";
  if (saved.value.status === "publish") {
    const url = saved.value.link || post.link;
    const shows = (page: string) => {
      const pageText = parseHtml(page).text;
      return changes.every((c) => {
        const t = normalizePlain(parseHtml(c.inserted).chars.filter((ch) => !ch.sep).map((ch) => ch.orig).join(""));
        return !t || pageText.includes(t);
      }) && (!linkText || page.includes(linkUrl) || notes.length > 0);
    };
    // A fresh copy (cache-busting query) shows what WordPress renders now; the normal
    // address shows what visitors get, which a page cache may still hold.
    const fresh = await fetchPublicPage(url);
    if (fresh && !shows(fresh)) {
      live = " NOT visible on the live page: a fresh copy of the page does not contain the change, so this page is not built from the post body that was edited (a theme template, page builder or plugin shows other content there). Check the page's template or builder in WordPress.";
    } else if (fresh) {
      const normal = await readLivePage(url, false);
      live = normal.ok && !shows(normal.html)
        ? ` WordPress shows the change, but the normal address is still served from a page cache${normal.cache ? ` (${normal.cache})` : ""}; visitors see the old version until it refreshes. Clear that page in the cache plugin, hosting panel or CDN to show it now.`
        : " The change is visible on the live page.";
    }
  }

  return [
    `${live.startsWith(" NOT") ? "Saved in WordPress, but NOT live." : "Saved."} ${header}:`,
    detail,
    ...notes,
    exact
      ? "Only the post body was saved, and WordPress stored it exactly as sent: every other part of the content is unchanged, and the title, excerpt, slug, SEO fields, categories and featured image were not touched."
      : tidied
        ? "Only the post body was saved. WordPress tidied some markup formatting while storing it (for example \"/>\" spacing or writing & as &amp;); nothing was removed, and the text, links, images, tables and design are unchanged. The title, excerpt, slug, SEO fields, categories and featured image were not touched."
        : "Saved, but WordPress adjusted the HTML while storing it. Check the post; Undo in the chat's History restores the previous version.",
    saved.value.keptProtected?.length ? `Markup WordPress's filter would remove was kept exactly as it was: ${saved.value.keptProtected.join(", ")}.` : "",
    `WordPress keeps the previous version as a revision, and Undo in the chat's History restores it.${live}`,
    saved.value.link ? `URL: ${saved.value.link}` : "",
  ].filter(Boolean).join("\n");
}
