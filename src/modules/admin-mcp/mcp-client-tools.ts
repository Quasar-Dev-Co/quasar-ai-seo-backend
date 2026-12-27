import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { z } from "zod";

import { prisma } from "../../lib/prisma.js";
import { aiAnswerFigures } from "../portal/portal.ai.js";
import { autoApprove } from "../portal/portal.approvals.js";
import { announceApproval } from "../portal/portal.realtime.js";
import { GEO_PLATFORMS, geoSummary, type Approval } from "../portal/portal.geo.js";
import { measureSpeed } from "../portal/portal.speed.js";
import { rows, run as execute } from "../portal/portal.tables.js";
import { taskService } from "../tasks/task.service.js";
import { tool, type McpTool, type McpToolContext, type TrackedChange } from "./mcp-tools.js";

// Tools for the team's task list and for what clients see in the client portal: improvements
// ("Technical fixes", table PortalFix), AI answer checks (GEO, table GeoResult), speed tests
// (table PortalSpeed) and the monthly report with the AI answer figures (table PortalReport).
//
// What an AI app writes for the portal is a draft: the client sees it only after someone approved it
// under Client approvals in the dashboard, or at once when the admin turned on auto approve there.
// Approving comes before the tracker's snapshot, so Undo knows the rows as they are. Every write reports the full rows to the tracker, in the
// form its Undo button expects, so the tools that write are only for tracked connections.

const host = (url: string) => url.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "");

const WAITING_NOTE = "Saved as a draft. The client does not see it yet: someone on the team must approve it in Quasar → Client approvals. Tell the user this.";
const VISIBLE_NOTE = "The client can see this now: auto approve is on in Quasar → Client approvals, so nobody checked it first. Tell the user this. Something wrong? Correct it now; a person can hide it in Client approvals.";

// ─── Helpers ───

type Row = Record<string, unknown>;

/** Rows as the tracker stores them. The table name comes from this file only. */
async function snapshot(table: "SeoTask" | "TaskComment" | "PortalFix" | "GeoResult" | "PortalSpeed" | "PortalReport" | "PortalGoal", ids: string[], key: "id" | "siteId" = "id"): Promise<Row[]> {
  const found = await rows<{ row: Row }>(`SELECT to_jsonb(t.*) AS "row" FROM "${table}" t WHERE t."${key}" = ANY($1::text[])`, ids);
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
  title_en: words(300).optional().describe("The same title in English. Always send the _en texts too."),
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
    description: "Adds an improvement to \"Technical fixes\" of a client website in the client portal. The client sees it after the team approved it, or at once when auto approve is on: the note in the answer says which. Write for the client: plain words, no jargon, only what was really done or found, always in Dutch and English. Read quasar_guide first and follow its checklist; verify with the read tool after (list_fixes).",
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
      const visible = await autoApprove({ fixes: [id] }), note = visible ? VISIBLE_NOTE : WAITING_NOTE;
      ctx.track?.(added("PortalFix", await snapshot("PortalFix", [id]), `Added ${visible ? "" : "draft "}improvement "${cut(a.title)}" for ${site.name}`));
      announceApproval();
      const dutchOnly = (["title", "description", "before", "after"] as const).filter((k) => a[k] && !a[`${k}_en`]);
      return { fix: await fixById(id), note: dutchOnly.length ? `${note} Still without English: ${dutchOnly.join(", ")}. Add it with update_fix.` : note };
    },
  }),
  tool({
    name: "update_fix",
    title: "Change an improvement for a client",
    description: "Changes an improvement in the client portal. Get the fix_id from list_fixes. Only the fields you send change. When the client already sees it, the old version stays visible until the team approved the change; with auto approve on the change is visible at once. The note in the answer says which.",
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
      // Something of this improvement was already waiting, or a person hid it: a person decides.
      const visible = row.approval === "approved" && !row.pending && await autoApprove({ fixes: [fix_id] });
      ctx.track?.(changed("PortalFix", before, await snapshot("PortalFix", [fix_id]), `${visible ? "Changed" : "Proposed a change to"} improvement "${cut(String((row.title as FixText)?.nl ?? ""))}"`));
      announceApproval();
      return { fix: await fixById(fix_id), note: visible ? VISIBLE_NOTE : row.approval === "draft" ? WAITING_NOTE : "The change waits for approval in Quasar → Client approvals. Until then the client keeps seeing the old version. Tell the user this." };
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
    description: "Tests how fast the homepage of a client website is on a mobile phone, with Google PageSpeed, and saves the result for \"Website speed\" in the client portal. The numbers come from Google; you cannot send your own. The client sees it after the team approved it, or at once when auto approve is on: the note in the answer says which. Takes up to a minute; once a month per website is enough. Read quasar_guide first and follow its checklist; verify with the read tool after (speed_report).",
    input: z.object({ site: portalSiteArg }),
    access: "manage",
    trackedOnly: true,
    run: async (a, ctx) => {
      const site = await portalSite(a.site), id = randomUUID();
      const speed = await measureSpeed(site.url);
      await execute(`INSERT INTO "PortalSpeed" ("id", "siteId", "url", "score", "lcpMs", "tbtMs", "cls", "createdBy") VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        id, site.id, site.url, speed.score, speed.lcpMs, speed.tbtMs, speed.cls, ctx.email);
      const visible = await autoApprove({ speed: [id] });
      ctx.track?.(added("PortalSpeed", await snapshot("PortalSpeed", [id]), `Measured the speed of ${site.name}: ${speed.score} of 100${visible ? "" : " (draft)"}`));
      announceApproval();
      const [result] = await rows(`SELECT ${SPEED} FROM "PortalSpeed" WHERE "id" = $1`, id);
      return { site: site.url, result, note: visible ? VISIBLE_NOTE : WAITING_NOTE };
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
    description: "Saves checks of AI answers for a client website: which question was asked to which AI platform, and whether the answer named the client. Send only checks that were really done; never guess or invent a result. The client sees them in \"AI answers\" after the team approved them, or at once when auto approve is on: the note in the answer says which. Up to 200 per call; sending the same checks twice adds them twice. Read quasar_guide first and follow its checklist; verify with the read tool after (geo_report).",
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
      const visible = await autoApprove({ geo: ids });
      ctx.track?.(added("GeoResult", await snapshot("GeoResult", ids), `Added ${ids.length} ${visible ? "" : "draft "}AI answer check(s) for ${site.name}`));
      announceApproval();
      return { site: site.url, count: ids.length, ids, note: visible ? VISIBLE_NOTE : WAITING_NOTE };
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

// ─── Monthly report: the figures under Results → AI answers ───

const CHECK_STATUS = ["yes", "no", "source", "top"] as const;
const both = (max: number) => {
  const part = z.string("Send this text in Dutch (nl) and in English (en).").trim().min(1, "Send this text in Dutch (nl) and in English (en).").max(max);
  return z.strictObject({ nl: part, en: part }, "Send { nl, en }: the text in Dutch and in English.");
};
const amount = z.number("Send a number.").int("Send a whole number.").min(0, "Must be 0 or more.").max(2_000_000_000);
// Not a tuple: several AI apps refuse tools whose schema has one.
const channel = z.array(z.union([z.enum(CHECK_STATUS), both(300)], 'Use one of "yes", "no", "source", "top", then { nl, en } with both languages.')).length(2)
  .refine((v) => typeof v[0] === "string" && typeof v[1] === "object", 'Send [status, { nl, en }] with status "yes", "no", "source" or "top", or null when it was not checked.')
  .nullable();
const noRepeats = <T>(key: (item: T) => string, message: string) => (list: T[] | null | undefined, ctx: z.RefinementCtx) => {
  const seen = new Set<string>();
  list?.forEach((item, i) => { if (seen.has(key(item))) ctx.addIssue({ code: "custom", message, path: [i] }); seen.add(key(item)); });
};

const goal = z.number("Send a number.").int("Send a whole number.").min(1, "Must be 1 or more.").max(2_000_000_000).optional();
const aiFigures = z.strictObject({
  now: amount.describe("Seen in AI answers: how often in the 28 days up to report_date."),
  prev: amount.nullish().describe("The same for the 28 days before. Leave out when it was not measured."),
  chatgpt: z.array(amount).length(2, "Send [now, prev].").nullish().describe("Visitors via ChatGPT: [now, prev]. Shown only when the website has no Google Analytics connected."),
  weekly: z.array(z.strictObject({ start: day.describe("First day of the week."), value: amount.nullable().describe("null when it was not measured.") })).max(106).nullish()
    .describe("Seen in AI answers per week, oldest first. The client sees the last 4, 13 or 26 weeks."),
  pages: z.array(z.strictObject({
    title: words(300), url: webAddress.nullish(), now: amount, prev: amount.nullish().describe("Leave out when it was not measured. 0 shows the page as new."),
  })).max(50).superRefine(noRepeats((p) => p.title, "This title is in the list twice.")).nullish()
    .describe("Pages AI shows most. The homepage must be the first one: the client sees it as \"Homepage in AI answers\"."),
  checks: z.array(z.strictObject({
    question: words(500),
    aio: channel.describe("Google AI: [status, { nl, en }], or null when it was not checked."),
    gpt: channel.describe("ChatGPT, the same way."),
    google: channel.describe("Normal Google results, the same way."),
  })).max(50).superRefine(noRepeats((c) => c.question, "This question is in the list twice.")).nullish()
    .describe('Questions checked by hand. status: "yes" (named), "no" (not named), "source" (the website is the source of the answer), "top" (at the top of the results).'),
});

/** What depends on the website and the date: mistakes that would show the client a wrong figure. */
function checkFigures(ai: z.output<typeof aiFigures>, site: PortalSiteRow, reportDate: string): void {
  if (reportDate > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) throw new Error("report_date is in the future. Use the last day that was measured.");
  ai.weekly?.forEach((w, i, all) => {
    if (i && w.start <= all[i - 1].start) throw new Error(`ai.weekly: send the weeks oldest first, each once (see ${w.start}).`);
    if (w.start > reportDate) throw new Error(`ai.weekly: the week of ${w.start} starts after report_date.`);
  });
  const home = host(site.url);
  for (const { url } of ai.pages ?? []) {
    if (url && host(url) !== home && !host(url).endsWith(`.${home}`)) throw new Error(`ai.pages: ${url} is not a page of ${site.url}.`);
  }
  const first = ai.pages?.[0], path = (url: string) => new URL(url).pathname.replace(/\/+$/, "");
  if (first && !(first.url && [path(site.url), ""].includes(path(first.url).replace(/^\/[a-z]{2}(-[a-z]{2})?$/i, "")))) {
    throw new Error('ai.pages: the first page must be the homepage with its url, because the client sees it as "Homepage in AI answers". Leave pages out when the homepage was not measured.');
  }
}

const REPORT_SELECT = `r."id", TO_CHAR(r."reportDate", 'YYYY-MM-DD') AS "report_date", r."title", r."note", r."ai", r."goals" AS "waiting_goals", r."fileKey" IS NOT NULL AS "has_pdf",
  CASE WHEN r."approval" = 'draft' THEN 'waiting for approval' WHEN r."pending" IS NOT NULL THEN 'visible, with a change waiting for approval' ELSE 'visible' END AS "client_sees", r."pending" AS "waiting_change"`;
const findReport = async (siteId: string, date?: string) => (await rows<Row & { id: string }>(
  `SELECT ${REPORT_SELECT} FROM "PortalReport" r WHERE r."siteId" = $1 AND ($2::date IS NULL OR r."reportDate" = $2::date) ORDER BY r."reportDate" DESC LIMIT 1`, siteId, date ?? null))[0];

type Goals = { ai?: number; impr?: number; clicks?: number };
/** The goals the client sees now. */
const goalsOf = async (siteId: string) => Object.fromEntries((await rows<{ metric: string; target: number }>(
  `SELECT "metric", "target" FROM "PortalGoal" WHERE "siteId" = $1 ORDER BY "metric"`, siteId)).map((g) => [g.metric, g.target])) as Goals;

/** What the client's AI answers page still lacks, once everything that waits is approved. */
async function missingParts(siteId: string, report: Row | undefined): Promise<string[]> {
  const waiting = (report?.waiting_change ?? {}) as Row;
  const { ai, note } = { ...report, ...waiting } as { ai?: z.output<typeof aiFigures> | null; note?: unknown };
  if (!report || !ai) return ["the report with its AI answer figures"];
  const [[site], now] = await Promise.all([rows<{ ga: boolean }>(`SELECT "gaPropertyId" IS NOT NULL AS "ga" FROM "PortalSite" WHERE "id" = $1`, siteId), goalsOf(siteId)]);
  const goals = { ...now, ...(report.waiting_goals as Goals | null), ...(waiting.goals as Goals | undefined) };
  const parts: Array<[boolean, string]> = [
    [!note, "note: where the numbers come from and which period"],
    [ai.prev == null, "ai.prev: the 28 days before, from ai_answers_report"],
    [!ai.chatgpt && !site?.ga, "ai.chatgpt: visitors via ChatGPT; no Analytics is connected, so no tool can measure it"],
    [(ai.weekly ?? []).slice(-4).filter((w) => w.value !== null).length < 4, "ai.weekly: the last 4 weeks, for the chart, from ai_answers_report"],
    [!ai.pages?.length, "ai.pages: homepage and pages AI shows most, from ai_answers_report"],
    [Boolean(ai.pages?.some((p) => p.prev == null)), "ai.pages: prev of some pages, the client sees a dash, from ai_answers_report"],
    [!ai.checks?.length, "ai.checks: questions you checked"],
    [!goals.ai, "goals.ai: the goal line, from suggested_goals in ai_answers_report"],
  ];
  return parts.filter(([lacks]) => lacks).map(([, text]) => text);
}
const MISSING_NOTE = "Fill what is in \"missing\" from the tools now and send the complete report again. What no tool can measure stays out: never make it up, and name it when you report back.";

const reportTools: McpTool[] = [
  tool({
    name: "ai_answers_report",
    title: "Measure how often AI answers show a client",
    description: "Measures the AI answer figures of a client website, ready for portal_report_upsert: how often Google's AI answers (AI Overviews and AI Mode) showed the website in the last 28 days and the 28 days before, per week, the homepage and the pages shown most, and visitors via ChatGPT when Analytics is connected. From Search Console and Analytics. Also returns a source_note in Dutch and English, suggested_goals for goals this client does not have yet, and not_measured. Saves nothing.",
    input: z.object({ site: portalSiteArg, report_date: day.optional().describe("Last day to count, YYYY-MM-DD. Default: the last day Search Console has measured.") }),
    trackedOnly: true,
    run: async (a) => aiAnswerFigures((await portalSite(a.site)).id, a.report_date),
  }),
  tool({
    name: "portal_report_list",
    title: "Monthly reports of a client",
    description: "The monthly reports of a client website in the client portal, newest first, including drafts: date, title and whether the client sees it. Read one with portal_report_get.",
    input: z.object({ site: portalSiteArg }),
    run: async (a) => {
      const site = await portalSite(a.site);
      const list = await rows<Row>(`SELECT ${REPORT_SELECT} FROM "PortalReport" r WHERE r."siteId" = $1 ORDER BY r."reportDate" DESC LIMIT 120`, site.id);
      return { site: site.url, reports: list.map(({ report_date, title, ai, has_pdf, client_sees }) => ({ report_date, title, has_ai_figures: ai !== null, has_pdf, client_sees })) };
    },
  }),
  tool({
    name: "portal_report_get",
    title: "Read a monthly report of a client",
    description: "One monthly report of a client website with the figures under Results → AI answers in the client portal: seen in AI answers, visitors via ChatGPT, weeks, pages and checked questions. Without report_date the newest one, drafts included; client_sees says whether the client sees it. title, note and ai have the form portal_report_upsert takes.",
    input: z.object({ site: portalSiteArg, report_date: day.optional().describe("YYYY-MM-DD, see portal_report_list.") }),
    run: async (a, ctx) => {
      const site = await portalSite(a.site), report = await findReport(site.id, a.report_date);
      if (!report && a.report_date) throw new Error(`${site.name} has no report of ${a.report_date}. See portal_report_list.`);
      if (!ctx.tracked) return { site: site.url, report: report ? clean({ ...report, waiting_goals: undefined }) : null };
      return { site: site.url, report: report ?? null, goals: await goalsOf(site.id), missing: await missingParts(site.id, report) };
    },
  }),
  tool({
    name: "portal_report_upsert",
    title: "Save a monthly report for a client",
    description: "Saves the monthly report of a client website: the figures under Results → AI answers in the client portal. Take ai, report_date and the note's source from ai_answers_report, and add the questions you checked. Send only numbers that were really measured. Never guess, estimate or invent a number; leave out what you do not have. One report per website and date: the same date again changes that report, and ai replaces all its figures, so send them complete. The client sees it after the team approved it, and until then keeps seeing the old version; with auto approve on the client sees it at once. The note in the answer says which. Read quasar_guide first and follow its checklist; verify with the read tool after (portal_report_get).",
    input: z.object({
      site: portalSiteArg,
      report_date: day.describe("Last day the figures are about, YYYY-MM-DD."),
      title: both(300).describe("Title of the report, in plain words for the client."),
      note: both(2000).optional().describe("Explanation for the client under the charts, for example about a busy season. When left out, an existing note stays."),
      ai: aiFigures,
      goals: z.strictObject({ ai: goal.describe("AI answers per month."), impr: goal.describe("Seen in Google per month."), clicks: goal.describe("Visitors from Google per month.") }).optional()
        .describe("Monthly goals of this client: as the user gave them, otherwise suggested_goals from ai_answers_report. Never copy another client's. Goals you leave out stay as they are."),
    }),
    access: "manage",
    trackedOnly: true,
    idempotent: true,
    run: async (a, ctx) => {
      const site = await portalSite(a.site), date = a.report_date;
      checkFigures(a.ai, site, date);
      // Only goals that differ from what the client sees now have to be approved.
      const goalsNow = await goalsOf(site.id), newGoals = Object.entries(a.goals ?? {}).filter(([k, v]) => goalsNow[k as keyof Goals] !== v);
      const sent: Row = clean({ title: a.title, note: a.note, ai: a.ai, goals: a.goals && (newGoals.length ? Object.fromEntries(newGoals) : null) });
      const json = (v: unknown) => (v ? JSON.stringify(v) : null);
      const oldGoals = await snapshot("PortalGoal", [site.id], "siteId");
      const done = async (id: string, approve: boolean, change: (after: Row[], visible: boolean) => TrackedChange, note: string) => {
        const visible = approve && await autoApprove({ reports: [id] });
        const tracked = change(await snapshot("PortalReport", [id]), visible);
        // Approving also set the new goals: Undo takes them back together with the report.
        if (visible && newGoals.length) {
          const isNew = (g: Row) => !oldGoals.some((o) => o.metric === g.metric), mine = (g: Row) => newGoals.some(([metric]) => metric === g.metric);
          const goals = (await snapshot("PortalGoal", [site.id], "siteId")).filter(mine), set = goals.filter((g) => !isNew(g)), extra = goals.filter(isNew);
          tracked.undo = { ...tracked.undo, also: [
            ...(set.length ? [{ table: "PortalGoal", op: "update", before: oldGoals.filter(mine), after: set }] : []),
            ...(extra.length ? [{ table: "PortalGoal", op: "insert", before: [], after: extra }] : []),
          ] };
        }
        ctx.track?.(tracked);
        announceApproval();
        return answer(visible ? VISIBLE_NOTE : note);
      };
      const answer = async (note: string) => {
        const report = await findReport(site.id, date), missing = await missingParts(site.id, report);
        return { site: site.url, report, goals: await goalsOf(site.id), missing, note: missing.length ? `${note} ${MISSING_NOTE}` : note };
      };

      const id = randomUUID();
      // The table allows one report per website and date, so nothing is added when there already is one.
      if (await execute(
        `INSERT INTO "PortalReport" ("id", "siteId", "reportDate", "title", "note", "ai", "goals", "approval", "source")
         VALUES ($1, $2, $3::date, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb, 'draft', 'mcp') ON CONFLICT ("siteId", "reportDate") DO NOTHING`,
        id, site.id, date, json(sent.title), json(sent.note), json(sent.ai), json(sent.goals))) {
        return done(id, true, (after, visible) => added("PortalReport", after, `Added the ${visible ? "" : "draft "}report of ${date} for ${site.name}`), WAITING_NOTE);
      }

      const old = await findReport(site.id, date);
      const before = old ? await snapshot("PortalReport", [old.id]) : [];
      if (!before.length) throw new Error("The report was changed at the same moment. Try again.");
      const row = before[0], draft = row.approval === "draft";
      // On a draft: change the draft itself. Otherwise keep what differs from what the client sees as the waiting change.
      const wanted: Row = { ...(draft ? {} : (row.pending as Row | null)), ...sent };
      const different = Object.fromEntries(Object.entries(wanted).filter(([k, v]) => !isDeepStrictEqual(v, row[k])));
      const pending = !draft && Object.keys(different).length ? different : null;
      if (draft ? !Object.keys(different).length : isDeepStrictEqual(pending, row.pending)) {
        return answer(draft ? `Nothing changed. ${WAITING_NOTE}` : "Nothing changed: the report already has these figures.");
      }
      const next = { ...row, ...different };
      const saved = draft
        ? await execute(`UPDATE "PortalReport" SET "title" = $2::jsonb, "note" = $3::jsonb, "ai" = $4::jsonb, "goals" = $5::jsonb WHERE "id" = $1 AND "approval" = 'draft'`, old.id, json(next.title), json(next.note), json(next.ai), json(next.goals))
        : await execute(`UPDATE "PortalReport" SET "pending" = $2::jsonb WHERE "id" = $1 AND "approval" = 'approved'`, old.id, json(pending));
      if (!saved) throw new Error("The report was changed at the same moment. Try again.");
      // Something of this report was already waiting, or a person hid it: a person decides.
      return done(old.id, !draft && !row.pending && pending !== null, (after, visible) => changed("PortalReport", before, after, `${draft ? "Changed the draft report" : visible ? "Changed the report" : "Proposed a change to the report"} of ${date} for ${site.name}`),
        draft ? WAITING_NOTE : pending ? "The change waits for approval in Quasar → Client approvals. Until then the client keeps seeing the old report. Tell the user this." : "This is what the client already sees, so the change that was waiting is dropped.");
    },
  }),
];

export const CLIENT_TOOLS: McpTool[] = [...taskTools, ...fixTools, ...speedTools, ...geoTools, ...reportTools];

/** Keeps a page check in Site Audit → History of the admin whose connection this is. */
export async function saveAudit(url: string, result: string, startedAt: Date, ctx: McpToolContext): Promise<string> {
  const job = await prisma.agentJob.create({
    data: { userId: ctx.userId, prompt: `SEO audit of ${url}`, status: "completed", result, startedAt, completedAt: new Date() },
  });
  const [row] = await rows<{ row: Row }>(`SELECT to_jsonb(t.*) AS "row" FROM "AgentJob" t WHERE t."id" = $1`, job.id);
  ctx.track?.(added("AgentJob", [row.row], `Saved an SEO audit of ${cut(url)}`));
  return job.id;
}
