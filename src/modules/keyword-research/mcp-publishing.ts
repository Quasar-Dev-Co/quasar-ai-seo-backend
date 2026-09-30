import { randomUUID } from "node:crypto";

import { prisma } from "../../lib/prisma.js";
import { logger } from "../../config/logger.js";
import { env } from "../../config/env.js";
import { runWithUsageContext } from "../../lib/ai-usage.js";
import { insertImagesIntoBody } from "../../lib/insert-blog-images.js";
import {
  BlogImageSetupError,
  assertImageSetup,
  generateBlogImages,
  resolveOpenAiKey,
  type ImagePrompt,
} from "../../lib/blog-images.js";
import { wordpressService } from "../wordpress/wordpress.service.js";
import { recordCreated } from "./mcp-history.js";

// MCP Chat: AI images (the same flow as Post Writer) and bulk scheduling.
//
// Images: when the user asks for images, a post or a page and has not picked images
// from the WordPress gallery, the chat generates AI images through the shared
// blog-image flow and places them in the content.
//
// Scheduling: "write 20 posts and publish them on these dates" is queued in the
// database and worked through one post at a time in the background, using the same
// generator as Post Writer. Each finished post is handed to WordPress with a future
// date, so WordPress itself publishes it at the right moment.

// ─── Tool definitions ───

const siteIdProp = { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" };

export const PUBLISHING_TOOLS = [
  {
    type: "function",
    function: {
      name: "generate_images",
      description: "Generate AI images (same flow as the Post Writer: brand colors and logo, no text in the image, stored on the Quasar server). Use this when the user asks to generate/create images, or wants images for a post or page and has NOT chosen images from the WordPress gallery. Returns image URLs. To put images in a post you are about to create, pass imagePrompts to create_post instead.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Title of the post the images are for (helps the style)" },
          imagePrompts: {
            type: "array",
            description: "One entry per image. placement: 'featured' (hero) or 'after-section-1', 'after-section-2', ... prompt: a detailed description of a photographic/illustrative SCENE (never text, captions or labels inside the image).",
            items: {
              type: "object",
              properties: { placement: { type: "string" }, prompt: { type: "string" } },
              required: ["placement", "prompt"],
            },
          },
          brandingId: { type: "string", description: "Branding profile ID to style the images with (optional — picked automatically)" },
          siteId: siteIdProp,
        },
        required: ["imagePrompts"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "schedule_posts",
      description: "Queue MANY posts or pages to be written by AI and published on a schedule, e.g. '20 posts, one every day at 9:00 starting 10 October'. The posts are generated one by one in the background (with AI images, like the Post Writer) and handed to WordPress with a future date, so WordPress publishes each at its time. Use this instead of writing many posts yourself in the chat. Either pass `items` (each with its own topic and scheduledAt) or pass `topics` plus `startAt` and `everyHours`/`everyDays` to spread them evenly. Times are the WordPress site's local time.",
      parameters: {
        type: "object",
        properties: {
          items: {
            type: "array",
            description: "Explicit list. Each: topic (what to write about, include the target keyword), scheduledAt (site-local, e.g. 2026-10-12T09:00), optional postType 'post'|'page', title, categories[], tags[].",
            items: {
              type: "object",
              properties: {
                topic: { type: "string" },
                scheduledAt: { type: "string" },
                postType: { type: "string", enum: ["post", "page"] },
                title: { type: "string" },
                categories: { type: "array", items: { type: "string" } },
                tags: { type: "array", items: { type: "string" } },
              },
              required: ["topic", "scheduledAt"],
            },
          },
          topics: { type: "array", items: { type: "string" }, description: "Alternative to items: one topic per post, scheduled evenly from startAt." },
          startAt: { type: "string", description: "With topics: first publish time, site-local, e.g. 2026-10-10T09:00" },
          everyHours: { type: "number", description: "With topics: hours between posts (24 = daily)" },
          everyDays: { type: "number", description: "With topics: days between posts (use instead of everyHours)" },
          weekdaysOnly: { type: "boolean", description: "With topics: skip Saturdays and Sundays" },
          postType: { type: "string", enum: ["post", "page"], description: "Default type for every item. Default: post." },
          categories: { type: "array", items: { type: "string" }, description: "Categories for every item (use names that exist on the site, see list_categories)" },
          tags: { type: "array", items: { type: "string" } },
          skillId: { type: "string", description: "Skill to write with (optional — the skill selected in this chat is used if omitted)" },
          brandingId: { type: "string", description: "Branding profile (optional — picked automatically)" },
          siteId: siteIdProp,
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_scheduled_posts",
      description: "Show the progress of posts queued with schedule_posts: which are waiting, being written, scheduled in WordPress, or failed. Use this when the user asks how the scheduled posts are going.",
      parameters: { type: "object", properties: { batchId: { type: "string", description: "Only this batch (optional)" } } },
    },
  },
  {
    type: "function",
    function: {
      name: "cancel_scheduled_posts",
      description: "Cancel queued posts that have not been written yet (a whole batch, or one item by id). Posts already handed to WordPress are not touched; use delete_post for those.",
      parameters: {
        type: "object",
        properties: {
          batchId: { type: "string", description: "Cancel every waiting item of this batch" },
          id: { type: "string", description: "Cancel one item" },
        },
      },
    },
  },
] as const;

export const PUBLISHING_TOOL_NAMES = new Set(PUBLISHING_TOOLS.map((t) => t.function.name));

// ─── Helpers ───

type SiteRow = NonNullable<Awaited<ReturnType<typeof prisma.wordPressSite.findFirst>>>;

async function pickSite(userId: string, siteId?: string, siteUrl?: string): Promise<SiteRow | null> {
  const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true }, orderBy: { createdAt: "asc" } });
  if (siteId) return sites.find((s) => s.id === siteId) ?? null;
  if (siteUrl) {
    const host = siteUrl.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase();
    const hit = sites.find((s) => s.siteUrl.toLowerCase().includes(host) || s.siteName.toLowerCase().includes(host));
    if (hit) return hit;
  }
  return sites[0] ?? null;
}

/** The branding profile to style images/content with: given, else the one matching the site, else the default, else the first. */
export async function pickBrandingId(userId: string, siteUrl?: string, given?: string): Promise<string | undefined> {
  const all = await prisma.branding.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  if (given && all.some((b) => b.id === given)) return given;
  if (all.length === 0) return undefined;
  const host = (siteUrl || "").replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase();
  if (host) {
    const hit = all.find((b) => (b.website || "").toLowerCase().includes(host));
    if (hit) return hit.id;
  }
  return (all.find((b) => b.isDefault) ?? all[0]).id;
}

const WALL_CLOCK_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/;

function parseWallClock(value: string): Date | null {
  const m = value.trim().match(WALL_CLOCK_RE);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatWallClock(d: Date): string {
  return d.toISOString().slice(0, 16);
}

/** "Now" as wall-clock text in the site's time zone (falls back to UTC). */
function siteNowWallClock(timezone: string | null | undefined): string {
  try {
    if (timezone && /^[A-Za-z_]+\/[A-Za-z_\/+-]+$/.test(timezone)) {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }).formatToParts(new Date());
      const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
      return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
    }
  } catch { /* fall through */ }
  return formatWallClock(new Date());
}

async function siteTimezone(siteId: string): Promise<string> {
  const data = await prisma.wordPressSiteData.findUnique({ where: { siteId }, select: { timezone: true } }).catch(() => null);
  return data?.timezone || "";
}

function absoluteImageUrl(url: string): string {
  return url.startsWith("/") ? `${env.APP_URL}${url}` : url;
}

function featuredFromBody(body: string): string | undefined {
  return body.match(/<figure[^>]*data-placement="featured"[^>]*>\s*<img[^>]*src="([^"]+)"/i)?.[1];
}

function cleanList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((v) => String(v).trim()).filter(Boolean) : [];
}

function cleanImagePrompts(value: unknown): ImagePrompt[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => ({ placement: String((v as ImagePrompt)?.placement || "").trim(), prompt: String((v as ImagePrompt)?.prompt || "").trim() }))
    .filter((v) => v.placement && v.prompt);
}

// ─── generate_images ───

export async function executeGenerateImages(args: Record<string, unknown>, userId: string): Promise<string> {
  const imagePrompts = cleanImagePrompts(args.imagePrompts);
  if (imagePrompts.length === 0) return "Error: imagePrompts is required (each needs a placement and a prompt).";
  try {
    const site = await pickSite(userId, args.siteId ? String(args.siteId) : undefined, args.siteUrl ? String(args.siteUrl) : undefined);
    const apiKey = await resolveOpenAiKey(userId);
    assertImageSetup(apiKey);
    const brandingId = await pickBrandingId(userId, site?.siteUrl ?? (args.siteUrl ? String(args.siteUrl) : undefined), args.brandingId ? String(args.brandingId) : undefined);
    const { images, errors } = await generateBlogImages({
      userId,
      apiKey,
      brandingId,
      title: String(args.title || ""),
      headings: [],
      imagePrompts: imagePrompts.slice(0, 8),
    });
    if (images.length === 0) return `Images could not be created: ${[...new Set(errors)].slice(0, 3).join(" ") || "unknown error"}`;
    const lines = images.map((img) => `- ${img.placement}: ${img.url}\n  ![${img.placement}](${img.url})`);
    const failed = errors.length ? `\nSome images failed: ${[...new Set(errors)].slice(0, 2).join(" ")}` : "";
    return `Generated ${images.length} AI image${images.length === 1 ? "" : "s"}:\n${lines.join("\n")}${failed}\nTo use them, pass these URLs in a post, or call create_post with imagePrompts to generate and place images automatically.`;
  } catch (error) {
    if (error instanceof BlogImageSetupError) return `Cannot generate images: ${error.message}`;
    return `Image generation error: ${error instanceof Error ? error.message : "Unknown error"}`;
  }
}

// ─── create_post through the Post Writer's publish path ───

/**
 * Creates a post/page the way Post Writer publishes: schema handling, clean link,
 * permalink check, and optional AI images. Returns null when the request needs the
 * plain path (pending/private status).
 */
export async function createPostLikePostWriter(args: Record<string, unknown>, userId: string, sessionId?: string): Promise<string | null> {
  const title = String(args.title || "").trim();
  let content = String(args.content || "");
  const postType = args.postType === "page" ? "page" : "post";
  const scheduledAt = args.scheduledAt ? String(args.scheduledAt) : "";
  const rawStatus = String(args.status || (scheduledAt ? "future" : "draft"));
  if (!["draft", "publish", "future"].includes(rawStatus)) return null;
  const status = rawStatus as "draft" | "publish" | "future";
  if (!title || !content) return "Error: title and content are required";

  const site = await pickSite(userId, args.siteId ? String(args.siteId) : undefined, args.siteUrl ? String(args.siteUrl) : undefined);
  if (!site) return "No connected WordPress site found. Please connect a WordPress site first.";

  // AI images: only when asked for, and never on top of images the user picked from the gallery.
  const imagePrompts = cleanImagePrompts(args.imagePrompts);
  const notes: string[] = [];
  let featuredImage = args.featuredImage ? String(args.featuredImage) : undefined;
  if (imagePrompts.length > 0) {
    const apiKey = await resolveOpenAiKey(userId);
    try {
      assertImageSetup(apiKey);
      const headings = [...content.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
      const brandingId = await pickBrandingId(userId, site.siteUrl, args.brandingId ? String(args.brandingId) : undefined);
      const { images, errors } = await generateBlogImages({ userId, apiKey, brandingId, title, headings, imagePrompts: imagePrompts.slice(0, 8) });
      if (images.length > 0) {
        content = insertImagesIntoBody(content, images);
        featuredImage = featuredImage || images.find((i) => i.placement === "featured")?.url || featuredFromBody(content);
        notes.push(`AI images added: ${images.length}.`);
      }
      if (errors.length > 0) notes.push(`Some images failed (${[...new Set(errors)].slice(0, 2).join(" ")}).`);
    } catch (error) {
      notes.push(`Images skipped: ${(error instanceof Error ? error.message : "image setup problem").replace(/\.+$/, "")}.`);
    }
  }

  let scheduledDate: string | undefined;
  let finalStatus = status;
  if (status === "future") {
    if (!scheduledAt) return "Error: scheduledAt is required to schedule (site-local time, e.g. 2026-10-12T09:00).";
    scheduledDate = scheduledAt;
    const now = siteNowWallClock(await siteTimezone(site.id));
    if (!parseWallClock(scheduledAt)) return `Error: scheduledAt "${scheduledAt}" is not a valid date and time.`;
    if (scheduledAt.slice(0, 16) <= now) { finalStatus = "publish"; scheduledDate = undefined; notes.push("That time has already passed, so it was published now."); }
  }

  try {
    const result = await wordpressService.publishPost(userId, site.id, {
      title,
      content,
      excerpt: args.excerpt ? String(args.excerpt) : undefined,
      status: finalStatus,
      categories: cleanList(args.categories),
      tags: cleanList(args.tags),
      featuredImage: featuredImage ? absoluteImageUrl(featuredImage) : undefined,
      scheduledDate,
      slug: args.slug ? String(args.slug) : undefined,
      postType,
    });
    await recordCreated({ userId, sessionId, site, postId: result.wpPostId, tool: "create_post", postType, title: result.title, url: result.permalink });
    const check = result.permalinkCheck;
    const linkReport = check.ok
      ? "Link check: OK — the address matches the title."
      : `Link check: PROBLEM — ${check.problems.join(" ")} Tell the user and suggest a fix.`;
    const when = finalStatus === "future" ? ` Scheduled for ${scheduledDate} (site time).` : "";
    return `Successfully created ${postType} "${result.title}" (ID: ${result.wpPostId}). Status: ${result.status}.${when} URL: ${result.permalink}. ${linkReport}${[...check.notes, ...notes].length ? " " + [...check.notes, ...notes].join(" ") : ""}`;
  } catch (error) {
    return `Create ${postType} error: ${error instanceof Error ? error.message : "Unknown error"}`;
  }
}

// ─── Bulk scheduling: table ───

export async function ensureScheduledPostTable(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "ScheduledPost" (
      "id" TEXT PRIMARY KEY,
      "batchId" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "siteId" TEXT NOT NULL,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "status" TEXT NOT NULL DEFAULT 'queued',
      "topic" TEXT NOT NULL,
      "title" TEXT,
      "postType" TEXT NOT NULL DEFAULT 'post',
      "scheduledAt" TEXT NOT NULL,
      "options" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "attempts" INTEGER NOT NULL DEFAULT 0,
      "startedAt" TIMESTAMPTZ,
      "finishedAt" TIMESTAMPTZ,
      "wpPostId" INTEGER,
      "permalink" TEXT,
      "wpStatus" TEXT,
      "error" TEXT
    )`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "ScheduledPost_status_idx" ON "ScheduledPost" ("status", "scheduledAt")`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "ScheduledPost_user_idx" ON "ScheduledPost" ("userId", "batchId")`);
}

type ScheduledRow = {
  id: string; batchId: string; userId: string; siteId: string; createdAt: Date; status: string; topic: string;
  title: string | null; postType: string; scheduledAt: string; options: { categories?: string[]; tags?: string[]; skillId?: string; brandingId?: string; avoid?: string[] };
  attempts: number; wpPostId: number | null; permalink: string | null; wpStatus: string | null; error: string | null;
};

const MAX_PER_CALL = 60;
const MAX_QUEUED_PER_USER = 200;

// ─── schedule_posts ───

export async function executeSchedulePosts(args: Record<string, unknown>, userId: string, chatSkillId?: string | null): Promise<string> {
  try {
    await ensureScheduledPostTable();
    const site = await pickSite(userId, args.siteId ? String(args.siteId) : undefined, args.siteUrl ? String(args.siteUrl) : undefined);
    if (!site) return "No connected WordPress site found. Please connect a WordPress site first.";
    const defaultType = args.postType === "page" ? "page" : "post";

    type Item = { topic: string; scheduledAt: string; postType: "post" | "page"; title?: string; categories: string[]; tags: string[] };
    const items: Item[] = [];

    if (Array.isArray(args.items) && args.items.length > 0) {
      for (const raw of args.items as Array<Record<string, unknown>>) {
        const topic = String(raw.topic || "").trim();
        const at = String(raw.scheduledAt || "").trim();
        if (!topic || !parseWallClock(at)) return `Error: every item needs a topic and a valid scheduledAt like 2026-10-12T09:00 (got "${at}").`;
        items.push({
          topic, scheduledAt: at.slice(0, 16).replace(" ", "T"),
          postType: raw.postType === "page" ? "page" : defaultType,
          title: raw.title ? String(raw.title) : undefined,
          categories: cleanList(raw.categories).length ? cleanList(raw.categories) : cleanList(args.categories),
          tags: cleanList(raw.tags).length ? cleanList(raw.tags) : cleanList(args.tags),
        });
      }
    } else if (Array.isArray(args.topics) && args.topics.length > 0) {
      const start = parseWallClock(String(args.startAt || ""));
      if (!start) return "Error: startAt is required with topics (site-local time like 2026-10-10T09:00).";
      const stepHours = Number(args.everyDays ? Number(args.everyDays) * 24 : args.everyHours || 24);
      if (!(stepHours > 0)) return "Error: everyHours/everyDays must be more than 0.";
      const weekdaysOnly = args.weekdaysOnly === true;
      let cursor = new Date(start);
      for (const t of args.topics as unknown[]) {
        if (weekdaysOnly) while (cursor.getUTCDay() === 0 || cursor.getUTCDay() === 6) cursor = new Date(cursor.getTime() + 24 * 3600_000);
        items.push({ topic: String(t).trim(), scheduledAt: formatWallClock(cursor), postType: defaultType, categories: cleanList(args.categories), tags: cleanList(args.tags) });
        cursor = new Date(cursor.getTime() + stepHours * 3600_000);
      }
    } else {
      return "Error: pass either items (topic + scheduledAt each) or topics + startAt + everyHours/everyDays.";
    }

    if (items.length > MAX_PER_CALL) return `Error: at most ${MAX_PER_CALL} posts per request. Split it into batches.`;
    if (items.some((i) => !i.topic)) return "Error: a topic is empty.";

    const [{ n }] = await prisma.$queryRawUnsafe<Array<{ n: number }>>(`SELECT COUNT(*)::int AS n FROM "ScheduledPost" WHERE "userId" = $1 AND "status" IN ('queued','running')`, userId);
    if (n + items.length > MAX_QUEUED_PER_USER) return `Error: too many posts waiting (${n}). Wait for some to finish or cancel some first.`;

    const brandingId = await pickBrandingId(userId, site.siteUrl, args.brandingId ? String(args.brandingId) : undefined);
    const skillId = args.skillId ? String(args.skillId) : chatSkillId || undefined;
    const avoid = items.map((i) => i.topic);
    const batchId = randomUUID().slice(0, 8);

    // Earliest first, so the first post to publish is written first.
    items.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    for (const it of items) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO "ScheduledPost" ("id","batchId","userId","siteId","topic","title","postType","scheduledAt","options") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
        randomUUID(), batchId, userId, site.id, it.topic, it.title ?? null, it.postType, it.scheduledAt,
        JSON.stringify({ categories: it.categories, tags: it.tags, skillId, brandingId, avoid }),
      );
    }
    kickRunner();

    const lines = items.map((it, i) => `${i + 1}. ${it.scheduledAt.replace("T", " ")} — ${it.postType} — ${it.topic}`);
    return `Queued ${items.length} ${items.length === 1 ? "post" : "posts"} (batch ${batchId}) for ${site.siteName || site.siteUrl}. Times are site time.\n${lines.join("\n")}\n\nEach one is written in the background with AI images (roughly 2–4 minutes per post), then handed to WordPress with its publish time, so WordPress publishes it on its own. The user can leave this chat. Check progress with list_scheduled_posts, stop the rest with cancel_scheduled_posts.`;
  } catch (error) {
    return `Schedule error: ${error instanceof Error ? error.message : "Unknown error"}`;
  }
}

// ─── list / cancel ───

const STATUS_LABEL: Record<string, string> = {
  queued: "waiting", running: "being written", done: "scheduled in WordPress", published: "published", failed: "failed", cancelled: "cancelled",
};

export async function executeListScheduledPosts(args: Record<string, unknown>, userId: string): Promise<string> {
  try {
    await ensureScheduledPostTable();
    const batch = args.batchId ? String(args.batchId) : null;
    const rows = await prisma.$queryRawUnsafe<ScheduledRow[]>(
      `SELECT * FROM "ScheduledPost" WHERE "userId" = $1 ${batch ? `AND "batchId" = $2` : ""} ORDER BY "createdAt" DESC, "scheduledAt" ASC LIMIT 100`,
      ...(batch ? [userId, batch] : [userId]),
    );
    if (rows.length === 0) return "No scheduled posts yet.";
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
    const summary = [...counts.entries()].map(([s, c]) => `${c} ${STATUS_LABEL[s] ?? s}`).join(", ");
    const lines = rows.slice(0, 60).map((r) => {
      const name = r.title || r.topic;
      const link = r.permalink ? ` — ${r.permalink}` : "";
      const err = r.error ? ` — ${r.error}` : "";
      return `- [${r.batchId}] ${r.scheduledAt.replace("T", " ")} — ${STATUS_LABEL[r.status] ?? r.status} — ${name}${link}${err} (id ${r.id.slice(0, 8)})`;
    });
    return `Scheduled posts: ${summary}.\n${lines.join("\n")}`;
  } catch (error) {
    return `List error: ${error instanceof Error ? error.message : "Unknown error"}`;
  }
}

export async function executeCancelScheduledPosts(args: Record<string, unknown>, userId: string): Promise<string> {
  try {
    await ensureScheduledPostTable();
    const batch = args.batchId ? String(args.batchId) : null;
    const id = args.id ? String(args.id) : null;
    if (!batch && !id) return "Error: pass a batchId or an id.";
    const cancelled = await prisma.$executeRawUnsafe(
      `UPDATE "ScheduledPost" SET "status"='cancelled', "finishedAt"=NOW() WHERE "userId"=$1 AND "status"='queued' AND (${batch ? `"batchId"=$2` : `("id"=$2 OR "id" LIKE $2 || '%')`})`,
      userId, batch ?? id,
    );
    return cancelled === 0
      ? "Nothing to cancel: no waiting posts matched. Posts already written are in WordPress; use delete_post to remove them."
      : `Cancelled ${cancelled} waiting ${cancelled === 1 ? "post" : "posts"}. Posts already written are unaffected.`;
  } catch (error) {
    return `Cancel error: ${error instanceof Error ? error.message : "Unknown error"}`;
  }
}

// ─── Runner ───

const POLL_MS = 20_000;
const GENERATE_TIMEOUT_MS = 8 * 60_000;
const IMAGE_TIMEOUT_MS = 8 * 60_000;
const MAX_ATTEMPTS = 3;

let working = false;
let timer: NodeJS.Timeout | null = null;

function kickRunner() {
  setTimeout(() => { void tick(); }, 500);
}

export function startScheduledPostRunner() {
  ensureScheduledPostTable()
    .then(() => {
      if (timer) return;
      timer = setInterval(() => { void tick(); }, POLL_MS);
      void tick();
    })
    .catch((error) => logger.error({ error }, "Could not create the scheduled posts table"));
}

async function tick() {
  if (working) return;
  working = true;
  try {
    // A worker that died mid-post: retry it, or give up after a few tries.
    await prisma.$executeRawUnsafe(`UPDATE "ScheduledPost" SET "status"='queued' WHERE "status"='running' AND "startedAt" < NOW() - INTERVAL '25 minutes' AND "attempts" < ${MAX_ATTEMPTS} AND "wpPostId" IS NULL`);
    await prisma.$executeRawUnsafe(`UPDATE "ScheduledPost" SET "status"='failed', "error"='Stopped before it finished (server restart?)', "finishedAt"=NOW() WHERE "status"='running' AND "startedAt" < NOW() - INTERVAL '25 minutes'`);
    for (;;) {
      const claimed = await prisma.$queryRawUnsafe<ScheduledRow[]>(
        `UPDATE "ScheduledPost" SET "status"='running', "startedAt"=NOW(), "attempts"="attempts"+1
         WHERE "id" = (SELECT "id" FROM "ScheduledPost" WHERE "status"='queued' ORDER BY "scheduledAt" ASC, "createdAt" ASC LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING *`);
      const row = claimed[0];
      if (!row) break;
      await processRow(row);
    }
  } catch (error) {
    logger.error({ error }, "Scheduled post runner error");
  } finally {
    working = false;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type GeneratedResult = { title: string; body: string; metaDescription: string; slug: string; imageStatus?: string; imageError?: string | null };

async function waitForGeneration(jobId: string): Promise<GeneratedResult> {
  const deadline = Date.now() + GENERATE_TIMEOUT_MS;
  for (;;) {
    const job = await prisma.generationJob.findUnique({ where: { id: jobId } });
    if (job?.status === "failed") throw new Error(job.errorMessage || "The AI could not write this post.");
    if (job?.status === "completed" && job.result) break;
    if (Date.now() > deadline) throw new Error("Writing took too long and was stopped.");
    await sleep(4000);
  }
  // The images are made by a separate worker; wait until it leaves "pending".
  const imageDeadline = Date.now() + IMAGE_TIMEOUT_MS;
  for (;;) {
    const job = await prisma.generationJob.findUnique({ where: { id: jobId } });
    const result = job?.result as unknown as GeneratedResult | null;
    if (!result) throw new Error("The written post disappeared.");
    if (result.imageStatus !== "pending" || Date.now() > imageDeadline) return result;
    await sleep(4000);
  }
}

async function processRow(row: ScheduledRow) {
  const finish = async (fields: { status: string; error?: string | null; wpPostId?: number; permalink?: string; title?: string; wpStatus?: string }) => {
    await prisma.$executeRawUnsafe(
      `UPDATE "ScheduledPost" SET "status"=$2, "error"=$3, "wpPostId"=COALESCE($4,"wpPostId"), "permalink"=COALESCE($5,"permalink"), "title"=COALESCE($6,"title"), "wpStatus"=COALESCE($7,"wpStatus"), "finishedAt"=NOW() WHERE "id"=$1`,
      row.id, fields.status, fields.error ?? null, fields.wpPostId ?? null, fields.permalink ?? null, fields.title ?? null, fields.wpStatus ?? null,
    );
  };

  await runWithUsageContext({ userId: row.userId, feature: "Scheduled posts" }, async () => {
    try {
      if (row.wpPostId) { await finish({ status: "done" }); return; } // already handed to WordPress before a restart
      const site = await prisma.wordPressSite.findFirst({ where: { id: row.siteId, userId: row.userId } });
      if (!site || !site.connected) { await finish({ status: "failed", error: "The WordPress site is no longer connected." }); return; }

      const others = (row.options.avoid ?? []).filter((t) => t !== row.topic).slice(0, 25);
      const kind = row.postType === "page" ? "WordPress PAGE (a timeless page, not a dated blog article)" : "WordPress blog post";
      const prompt = [
        `Write one complete, SEO-optimized ${kind}.`,
        `Topic / target keyword: ${row.topic}`,
        row.title ? `Use this exact title: ${row.title}` : "",
        others.length ? `This is part of a series. Give it its own angle and do not repeat these other topics: ${others.join("; ")}` : "",
        "Include AI image prompts for a featured image and for the main sections.",
      ].filter(Boolean).join("\n");

      const job = await wordpressService.generateAiContent(row.userId, {
        prompt,
        siteId: row.siteId,
        skillId: row.options.skillId,
        brandingId: row.options.brandingId,
      });
      const result = await waitForGeneration(job.id);

      const tz = await siteTimezone(row.siteId);
      const inFuture = row.scheduledAt.slice(0, 16) > siteNowWallClock(tz);
      const featured = featuredFromBody(result.body);
      const published = await wordpressService.publishPost(row.userId, row.siteId, {
        title: row.title || result.title,
        content: result.body,
        excerpt: result.metaDescription,
        status: inFuture ? "future" : "publish",
        scheduledDate: inFuture ? row.scheduledAt : undefined,
        categories: row.options.categories ?? [],
        tags: row.options.tags ?? [],
        featuredImage: featured ? absoluteImageUrl(featured) : undefined,
        slug: result.slug,
        postType: row.postType === "page" ? "page" : "post",
      });
      await recordCreated({ userId: row.userId, site, postId: published.wpPostId, tool: "schedule_posts", postType: row.postType, title: published.title, url: published.permalink });
      const problem = published.permalinkCheck.ok ? null : `Link needs a look: ${published.permalinkCheck.problems.join(" ")}`;
      const imageNote = result.imageStatus && result.imageStatus !== "done" && result.imageStatus !== "none"
        ? ` Images: ${result.imageStatus}${result.imageError ? ` (${result.imageError})` : ""}.` : "";
      await finish({
        status: inFuture ? "done" : "published",
        wpPostId: published.wpPostId,
        permalink: published.permalink,
        title: published.title,
        wpStatus: published.status,
        error: [problem, imageNote.trim()].filter(Boolean).join(" ") || null,
      });
      logger.info({ id: row.id, wpPostId: published.wpPostId, status: published.status }, "Scheduled post handed to WordPress");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      logger.error({ id: row.id, error: message }, "Scheduled post failed");
      if (row.attempts < MAX_ATTEMPTS) {
        await prisma.$executeRawUnsafe(`UPDATE "ScheduledPost" SET "status"='queued', "error"=$2 WHERE "id"=$1`, row.id, `Retrying after: ${message}`);
      } else {
        await finish({ status: "failed", error: message });
      }
    }
  });
}
