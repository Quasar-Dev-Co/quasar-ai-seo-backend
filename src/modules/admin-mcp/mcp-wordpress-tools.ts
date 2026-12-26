import { z } from "zod";

import { prisma } from "../../lib/prisma.js";
import { runWordPressTool } from "../keyword-research/keyword-mcp.service.js";
import { looksFailed } from "../keyword-research/mcp-history.js";
import { saveAudit } from "./mcp-client-tools.js";
import { clientGuide } from "./client-guide.js";
import { tool, type McpTool } from "./mcp-tools.js";

// WordPress tools for the admin MCP server: an outside agent (Claude, ChatGPT,
// Cursor...) works on the client sites connected in Quasar, through the Quasar AI SEO
// plugin. They run the same code as MCP Chat (keyword-mcp.service.ts runWordPressTool),
// so changes appear in MCP Chat's History with Undo.
//
// access "read" tools work with every key; "manage" tools change a site and only work
// with keys created with manage access. Descriptions are written for the agent: what
// the tool does, when to use it, how, and what to watch out for.

const SITE_HELP =
  "WordPress site address, e.g. \"https://quasarliving.com\" or just \"quasarliving.com\". Use one of the wordpressSites from list_websites or wp_list_sites.";
const site = z.string().min(3).describe(SITE_HELP);
const postId = z.number().int().positive().describe("WordPress post or page ID (from wp_list_posts / wp_list_pages).");
const confirm = z.boolean().optional().describe(
  "Set true ONLY after the user has explicitly agreed to this specific change in their own words. Without it the tool explains what would happen and changes nothing.",
);

function host(url: string): string {
  return url.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "");
}

/** The connected site for an address, or an error that lists the sites that exist. */
async function findSite(address: string) {
  const wanted = host(address);
  const sites = await prisma.wordPressSite.findMany({ where: { connected: true }, orderBy: { updatedAt: "desc" } });
  const hit = sites.find((s) => host(s.siteUrl) === wanted);
  if (hit) return hit;
  const known = [...new Set(sites.map((s) => s.siteUrl))];
  throw new Error(`"${address}" is not a connected WordPress site. Connected sites: ${known.join(", ") || "none — connect one in Quasar → WordPress sites"}.`);
}

/** Runs an MCP Chat WordPress tool on the site named in `site`. */
async function run(internal: string, args: { site: string } & Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const { site: address, ...rest } = args;
  const target = await findSite(address);
  const text = await runWordPressTool(internal, { ...rest, ...extra }, target);
  // A failed action is returned as an MCP error, so an agent can't mistake it for success.
  if (looksFailed(text) || /^No connected WordPress site/i.test(text)) throw new Error(`${target.siteUrl}: ${text}`);
  return { site: target.siteUrl, result: text };
}

type PluginList = { ok: boolean; status: number; data: Record<string, unknown> };

async function pluginGet(address: string, path: string): Promise<{ site: string } & PluginList> {
  const target = await findSite(address);
  const res = await fetch(`${target.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1${path}`, {
    headers: { "X-Quasar-Token": target.token },
    signal: AbortSignal.timeout(20_000),
  });
  const data = ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return { site: target.siteUrl, ok: res.ok, status: res.status, data };
}

/** "yoast", "rankmath" or "none": the SEO plugin active on the site (read from the plugin). */
async function seoPlugin(address: string): Promise<string> {
  const r = await pluginGet(address, "/site-settings");
  const data = ((r.data.settings as Record<string, unknown> | undefined) ?? r.data) ?? {};
  return String(data.seo_plugin ?? "none");
}

/** SEO fields for the plugin the site uses; with no SEO plugin there is nowhere to store them. */
function seoFields(plugin: string, f: { title?: string; description?: string; keyword?: string }, names: { title: string; description: string; keyword?: string }) {
  const out: Record<string, unknown> = {};
  if (plugin !== "yoast" && plugin !== "rankmath") return out;
  const prefix = plugin === "yoast" ? "yoast" : "rankmath";
  if (f.title) out[`${prefix}${names.title}`] = f.title;
  if (f.description) out[`${prefix}${names.description}`] = f.description;
  if (f.keyword && names.keyword) out[`${prefix}${names.keyword}`] = f.keyword;
  return out;
}

const GUIDE = `# Quasar AI SEO — how to work on WordPress sites

Every WordPress tool takes "site" (the site's address). Start with wp_list_sites.

## Golden rules
1. Read before you write. Look at the post, menu or setting first, then change it.
2. Small edits to existing posts (add a sentence, add an internal link): use wp_patch_post_content, never wp_update_post with the whole body. A full rewrite can lose blocks, images, tables, links and schema.
3. Preview first: wp_patch_post_content supports dry_run: true. Show the user the preview when they asked to review.
4. Changes that remove things or can hurt search visibility need confirm: true, which you may only send after the user agreed in their own words: deleting posts, menus, menu items or media; hiding the site from search engines; changing the permalink structure.
5. Suggest a backup (wp_run_backup) before big or risky changes.
6. Write content in the site's own language. Keep the site's tone.
7. Report exactly what a tool returned. If it failed or said "Not done yet" or "NOT live", say so and give the user its Reason and What to do — never claim a change that did not happen, and never summarize a precise reason into a vague one.
8. Post edits made here appear in Quasar → MCP Chat → History, where they can be undone. WordPress also keeps revisions (wp_list_revisions).

## Common tasks
- Add a sentence after a paragraph: wp_read_paragraphs(site, post_id) → copy the exact paragraph text → wp_patch_post_content(site, post_id, find_text, insert_after, dry_run: true) → show the preview → same call without dry_run.
- Add an internal link to existing words: wp_patch_post_content(site, post_id, link_text: "exact words", link_url: "https://…"). Add find_text to pick the right paragraph when the words appear more than once.
- Improve SEO title / meta description / focus keyword: wp_get_post (see current values and what the page uses) → wp_update_seo. It works with any SEO plugin, none, and Quasar custom page designs, and checks the live page: report "live" only when it says live = "visible"; otherwise pass on its Reason and What to do.
- Write a new post: wp_create_post (status "draft" unless the user asked to publish; add image_prompts for AI images). Then wp_publish_post or wp_schedule_post.
- Many posts on a schedule: wp_schedule_many_posts, then wp_post_queue to follow progress.
- Put a page in the main menu: wp_list_menus (find the menu shown in the main location) → wp_list_pages (page ID) → wp_manage_menus(action "add_item", menu_id, object_id).
- Fix image alt texts: wp_list_media(search) → wp_manage_media(action "update", media_id, alt).
- Homepage SEO title/description (Yoast/Rank Math): wp_get_site_seo → wp_update_site_seo.
- Site title, tagline, homepage, permalinks, time zone: wp_get_site_setup → wp_update_site_setup.
- Check a live page: seo_analyze_url, seo_get_page_schema.
- Backups: wp_backup_status → wp_run_backup. Restoring is done by the user in UpdraftPlus (the status tool gives the link).

## Limits
- Plugins can be listed (wp_list_plugins) but not installed, updated or switched on/off — the user does that in WordPress → Plugins.
- Pages built with Elementor or with a Quasar custom page design can't be edited with wp_patch_post_content (it explains why).
- Custom page designs (wp_update_custom_render) accept HTML and CSS; WordPress filters the HTML (removed tags are reported) and JavaScript / <head> code are not accepted through this connection — say so when a reply mentions it. Needs plugin 2.2.1+.
- Tools marked as changing the site need an access key with "manage" access.
- The site needs the Quasar AI SEO plugin 2.2.0 or newer for paragraph edits, menus, setup, media editing, plugins and backups; tools say so when a site is older.
- Plugin 2.2.2 or newer: SEO fields reach custom-designed pages, title/slug/publish changes no longer strip embeds or <style> blocks from the body, and paragraph edits work in posts that contain embeds, styles or scripts (that markup is kept exactly as it is). With an older plugin the tools say what is missing.`;

export const WORDPRESS_TOOLS: McpTool[] = [
  // ─── Orientation ───
  tool({
    name: "quasar_guide",
    title: "How to use the WordPress tools",
    description:
      "Read this first when you will work on a WordPress site: the rules (read before write, small edits with wp_patch_post_content, dry runs, confirm before deleting) and step-by-step recipes for common tasks (add a sentence or link to a post, SEO titles, menus, alt texts, new posts, backups).",
    forTracked: {
      title: "How to add client data and use the WordPress tools",
      description:
        "Read this first, before you add anything for a client (geo_add_results, portal_report_upsert, create_fix, measure_speed) or work on a WordPress site. Client portal: the exact form of every field, what a complete AI answers and Improvements page needs, a complete example website to look at, and the checklist to verify it. WordPress: the rules and step-by-step recipes for common tasks.",
    },
    input: z.object({}),
    run: async (_args, ctx) => ({ guide: ctx.tracked ? `${await clientGuide()}\n\n${GUIDE}` : GUIDE }),
  }),
  tool({
    name: "wp_list_sites",
    title: "List connected WordPress sites",
    description:
      "All WordPress sites connected to Quasar (address, name, who connected it). Every other wp_ tool needs one of these addresses as \"site\". Use this first when the user names a site, to check it is connected. lastPostListSync is only when Quasar last copied the site's post list for its own pages — the wp_ tools always talk to the live site, so an old date does not matter for them.",
    input: z.object({}),
    run: async () => {
      const sites = await prisma.wordPressSite.findMany({
        where: { connected: true },
        select: { siteUrl: true, siteName: true, lastSyncAt: true, user: { select: { email: true } } },
        orderBy: { siteUrl: "asc" },
      });
      const seen = new Set<string>();
      return sites
        .filter((s) => (seen.has(host(s.siteUrl)) ? false : (seen.add(host(s.siteUrl)), true)))
        .map((s) => ({ site: s.siteUrl, name: s.siteName, lastPostListSync: s.lastSyncAt, connectedBy: s.user.email }));
    },
  }),
  tool({
    name: "wp_site_overview",
    title: "Site overview",
    description:
      "Basic facts about one site: name, tagline, URL, WordPress version, time zone and plugin settings. Use it to get oriented before working on a site.",
    input: z.object({ site }),
    run: (a) => run("get_site_info", a),
  }),

  // ─── Reading content ───
  tool({
    name: "wp_list_posts",
    title: "List posts",
    description:
      "Posts on the site, newest first: ID, title, status, date, link, excerpt, categories. Use search to find a post by words in its title or text, status to filter (publish, draft, pending, future), and page for more results. Use the IDs with wp_get_post, wp_read_paragraphs and the editing tools.",
    input: z.object({
      site,
      search: z.string().optional().describe("Words to search for in title and content."),
      status: z.enum(["any", "publish", "draft", "pending", "future"]).optional().describe("Default any."),
      page: z.number().int().min(1).optional().describe("Page of results, 1 = newest. Default 1."),
      per_page: z.number().int().min(1).max(100).optional().describe("Results per page, max 100. Default 30."),
    }),
    run: async (a) => {
      const q = new URLSearchParams({ per_page: String(a.per_page ?? 30), page: String(a.page ?? 1), status: a.status ?? "any" });
      if (a.search) q.set("search", a.search);
      const r = await pluginGet(a.site, `/posts?${q}`);
      if (!r.ok) throw new Error(`The site answered HTTP ${r.status} when listing posts.`);
      return { site: r.site, total: r.data.total, pages: r.data.total_pages, page: r.data.page, posts: r.data.posts };
    },
  }),
  tool({
    name: "wp_list_pages",
    title: "List pages",
    description: "Pages on the site (published, draft, private): ID, title, status, link. Use the IDs for menus (wp_manage_menus object_id), editing and as homepage (wp_update_site_setup page_on_front).",
    input: z.object({ site }),
    run: async (a) => {
      const r = await pluginGet(a.site, "/pages");
      if (!r.ok) throw new Error(`The site answered HTTP ${r.status} when listing pages.`);
      return { site: r.site, pages: r.data.pages ?? r.data };
    },
  }),
  tool({
    name: "wp_get_post",
    title: "Get a post with its SEO fields",
    description:
      "One post or page in full: title, content (HTML), excerpt, slug, link, categories, tags, the SEO fields of the site's SEO plugin (Yoast or Rank Math), and (plugin 2.2.2+) the SEO title, meta description and focus keyword in effect on the page — also for Quasar custom page designs. Use before changing SEO fields or when you need the whole content.",
    input: z.object({ site, post_id: postId }),
    run: (a) => run("get_post_meta", { site: a.site }, { postId: a.post_id }),
  }),
  tool({
    name: "wp_read_paragraphs",
    title: "Read a post paragraph by paragraph",
    description:
      "The visible text of a post split into numbered blocks (paragraphs, headings, list items, table cells), as visitors read it. Use this before wp_patch_post_content: copy an exact sentence or paragraph from here into find_text. Works for posts and pages.",
    input: z.object({ site, post_id: postId }),
    run: (a) => run("patch_post_content", { site: a.site }, { post_id: a.post_id }),
  }),
  tool({
    name: "wp_list_categories",
    title: "List categories",
    description: "Categories on the site with IDs, slugs and post counts. Use exact names from here when creating posts.",
    input: z.object({ site }),
    run: (a) => run("list_categories", a),
  }),
  tool({
    name: "wp_list_tags",
    title: "List tags",
    description: "Tags on the site with IDs, slugs and post counts.",
    input: z.object({ site }),
    run: (a) => run("list_tags", a),
  }),
  tool({
    name: "wp_list_revisions",
    title: "List revisions of a post",
    description: "Earlier saved versions of a post (WordPress revisions): date, author, preview. Use to see what changed or to tell the user an older version exists.",
    input: z.object({ site, post_id: postId }),
    run: (a) => run("get_revisions", { site: a.site }, { postId: a.post_id }),
  }),

  // ─── Editing content ───
  tool({
    name: "wp_patch_post_content",
    title: "Small edit to a post (sentence, paragraph, link)",
    description:
      "The safe way to change part of an existing post or page: insert a sentence or paragraph before/after existing text, and/or turn existing words into a link. Everything else (blocks, images, tables, links, SEO fields, design) stays byte-for-byte the same, and only the body is saved.\n" +
      "How: 1) wp_read_paragraphs to see the text. 2) Copy an exact sentence or whole paragraph into find_text (must be unique, or pass occurrence). 3) insert_after or insert_before with the new text (simple HTML allowed, e.g. a link <a href=\"https://…\">anchor</a>), and/or link_text + link_url. 4) Use dry_run: true to preview, then call again without it.\n" +
      "placement: auto (default) adds a new paragraph when find_text is a whole paragraph or heading, otherwise inserts in the same paragraph. The tool refuses instead of guessing: text not found (it suggests close matches), found more than once, Elementor or custom-design pages, or text already present. Posts with embeds, <style> blocks, scripts or forms: with plugin 2.2.2+ that markup is kept exactly as it is around the edit; an edit that would change it, or new text containing such markup, is refused with a Reason naming the markup and What to do — pass both on to the user. Recorded in Quasar History with Undo.",
    input: z.object({
      site,
      post_id: postId,
      find_text: z.string().optional().describe("Exact existing sentence or paragraph (as visitors read it). Needed for insert_before / insert_after."),
      occurrence: z.number().int().min(1).optional().describe("Which match of find_text to use when it appears more than once (1 = first)."),
      insert_before: z.string().optional().describe("Text/HTML to insert before find_text."),
      insert_after: z.string().optional().describe("Text/HTML to insert after find_text."),
      placement: z.enum(["auto", "same_paragraph", "new_paragraph"]).optional().describe("Where inserted text goes. Default auto."),
      link_text: z.string().optional().describe("Existing words to turn into a link (exact)."),
      link_url: z.string().optional().describe("Link address for link_text (https://… or /path/)."),
      link_occurrence: z.number().int().min(1).optional().describe("Which match of link_text to link when it appears more than once."),
      link_new_tab: z.boolean().optional().describe("Open the link in a new tab."),
      link_rel: z.string().optional().describe("Optional rel, e.g. \"nofollow\" or \"sponsored\"."),
      allow_duplicate: z.boolean().optional().describe("Insert even if the same text is already in the post."),
      dry_run: z.boolean().optional().describe("Preview the exact change without saving."),
    }),
    access: "manage",
    run: (a) => run("patch_post_content", a),
  }),
  tool({
    name: "wp_update_seo",
    title: "Update SEO fields of a post",
    description:
      "Change a post's or page's SEO title, meta description and focus keyword (and optionally its title, slug, excerpt). Works with Yoast, Rank Math, SEOPress, no SEO plugin, and Quasar custom page designs: the values are written wherever the page reads them, page caches are cleared, and the live page is checked. live = \"visible\" only when the page shows the new values; otherwise result explains the Reason and What to do — tell the user both, never say it is live. Read the current values with wp_get_post first and tell the user old → new. Changing the slug changes the post's address: only do it when asked. Recorded in History with Undo.",
    input: z.object({
      site,
      post_id: postId,
      title: z.string().optional().describe("New post title (the H1 / visible title)."),
      slug: z.string().optional().describe("New URL slug. Changes the address — old links break unless redirected."),
      excerpt: z.string().optional(),
      seo_title: z.string().optional().describe("SEO title shown in Google (about 50-60 characters)."),
      meta_description: z.string().optional().describe("Meta description shown in Google (about 140-160 characters)."),
      focus_keyword: z.string().optional().describe("Main keyword the post should rank for."),
    }),
    access: "manage",
    run: async (a) => {
      const result = await run("update_post_meta", { site: a.site }, {
        postId: a.post_id, title: a.title, slug: a.slug, excerpt: a.excerpt,
        seoTitle: a.seo_title, metaDescription: a.meta_description, focusKeyword: a.focus_keyword,
      });
      const first = result.result.split("\n", 1)[0];
      const live = /^Saved and live/.test(first) ? "visible" : /NOT live/.test(first) ? "not_visible" : /^Saved in WordPress\./.test(first) ? "not_checked" : "not_applicable";
      return { ...result, live };
    },
  }),
  tool({
    name: "wp_fix_seo",
    title: "Let AI fix a post's SEO fields",
    description:
      "Audits one post and lets Quasar's AI write and apply better SEO fields (SEO title, meta description, focus keyword, social tags, schema type, canonical, robots). It does not rewrite the body. Uses AI credits. Prefer wp_update_seo when the user gave exact values. Recorded in History with Undo.",
    input: z.object({ site, post_id: postId }),
    access: "manage",
    idempotent: false,
    run: (a) => run("fix_seo", { site: a.site }, { postId: a.post_id }),
  }),
  tool({
    name: "wp_create_post",
    title: "Create a post or page",
    description:
      "Create a new post or page from HTML you wrote. Defaults to a draft — publish only when the user asked. The address (slug) is built cleanly from the title and checked. Pass image_prompts to have Quasar generate on-brand AI images and place them (one \"featured\" plus \"after-section-1\", \"after-section-2\"… — each prompt describes a scene, never text in the image); this takes a few minutes and uses credits. Use category names that exist (wp_list_categories). Undo in History moves the new post to the trash.",
    input: z.object({
      site,
      title: z.string().min(1),
      content: z.string().min(1).describe("Body in HTML (headings h2/h3, paragraphs, lists). Do not repeat the title as an H1."),
      post_type: z.enum(["post", "page"]).optional().describe("Default post."),
      status: z.enum(["draft", "publish", "future", "pending", "private"]).optional().describe("Default draft. future needs scheduled_at."),
      scheduled_at: z.string().optional().describe("Publish time in the site's local time, e.g. 2026-10-20T09:00 (sets status future)."),
      excerpt: z.string().optional(),
      slug: z.string().optional().describe("Optional; built from the title if omitted."),
      categories: z.array(z.string()).optional().describe("Category names that exist on the site."),
      tags: z.array(z.string()).optional(),
      featured_image: z.string().optional().describe("URL of an existing image (from wp_list_media) to use as featured image."),
      image_prompts: z.array(z.object({ placement: z.string(), prompt: z.string() })).optional()
        .describe("AI images to generate and place: placement \"featured\" or \"after-section-N\"; prompt describes a scene."),
    }),
    access: "manage",
    idempotent: false,
    run: (a) => run("create_post", { site: a.site }, {
      title: a.title, content: a.content, postType: a.post_type, status: a.status, scheduledAt: a.scheduled_at,
      excerpt: a.excerpt, slug: a.slug, categories: a.categories, tags: a.tags, featuredImage: a.featured_image, imagePrompts: a.image_prompts,
    }),
  }),
  tool({
    name: "wp_update_post",
    title: "Replace a post's title, body, excerpt, status or slug",
    description:
      "Overwrites whole fields of a post. For small changes to the body use wp_patch_post_content instead — sending a full body risks losing blocks, embeds and formatting. Use this only when the user wants the whole text replaced or a status change. Recorded in History with Undo.",
    input: z.object({
      site,
      post_id: postId,
      title: z.string().optional(),
      content: z.string().optional().describe("The COMPLETE new body (HTML). Everything not included is removed."),
      excerpt: z.string().optional(),
      status: z.enum(["draft", "publish", "pending", "private"]).optional(),
      slug: z.string().optional(),
    }),
    access: "manage",
    run: (a) => run("update_post", { site: a.site }, { postId: a.post_id, title: a.title, content: a.content, excerpt: a.excerpt, status: a.status, slug: a.slug }),
  }),
  tool({
    name: "wp_publish_post",
    title: "Publish a post now",
    description: "Makes a draft (or scheduled) post live immediately. Only when the user asked to publish. Recorded in History with Undo.",
    input: z.object({ site, post_id: postId }),
    access: "manage",
    run: (a) => run("publish_content", { site: a.site }, { postId: a.post_id }),
  }),
  tool({
    name: "wp_schedule_post",
    title: "Schedule a post",
    description: "Sets a post to publish automatically at a future time (site's local time). WordPress publishes it then. Recorded in History with Undo.",
    input: z.object({ site, post_id: postId, scheduled_at: z.string().describe("Site-local time, e.g. 2026-10-20T09:00.") }),
    access: "manage",
    run: (a) => run("schedule_content", { site: a.site }, { postId: a.post_id, scheduledAt: a.scheduled_at }),
  }),
  tool({
    name: "wp_delete_post",
    title: "Move a post to the trash",
    description:
      "Moves a post or page to the WordPress trash (it can be restored in WordPress → Trash, or with Undo in Quasar's History). Needs confirm: true after the user agreed — say first which post (ID and title) will be removed. Permanent deletion is not offered here.",
    input: z.object({ site, post_id: postId, confirm }),
    access: "manage",
    destructive: true,
    run: async (a) => {
      if (a.confirm !== true) return { notDone: `Not done yet: post ${a.post_id} would be moved to the trash. Tell the user which post this is (title) and ask them to confirm, then call again with confirm: true.` };
      return run("delete_post", { site: a.site }, { postId: a.post_id, force: false });
    },
  }),
  tool({
    name: "wp_schedule_many_posts",
    title: "Write and schedule many posts with AI",
    description:
      "Queues many posts to be written by Quasar's AI (with images, like the Post Writer) and scheduled in WordPress, e.g. \"20 posts, one per day at 9:00 from 1 November\". Give topics + start_at + every_days/every_hours, or explicit items with their own times. Runs in the background; follow it with wp_post_queue. Uses AI credits. Ask for the start date/time if the user did not give one.",
    input: z.object({
      site,
      topics: z.array(z.string()).optional().describe("One topic per post (include the target keyword). Scheduled evenly from start_at."),
      start_at: z.string().optional().describe("First publish time, site-local, e.g. 2026-11-01T09:00 (with topics)."),
      every_days: z.number().optional().describe("Days between posts (with topics)."),
      every_hours: z.number().optional().describe("Hours between posts (with topics)."),
      weekdays_only: z.boolean().optional(),
      items: z.array(z.object({
        topic: z.string(), scheduledAt: z.string(), postType: z.enum(["post", "page"]).optional(),
        title: z.string().optional(), categories: z.array(z.string()).optional(), tags: z.array(z.string()).optional(),
      })).optional().describe("Explicit list instead of topics, each with its own scheduledAt."),
      post_type: z.enum(["post", "page"]).optional(),
      categories: z.array(z.string()).optional(),
      tags: z.array(z.string()).optional(),
    }),
    access: "manage",
    idempotent: false,
    run: (a) => run("schedule_posts", { site: a.site }, {
      topics: a.topics, startAt: a.start_at, everyDays: a.every_days, everyHours: a.every_hours, weekdaysOnly: a.weekdays_only,
      items: a.items, postType: a.post_type, categories: a.categories, tags: a.tags,
    }),
  }),
  tool({
    name: "wp_post_queue",
    title: "Progress of queued AI posts",
    description: "Shows posts queued with wp_schedule_many_posts: waiting, being written, scheduled in WordPress, or failed (with the reason).",
    input: z.object({ site, batch_id: z.string().optional() }),
    run: (a) => run("list_scheduled_posts", { site: a.site }, { batchId: a.batch_id }),
  }),
  tool({
    name: "wp_cancel_post_queue",
    title: "Cancel queued AI posts",
    description: "Cancels queued posts that have not been written yet (posts already in WordPress are not touched).",
    input: z.object({ site, batch_id: z.string().optional().describe("Only this batch; omit to cancel all waiting posts of the site owner.") }),
    access: "manage",
    run: (a) => run("cancel_scheduled_posts", { site: a.site }, { batchId: a.batch_id }),
  }),

  // ─── Menus ───
  tool({
    name: "wp_list_menus",
    title: "List menus and menu items",
    description:
      "Without menu_id: the site's menus and the theme's menu locations (which menu shows where, e.g. primary/footer). With menu_id: that menu's items (ID, label, link, position, parent). Use before wp_manage_menus. If the theme has no menu locations it probably uses block-based navigation, which these tools can't change.",
    input: z.object({ site, menu_id: z.number().int().optional() }),
    run: (a) => run("manage_menus", { site: a.site }, a.menu_id ? { action: "list_items", menu_id: a.menu_id } : { action: "list" }),
  }),
  tool({
    name: "wp_manage_menus",
    title: "Change menus",
    description:
      "Actions: create (new menu: name), add_item (menu_id + object_id of a page/post/category, or url for a custom link; optional title, parent_id to nest, position), update_item (item_id + fields), delete_item (item_id, needs confirm), delete (whole menu, needs confirm), assign_location (show menu_id in a theme location; menu_id 0 empties it). Get IDs from wp_list_menus and wp_list_pages first.",
    input: z.object({
      site,
      action: z.enum(["create", "add_item", "update_item", "delete_item", "delete", "assign_location"]),
      menu_id: z.number().int().optional(),
      item_id: z.number().int().optional(),
      name: z.string().optional().describe("Name of a new menu (create)."),
      title: z.string().optional().describe("Label in the menu; leave empty to use the page's own title."),
      object_id: z.number().int().optional().describe("Page, post or category ID the item links to."),
      object_type: z.string().optional().describe("Only for categories/tags: \"category\" or \"post_tag\"."),
      url: z.string().optional().describe("Custom link instead of object_id."),
      parent_id: z.number().int().optional().describe("Item ID to nest under; 0 = top level."),
      position: z.number().int().optional().describe("Order, 1 = first."),
      new_tab: z.boolean().optional(),
      location: z.string().optional().describe("Theme location slug from wp_list_menus (assign_location)."),
      confirm,
    }),
    access: "manage",
    destructive: true,
    idempotent: false,
    run: (a) => run("manage_menus", a),
  }),

  // ─── Site setup and SEO settings ───
  tool({
    name: "wp_get_site_setup",
    title: "Read site setup",
    description: "Site title, tagline, homepage and posts page, permalink structure, time zone, date/time format, posts per page, search engine visibility, comments, site icon, theme and WordPress version.",
    input: z.object({ site }),
    run: (a) => run("manage_site_setup", { site: a.site }, { action: "get" }),
  }),
  tool({
    name: "wp_update_site_setup",
    title: "Change site setup",
    description:
      "Change basic settings; pass only what changes in settings. Keys: blogname, blogdescription, show_on_front (\"posts\"|\"page\"), page_on_front / page_for_posts (page IDs), permalink_structure (e.g. \"/%postname%/\"), timezone_string (e.g. \"Europe/Amsterdam\"), date_format, time_format, start_of_week (0-6), posts_per_page, blog_public (1 visible to search engines, 0 hidden), default_comment_status (\"open\"|\"closed\"), site_icon (image media ID). Hiding from search engines and permalink changes need confirm. The reply lists old → new values.",
    input: z.object({ site, settings: z.record(z.string(), z.unknown()), confirm }),
    access: "manage",
    run: (a) => run("manage_site_setup", { site: a.site }, { action: "update", settings: a.settings, confirm: a.confirm }),
  }),
  tool({
    name: "wp_get_site_seo",
    title: "Read homepage SEO settings",
    description: "Site name and tagline plus the SEO plugin's homepage title and meta description (Yoast or Rank Math) and which SEO plugin is active.",
    input: z.object({ site }),
    run: (a) => run("get_site_settings", a),
  }),
  tool({
    name: "wp_update_site_seo",
    title: "Change homepage SEO settings",
    description: "Set the homepage SEO title and meta description in Yoast or Rank Math, and the site name/tagline. Read the current values first (wp_get_site_seo) and tell the user old → new.",
    input: z.object({
      site,
      site_name: z.string().optional(),
      tagline: z.string().optional(),
      homepage_seo_title: z.string().optional(),
      homepage_meta_description: z.string().optional(),
    }),
    access: "manage",
    run: async (a) => {
      const wantsSeo = !!(a.homepage_seo_title || a.homepage_meta_description);
      const plugin = wantsSeo ? await seoPlugin(a.site) : "none";
      if (wantsSeo && plugin === "none" && !a.site_name && !a.tagline) {
        return { notDone: "This site has no Yoast or Rank Math, so there is no homepage SEO title or description to store. Nothing was changed." };
      }
      const result = await run("update_site_settings", { site: a.site }, {
        blogName: a.site_name, blogDescription: a.tagline,
        ...seoFields(plugin, { title: a.homepage_seo_title, description: a.homepage_meta_description }, { title: "HomepageTitle", description: "HomepageDescription" }),
      });
      return wantsSeo && plugin === "none" ? { ...result, note: "Homepage SEO fields were skipped: the site has no Yoast or Rank Math." } : { ...result, seoPlugin: plugin };
    },
  }),

  // ─── Media ───
  tool({
    name: "wp_list_media",
    title: "List or read media files",
    description: "Without media_id: files in the media library (search by name), with ID, title, alt text and URL. With media_id: one file's details (size, caption). Use to find images for posts or to find images missing alt text.",
    input: z.object({ site, search: z.string().optional(), media_id: z.number().int().optional() }),
    run: (a) => run("manage_media", { site: a.site }, a.media_id ? { action: "get", media_id: a.media_id } : { action: "list", search: a.search }),
  }),
  tool({
    name: "wp_manage_media",
    title: "Change media files",
    description:
      "Actions: update (media_id + title/alt/caption/description — good alt text describes the image in the page's language), upload_from_url (url of a public image/file, optional title, alt, attach_to post ID), delete (media_id, needs confirm; deleting is permanent and refused while posts still use the file unless even_if_used).",
    input: z.object({
      site,
      action: z.enum(["update", "upload_from_url", "delete"]),
      media_id: z.number().int().optional(),
      url: z.string().optional(),
      title: z.string().optional(),
      alt: z.string().optional(),
      caption: z.string().optional(),
      description: z.string().optional(),
      attach_to: z.number().int().optional(),
      even_if_used: z.boolean().optional(),
      confirm,
    }),
    access: "manage",
    destructive: true,
    idempotent: false,
    run: (a) => run("manage_media", a),
  }),
  tool({
    name: "ai_generate_images",
    title: "Generate AI images",
    description: "Generates on-brand AI images (Quasar's image flow: brand colours and logo, no text in images) and returns their URLs, e.g. to upload with wp_manage_media upload_from_url or use in wp_create_post. Each prompt describes a scene. Uses credits; takes a while.",
    input: z.object({
      site,
      title: z.string().optional().describe("Title of the post the images are for (helps the style)."),
      image_prompts: z.array(z.object({ placement: z.string(), prompt: z.string() })).min(1),
    }),
    access: "manage",
    idempotent: false,
    run: (a) => run("generate_images", { site: a.site }, { title: a.title, imagePrompts: a.image_prompts }),
  }),

  // ─── Plugins and backups ───
  tool({
    name: "wp_list_plugins",
    title: "List plugins",
    description: "Installed plugins: name, version, active or not, update available. Read-only: installing, updating and switching plugins on/off is done by the user in WordPress → Plugins.",
    input: z.object({ site }),
    run: (a) => run("list_plugins", a),
  }),
  tool({
    name: "wp_backup_status",
    title: "Backup status (UpdraftPlus)",
    description: "Whether UpdraftPlus is installed and active, recent backups with what they contain, running jobs, and the link where the user restores a backup in UpdraftPlus.",
    input: z.object({ site }),
    run: (a) => run("manage_backups", { site: a.site }, { action: "restore" }),
  }),
  tool({
    name: "wp_run_backup",
    title: "Start a backup (UpdraftPlus)",
    description: "Starts an UpdraftPlus backup in the background: what = all (default), database or files. Suggest it before big changes. Check progress with wp_backup_status. Needs UpdraftPlus installed and active.",
    input: z.object({ site, what: z.enum(["all", "database", "files"]).optional() }),
    access: "manage",
    idempotent: false,
    run: (a) => run("manage_backups", { site: a.site }, { action: "run", what: a.what }),
  }),

  // ─── Custom page design (Custom Web Render) ───
  tool({
    name: "wp_get_render_settings",
    title: "Read custom design settings",
    description: "Site-wide header, footer and head code used by custom-designed pages, and which header/footer sources exist (custom code, extracted landing-page template, Elementor templates, theme).",
    input: z.object({ site }),
    run: (a) => run("get_global_render", a),
  }),
  tool({
    name: "wp_update_custom_render",
    title: "Set a custom page design",
    description:
      "Replaces a page's theme layout with your own HTML and CSS (custom render, stored for the site's Custom Web Render). When enabled, visitors see this HTML instead of the post body — always send the complete page body in html (enabling a page that has no HTML is refused). Choose header_type/footer_type from wp_get_render_settings (\"global\" = the site-wide setting); choosing one also switches the header/footer on (use_global_header / use_global_footer). The reply says whether a header and footer will show. Put styles in css, not in <style> tags inside html (WordPress removes those).\n" +
      "Limits of the dashboard connection: the HTML goes through WordPress's post filter — the reply lists any tags it removed (for example svg, form, iframe); JavaScript is not accepted. Tell the user when the reply mentions either; those parts can be added in WordPress (Custom Web Render) or through the site's own Custom Web Render MCP connection. Needs plugin 2.2.1+ (older plugins are reported, nothing is claimed). Recorded in History with Undo.",
    input: z.object({
      site,
      post_id: postId,
      html: z.string().optional().describe("Complete page body HTML."),
      css: z.string().optional(),
      js: z.string().optional().describe("Not accepted through the dashboard connection; the reply says it was ignored."),
      enabled: z.boolean().optional().describe("Default true; false switches custom design off (the normal post body shows again)."),
      header_type: z.enum(["global", "custom", "elementor", "theme", "extracted", "none"]).optional(),
      footer_type: z.enum(["global", "custom", "elementor", "theme", "extracted", "none"]).optional(),
      header_elementor_id: z.number().int().optional(),
      footer_elementor_id: z.number().int().optional(),
      use_global_header: z.boolean().optional().describe(
        "Show a header on this page. The page renderer shows NO header unless this is on, whatever header_type says. Defaults to true when you pass a header_type other than \"none\" (and false for \"none\"); pass it to change only this switch.",
      ),
      use_global_footer: z.boolean().optional().describe(
        "Show a footer on this page. The page renderer shows NO footer unless this is on, whatever footer_type says. Defaults to true when you pass a footer_type other than \"none\" (and false for \"none\"); pass it to change only this switch.",
      ),
    }),
    access: "manage",
    run: (a) => run("update_custom_render", { site: a.site }, {
      postId: a.post_id, html: a.html, css: a.css, js: a.js, enabled: a.enabled,
      headerType: a.header_type, footerType: a.footer_type, headerElementorId: a.header_elementor_id, footerElementorId: a.footer_elementor_id,
      useGlobalHeader: a.use_global_header, useGlobalFooter: a.use_global_footer,
    }),
  }),
  tool({
    name: "wp_update_global_render",
    title: "Set site-wide header/footer for custom designs",
    description: "Sets the site-wide header and footer (or their source: custom, elementor, theme, extracted) used by every custom-designed page. Affects many pages at once — read wp_get_render_settings first and confirm the plan with the user. Header/footer HTML goes through WordPress's post filter (removed tags are reported); <head> code is not accepted through the dashboard connection. Needs plugin 2.2.1+.",
    input: z.object({
      site,
      header: z.string().optional(),
      footer: z.string().optional(),
      head: z.string().optional().describe("Not accepted through the dashboard connection; the reply says it was ignored."),
      header_type: z.enum(["custom", "elementor", "theme", "extracted"]).optional(),
      footer_type: z.enum(["custom", "elementor", "theme", "extracted"]).optional(),
      header_elementor_id: z.number().int().optional(),
      footer_elementor_id: z.number().int().optional(),
    }),
    access: "manage",
    run: (a) => run("update_global_render", { site: a.site }, {
      header: a.header, footer: a.footer, head: a.head, headerType: a.header_type, footerType: a.footer_type,
      headerElementorId: a.header_elementor_id, footerElementorId: a.footer_elementor_id,
    }),
  }),

  // ─── SEO checks on any URL ───
  tool({
    name: "seo_analyze_url",
    title: "SEO audit of a page",
    description: "Checks a live page: title and meta description length, headings, word count, image alt texts, internal/external links, canonical, robots, schema, social tags. use_ai adds AI recommendations (uses credits). Works for any public URL. Needs \"site\" only to know whose AI settings to use — pass the site the page belongs to.",
    input: z.object({
      site, url: z.string().url(), use_ai: z.boolean().optional(),
      save: z.boolean().optional().describe("true keeps the audit in Quasar → Site Audit → History. Default false."),
    }),
    writeOption: "save",
    run: async (a, ctx) => {
      const startedAt = new Date();
      const audit = await run("analyze_seo", { site: a.site }, { url: a.url, useAI: a.use_ai === true });
      return a.save === true ? { ...audit, saved: true, audit_id: await saveAudit(a.url, audit.result, startedAt, ctx) } : audit;
    },
  }),
  tool({
    name: "seo_get_page_schema",
    title: "Read a page's structured data",
    description: "The JSON-LD structured data (schema.org) currently on a live page. Use to check FAQ/Article/Organization schema before suggesting changes.",
    input: z.object({ site, url: z.string().url() }),
    run: (a) => run("get_schema", { site: a.site }, { url: a.url }),
  }),
  tool({
    name: "seo_generate_schema",
    title: "Generate structured data with AI",
    description: "Writes JSON-LD (FAQPage, Organization, Article, Review or all) for a page with AI and returns it. It does NOT save it to the site. Uses credits.",
    input: z.object({
      site,
      url: z.string().url(),
      schema_type: z.enum(["faq", "organization", "article", "review", "all"]),
      company_name: z.string().optional(),
    }),
    idempotent: false,
    run: (a) => run("generate_schema", { site: a.site }, { url: a.url, schemaType: a.schema_type, companyName: a.company_name }),
  }),
];

export const WORDPRESS_GUIDE = GUIDE;
