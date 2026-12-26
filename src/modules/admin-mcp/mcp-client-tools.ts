import { randomUUID } from "node:crypto";

import { z } from "zod";

import { prisma } from "../../lib/prisma.js";
import { announceApproval } from "../portal/portal.realtime.js";
import { GEO_PLATFORMS, geoSummary, type Approval } from "../portal/portal.geo.js";
import { measureSpeed } from "../portal/portal.speed.js";
import { rows, run as execute } from "../portal/portal.tables.js";
import { taskService } from "../tasks/task.service.js";
import { tool, type McpTool, type McpToolContext, type TrackedChange } from "./mcp-tools.js";

// Tools for the team's task list and for what clients see in the client portal: improvements
// ("Technical fixes", table PortalFix), AI answer checks (GEO, table GeoResult) and speed tests
// (table PortalSpeed).
//
// What an AI app writes for the portal is a draft: the client sees it only after someone approved it
// under Client approvals in the dashboard. Every write reports the full rows to the tracker, in the
// form its Undo button expects, so the tools that write are only for tracked connections.

const host = (url: string) => url.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "");

const WAITING_NOTE = "Saved as a draft. The client does not see it yet: someone on the team must approve it in Quasar → Client approvals. Tell the user this.";

// ─── Helpers ───

type Row = Record<string, unknown>;

/** Rows as the tracker stores them. The table name comes from this file only. */
async function snapshot(table: "SeoTask" | "TaskComment" | "PortalFix" | "GeoResult" | "PortalSpeed", ids: string[]): Promise<Row[]> {
  const found = await rows<{ row: Row }>(`SELECT to_jsonb(t.*) AS "row" FROM "${table}" t WHERE t."id" = ANY($1::text[])`, ids);
  return found.map((r) => r.row);
}

const added = (table: string, after: Row[], summary: string): TrackedChange =>
  ({ target: `table "${table}"`, summary, before: [], after, undo: { type: "db", table, op: "insert", before: [], after } });
const changed = (table: string, before: Row[], after: Row[], summary: string): TrackedChange =>
  ({ target: `table "${table}"`, summary, before, after, undo: { type: "db", table, op: "update", before, after } });

const cut = (text: string) => (text.length > 80 ? `${text.slice(0, 79)}…` : text);

type PortalSiteRow = { id: string; name: string; url: string };

/** The client portal website for an address, or an error that lists the ones that exist. */
async function portalSite(address: string): Promise<PortalSiteRow> {
  const sites = await rows<PortalSiteRow>(`SELECT "id", "name", "url" FROM "PortalSite" WHERE "active" ORDER BY "name"`);
  const hit = sites.find((s) => host(s.url) === host(address));
  if (hit) return hit;
  throw new Error(`"${address}" is not a website in the client portal. Websites: ${sites.map((s) => s.url).join(", ") || "none"}. The team adds one in Quasar → Client links.`);
}

/** The address of a website Quasar knows (WordPress or client portal), as Quasar writes it. */
async function knownWebsite(address: string): Promise<string> {
  const [wordpress, portal] = await Promise.all([
    prisma.wordPressSite.findMany({ where: { connected: true }, select: { siteUrl: true } }),
    rows<{ url: string }>(`SELECT "url" FROM "PortalSite" WHERE "active"`),
  ]);
  const known = new Map<string, string>();
  for (const url of [...portal.map((s) => s.url), ...wordpress.map((s) => s.siteUrl)]) known.set(host(url), url);
  const hit = known.get(host(address));
  if (hit) return hit;
  throw new Error(`"${address}" is not a website in Quasar. Websites: ${[...known.values()].join(", ") || "none"}.`);
}

const day = z.iso.date("Use a date like 2026-12-31.");
const clean = <T extends Row>(value: T) => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
const portalSiteArg = z.string().min(3).describe('Address of a client website in the client portal, for example "example.com".');

// ─── Tasks ───

const taskStatus = z.enum(["todo", "in_progress", "review", "done"]);
const taskPriority = z.enum(["low", "medium", "high", "urgent"]);
const assignee = z.union([z.literal(""), z.email("Use the email address of a Quasar user.")]);

const taskTools: McpTool[] = [
  tool({
    name: "create_task",
    title: "Create a task",
    description: "Adds a task to the team's own task list (Quasar → Tasks). Clients do not see tasks; to show work to a client use create_fix. Without an assignee only admins see the task. Returns the task with its id.",
    input: z.object({
      title: z.string().trim().min(1).max(300),
      website: z.string().min(3).optional().describe("Address of a website in Quasar (see list_websites)."),
      description: z.string().max(10_000).optional(),
      assignee_email: assignee.optional().describe("Email of the Quasar user who should do it."),
      priority: taskPriority.optional().describe("Default medium."),
      due_date: day.optional().describe("YYYY-MM-DD."),
      status: taskStatus.optional().describe("Default todo."),
    }),
    access: "manage",
    trackedOnly: true,
    run: async (a, ctx) => {
      const task = await taskService.createTask(ctx.userId, {
        title: a.title, description: a.description, assignee: a.assignee_email, priority: a.priority, status: a.status, dueDate: a.due_date,
        websiteUrl: a.website ? await knownWebsite(a.website) : "",
      });
      ctx.track?.(added("SeoTask", await snapshot("SeoTask", [task.id]), `Created task "${cut(task.title)}"`));
      return { task };
    },
  }),
  tool({
    name: "update_task",
    title: "Change a task",
    description: "Changes one task of the team (Quasar → Tasks). Get the task_id from list_tasks. Only the fields you send change. An empty assignee_email or due_date clears it.",
    input: z.object({
      task_id: z.string().min(1),
      status: taskStatus.optional(),
      title: z.string().trim().min(1).max(300).optional(),
      description: z.string().max(10_000).optional(),
      assignee_email: assignee.optional(),
      priority: taskPriority.optional(),
      due_date: z.union([z.literal(""), day]).optional().describe("YYYY-MM-DD."),
    }),
    access: "manage",
    trackedOnly: true,
    idempotent: true,
    run: async ({ task_id, assignee_email, due_date, ...a }, ctx) => {
      const data = clean({ ...a, assignee: assignee_email, dueDate: due_date });
      if (!Object.keys(data).length) throw new Error("Send at least one field to change.");
      const before = await snapshot("SeoTask", [task_id]);
      if (!before.length) throw new Error("Task not found. Get the task_id from list_tasks.");
      const task = await taskService.updateTask(task_id, data);
      ctx.track?.(changed("SeoTask", before, await snapshot("SeoTask", [task_id]), `Changed ${Object.keys(data).join(", ")} of task "${cut(String(before[0].title))}"`));
      return { task };
    },
  }),
  tool({
    name: "add_task_comment",
    title: "Comment on a task",
    description: "Adds a comment to a task of the team. Get the task_id from list_tasks.",
    input: z.object({ task_id: z.string().min(1), body: z.string().trim().min(1).max(5000) }),
    access: "manage",
    trackedOnly: true,
    run: async (a, ctx) => {
      const comment = await taskService.addComment(a.task_id, ctx.appName ? `${ctx.appName} (AI)` : "AI app", a.body);
      ctx.track?.(added("TaskComment", await snapshot("TaskComment", [comment.id]), `Commented on a task: "${cut(a.body)}"`));
      return { comment };
    },
  }),
];

// ─── Improvements ("Technical fixes") in the client portal ───

const words = (max: number) => z.string().trim().min(1).max(max);
const fixFields = {
  title: words(300).describe("What was or will be improved, in plain Dutch, as the client reads it."),
  title_en: words(300).optional().describe("The same title in English."),
  description: words(3000).optional().describe("Why it matters for the client, in plain Dutch."),
  description_en: words(3000).optional(),
  before: words(3000).optional().describe("How it was, in Dutch. Shown only together with after."),
  before_en: words(3000).optional(),
  after: words(3000).optional().describe("How it is now, or will be, in Dutch."),
  after_en: words(3000).optional(),
  category: z.enum(["indexing", "content", "links", "geo", "speed"]).optional().describe("Topic the portal lists it under. Default indexing."),
  status: z.enum(["open", "progress", "fixed"]).optional().describe("Default open."),
  found_on: day.optional().describe("YYYY-MM-DD. Default today."),
  fixed_on: day.optional().describe("YYYY-MM-DD, only with status fixed. Default today."),
};
type FixText = { nl: string; en?: string } | null;
const today = () => new Date().toISOString().slice(0, 10);

/** Dutch and English text of one field; a part that was not sent keeps its old value. */
function text(nl: string | undefined, en: string | undefined, old: FixText = null): FixText | undefined {
  if (nl === undefined && en === undefined) return undefined;
  const dutch = nl ?? old?.nl;
  if (!dutch) throw new Error("Send the Dutch text too: the portal shows Dutch by default.");
  // New Dutch text without English: the old translation no longer fits.
  const english = en ?? (nl === undefined ? old?.en : undefined);
  return english ? { nl: dutch, en: english } : { nl: dutch };
}

const FIX_SELECT = `f."id", s."url" AS "site", f."category", f."status", f."title", f."impact" AS "description", f."was" AS "before", f."now" AS "after",
  TO_CHAR(f."foundOn", 'YYYY-MM-DD') AS "found_on", TO_CHAR(f."fixedOn", 'YYYY-MM-DD') AS "fixed_on",
  CASE WHEN f."approval" = 'draft' THEN 'waiting for approval' WHEN f."pending" IS NOT NULL THEN 'visible, with a change waiting for approval' ELSE 'visible' END AS "client_sees", f."pending" AS "waiting_change"`;
const fixById = async (id: string) => (await rows<Row>(`SELECT ${FIX_SELECT} FROM "PortalFix" f JOIN "PortalSite" s ON s."id" = f."siteId" WHERE f."id" = $1`, id))[0];

const fixTools: McpTool[] = [
  tool({
    name: "list_fixes",
    title: "Improvements in the client portal",
    description: "The technical fixes and other improvements of one client website, as in the client portal, including drafts that wait for approval. Use the id with update_fix.",
    input: z.object({ site: portalSiteArg, status: z.enum(["open", "progress", "fixed"]).optional() }),
    run: async (a) => {
      const site = await portalSite(a.site);
      return {
        site: site.url,
        fixes: await rows(`SELECT ${FIX_SELECT} FROM "PortalFix" f JOIN "PortalSite" s ON s."id" = f."siteId"
          WHERE f."siteId" = $1 AND ($2::text IS NULL OR f."status" = $2) ORDER BY f."createdAt" DESC, f."id" LIMIT 500`, site.id, a.status ?? null),
      };
    },
  }),
  tool({
    name: "create_fix",
    title: "Add an improvement for a client",
    description: "Adds an improvement to \"Technical fixes\" of a client website in the client portal. It is saved as a draft: the client sees it after the team approved it. Write for the client: plain words, no jargon, only what was really done or found.",
    input: z.object({ site: portalSiteArg, ...fixFields }),
    access: "manage",
    trackedOnly: true,
    run: async (a, ctx) => {
      if (a.fixed_on && a.status !== "fixed") throw new Error('fixed_on needs status "fixed".');
      const site = await portalSite(a.site);
      const id = randomUUID();
      const json = (v: FixText | undefined) => (v ? JSON.stringify(v) : null);
      await execute(
        `INSERT INTO "PortalFix" ("id", "siteId", "category", "status", "title", "was", "now", "impact", "foundOn", "fixedOn", "approval", "source")
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb, $9::date, $10::date, 'draft', 'mcp')`,
        id, site.id, a.category ?? "indexing", a.status ?? "open", json(text(a.title, a.title_en)), json(text(a.before, a.before_en)),
        json(text(a.after, a.after_en)), json(text(a.description, a.description_en)), a.found_on ?? today(), a.status === "fixed" ? a.fixed_on ?? today() : null);
      ctx.track?.(added("PortalFix", await snapshot("PortalFix", [id]), `Added draft improvement "${cut(a.title)}" for ${site.name}`));
      announceApproval();
      return { fix: await fixById(id), note: WAITING_NOTE };
    },
  }),
  tool({
    name: "update_fix",
    title: "Change an improvement for a client",
    description: "Changes an improvement in the client portal. Get the fix_id from list_fixes. Only the fields you send change. When the client already sees it, the old version stays visible until the team approved the change.",
    input: z.object({ fix_id: z.string().min(1), ...fixFields, title: fixFields.title.optional() }),
    access: "manage",
    trackedOnly: true,
    idempotent: true,
    run: async ({ fix_id, ...a }, ctx) => {
      const before = await snapshot("PortalFix", [fix_id]);
      if (!before.length) throw new Error("Improvement not found. Get the fix_id from list_fixes.");
      const row = before[0], waiting = (row.pending ?? {}) as Row;
      const now = { ...row, ...waiting } as { status: string; foundOn: string; fixedOn: string | null; title: FixText; was: FixText; now: FixText; impact: FixText };
      const status = a.status ?? now.status;
      if (a.fixed_on && status !== "fixed") throw new Error('fixed_on needs status "fixed".');
      const change = clean({
        category: a.category, status: a.status, foundOn: a.found_on,
        fixedOn: status !== "fixed" ? (now.fixedOn ? null : undefined) : a.fixed_on ?? (now.fixedOn ? undefined : today()),
        title: text(a.title, a.title_en, now.title), was: text(a.before, a.before_en, now.was),
        now: text(a.after, a.after_en, now.now), impact: text(a.description, a.description_en, now.impact),
      });
      if (!Object.keys(a).length) throw new Error("Send at least one field to change.");
      if (row.approval === "draft") {
        // Not visible yet: change the draft itself.
        const next = { ...row, ...change } as Row;
        const json = (v: unknown) => (v ? JSON.stringify(v) : null);
        await execute(
          `UPDATE "PortalFix" SET "category" = $2, "status" = $3, "title" = $4::jsonb, "was" = $5::jsonb, "now" = $6::jsonb, "impact" = $7::jsonb,
             "foundOn" = $8::date, "fixedOn" = $9::date WHERE "id" = $1 AND "approval" = 'draft'`,
          fix_id, next.category, next.status, json(next.title), json(next.was), json(next.now), json(next.impact), next.foundOn, next.fixedOn);
      } else {
        await execute(`UPDATE "PortalFix" SET "pending" = COALESCE("pending", '{}'::jsonb) || $2::jsonb WHERE "id" = $1`, fix_id, JSON.stringify(change));
      }
      ctx.track?.(changed("PortalFix", before, await snapshot("PortalFix", [fix_id]), `Proposed a change to improvement "${cut(String((row.title as FixText)?.nl ?? ""))}"`));
      announceApproval();
      return { fix: await fixById(fix_id), note: row.approval === "draft" ? WAITING_NOTE : "The change waits for approval in Quasar → Client approvals. Until then the client keeps seeing the old version. Tell the user this." };
    },
  }),
];

fixTools.push(tool({
  name: "delete_fix",
  title: "Remove a draft improvement",
  description: "Removes an improvement that still waits for approval, for example one added twice or by mistake. For an improvement the client already sees it only drops a change that waits; the improvement itself stays. Get the fix_id from list_fixes.",
  input: z.object({ fix_id: z.string().min(1) }),
  access: "manage",
  trackedOnly: true,
  destructive: true,
  run: async ({ fix_id }, ctx) => {
    const before = await snapshot("PortalFix", [fix_id]);
    if (!before.length) throw new Error("Improvement not found. Get the fix_id from list_fixes.");
    const title = cut(String((before[0].title as FixText)?.nl ?? ""));
    const removed = await execute(`DELETE FROM "PortalFix" WHERE "id" = $1 AND "approval" = 'draft'`, fix_id);
    const dropped = removed ? 0 : await execute(`UPDATE "PortalFix" SET "pending" = NULL WHERE "id" = $1 AND "pending" IS NOT NULL`, fix_id);
    if (!removed && !dropped) throw new Error("The client already sees this improvement, so it cannot be removed here. A person can hide it in Quasar → Client approvals.");
    ctx.track?.(removed
      ? { target: `table "PortalFix"`, summary: `Removed draft improvement "${title}"`, before, after: [], undo: { type: "db", table: "PortalFix", op: "delete", before, after: [] } }
      : changed("PortalFix", before, await snapshot("PortalFix", [fix_id]), `Dropped the waiting change to improvement "${title}"`));
    announceApproval();
    return removed ? { removed: true } : { removed: false, note: "Only the waiting change was dropped. The client keeps seeing the current version." };
  },
}));

// ─── Website speed ───

const SPEED = `"id", "score", "lcpMs" AS "loading_time_ms", "tbtMs" AS "blocking_time_ms", "cls" AS "layout_shift", "checkedAt" AS "checked_at", "approval"`;
const speedTools: McpTool[] = [
  tool({
    name: "measure_speed",
    title: "Measure website speed",
    description: "Tests how fast the homepage of a client website is on a mobile phone, with Google PageSpeed, and saves the result for \"Website speed\" in the client portal. The numbers come from Google; you cannot send your own. It is a draft: the client sees it after the team approved it. Takes up to a minute; once a month per website is enough.",
    input: z.object({ site: portalSiteArg }),
    access: "manage",
    trackedOnly: true,
    run: async (a, ctx) => {
      const site = await portalSite(a.site), id = randomUUID();
      const speed = await measureSpeed(site.url);
      await execute(`INSERT INTO "PortalSpeed" ("id", "siteId", "url", "score", "lcpMs", "tbtMs", "cls", "createdBy") VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        id, site.id, site.url, speed.score, speed.lcpMs, speed.tbtMs, speed.cls, ctx.email);
      ctx.track?.(added("PortalSpeed", await snapshot("PortalSpeed", [id]), `Measured the speed of ${site.name}: ${speed.score} of 100 (draft)`));
      announceApproval();
      const [result] = await rows(`SELECT ${SPEED} FROM "PortalSpeed" WHERE "id" = $1`, id);
      return { site: site.url, result, note: WAITING_NOTE };
    },
  }),
  tool({
    name: "speed_report",
    title: "Website speed tests",
    description: "Saved speed tests of a client website on a mobile phone, newest first, including drafts. Good is: score 90 or more, loading time up to 2500 ms, blocking time up to 200 ms, layout shift up to 0.1.",
    input: z.object({ site: portalSiteArg }),
    run: async (a) => {
      const site = await portalSite(a.site);
      return { site: site.url, tests: await rows(`SELECT ${SPEED} FROM "PortalSpeed" WHERE "siteId" = $1 ORDER BY "checkedAt" DESC, "id" LIMIT 24`, site.id) };
    },
  }),
];

// ─── AI answers (GEO) ───

const checkedAt = z.union([day, z.iso.datetime({ offset: true })], "Use a date like 2026-12-31 or a full time like 2026-12-31T10:00:00Z.");
const webAddress = z.url({ protocol: /^https?$/, error: "Use a full address starting with https://." }).max(2000);

const geoTools: McpTool[] = [
  tool({
    name: "geo_add_results",
    title: "Add AI answer checks (GEO)",
    description: "Saves checks of AI answers for a client website: which question was asked to which AI platform, and whether the answer named the client. Send only checks that were really done; never guess or invent a result. They are drafts: the client sees them in \"AI answers\" after the team approved them. Up to 200 per call; sending the same checks twice adds them twice.",
    input: z.object({
      site: portalSiteArg,
      brand_name: words(200).optional().describe("The name that was looked for in the answers, when it differs from the website's name."),
      results: z.array(z.object({
        query: words(500).describe("The question exactly as it was asked."),
        platform: z.enum(GEO_PLATFORMS),
        mentioned: z.boolean().describe("true when the answer named the client or its website."),
        position: z.number().int().min(1).max(1000).optional().describe("Place in the list of names in the answer, 1 = first. Only when mentioned."),
        cited_url: webAddress.optional().describe("The page of the client the answer linked to."),
        answer_excerpt: words(4000).optional().describe("The part of the answer about the client. The client can read this."),
        checked_at: checkedAt.optional().describe("When it was checked. Default now."),
      }).refine((r) => r.mentioned || r.position === undefined, { message: "position is only possible when mentioned is true.", path: ["position"] })
        .refine((r) => !r.checked_at || new Date(r.checked_at).getTime() < Date.now() + 86_400_000, { message: "checked_at is in the future.", path: ["checked_at"] })).min(1).max(200),
    }),
    access: "manage",
    trackedOnly: true,
    run: async (a, ctx) => {
      const site = await portalSite(a.site);
      const list = a.results.map((r) => ({
        id: randomUUID(), siteId: site.id, siteUrl: site.url, brandName: a.brand_name ?? null, query: r.query, platform: r.platform, mentioned: r.mentioned,
        position: r.position ?? null, citedUrl: r.cited_url ?? null, answerExcerpt: r.answer_excerpt ?? null,
        checkedAt: new Date(r.checked_at ?? Date.now()).toISOString(), createdBy: ctx.email,
      }));
      const columns = `"id", "siteId", "siteUrl", "brandName", "query", "platform", "mentioned", "position", "citedUrl", "answerExcerpt", "checkedAt", "createdBy"`;
      // One statement, so either all checks are saved or none.
      await execute(
        `INSERT INTO "GeoResult" (${columns}, "source", "approval") SELECT ${columns}, 'mcp', 'draft' FROM jsonb_populate_recordset(null::"GeoResult", $1::jsonb)`, JSON.stringify(list));
      const ids = list.map((r) => r.id);
      ctx.track?.(added("GeoResult", await snapshot("GeoResult", ids), `Added ${ids.length} draft AI answer check(s) for ${site.name}`));
      announceApproval();
      return { site: site.url, count: ids.length, ids, note: WAITING_NOTE };
    },
  }),
  tool({
    name: "geo_report",
    title: "AI answers report (GEO)",
    description: "How often AI platforms (ChatGPT, Google AI, Perplexity, Gemini) named a client website: checks, mentions and mention rate in total and per platform, the most checked questions and the latest checks. Includes drafts; client_sees has the numbers of the approved checks only.",
    input: z.object({
      site: portalSiteArg,
      days: z.number().int().min(1).max(730).optional().describe("Period in days. Default 30."),
      approval: z.enum(["all", "approved", "draft"]).optional().describe("Default all."),
    }),
    run: async (a) => {
      const site = await portalSite(a.site);
      const days = a.days ?? 30, approval = a.approval && a.approval !== "all" ? (a.approval as Approval) : undefined;
      const where = `"siteId" = $1 AND "checkedAt" > NOW() - $2::int * INTERVAL '1 day' AND ($3::text IS NULL OR "approval" = $3)`;
      const [summary, seen, queries, latest] = await Promise.all([
        geoSummary(site.id, days, approval),
        geoSummary(site.id, days, "approved"),
        rows(`SELECT "query", COUNT(*)::int AS "checks", (COUNT(*) FILTER (WHERE "mentioned"))::int AS "mentions" FROM "GeoResult" WHERE ${where}
              GROUP BY "query" ORDER BY 3 DESC, 2 DESC, 1 LIMIT 20`, site.id, days, approval ?? null),
        rows(`SELECT "id", "query", "platform", "mentioned", "position", "citedUrl" AS "cited_url", "answerExcerpt" AS "answer_excerpt", "checkedAt" AS "checked_at", "approval"
              FROM "GeoResult" WHERE ${where} ORDER BY "checkedAt" DESC, "id" LIMIT 25`, site.id, days, approval ?? null),
      ]);
      const named = ({ rate, platforms, ...s }: typeof summary) => ({ ...s, mention_rate_percent: rate, platforms: platforms.map(({ rate: r, ...p }) => ({ ...p, mention_rate_percent: r })) });
      return { site: site.url, days, ...named(summary), client_sees: named(seen), top_queries: queries, latest };
    },
  }),
];

export const CLIENT_TOOLS: McpTool[] = [...taskTools, ...fixTools, ...speedTools, ...geoTools];

/** Keeps a page check in Site Audit → History of the admin whose connection this is. */
export async function saveAudit(url: string, result: string, startedAt: Date, ctx: McpToolContext): Promise<string> {
  const job = await prisma.agentJob.create({
    data: { userId: ctx.userId, prompt: `SEO audit of ${url}`, status: "completed", result, startedAt, completedAt: new Date() },
  });
  const [row] = await rows<{ row: Row }>(`SELECT to_jsonb(t.*) AS "row" FROM "AgentJob" t WHERE t."id" = $1`, job.id);
  ctx.track?.(added("AgentJob", [row.row], `Saved an SEO audit of ${cut(url)}`));
  return job.id;
}
