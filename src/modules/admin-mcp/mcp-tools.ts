import { z } from "zod";

import { prisma } from "../../lib/prisma.js";
import { computeCostSummary } from "../costs/costs.routes.js";
import { listGoogleAccounts, toPublic } from "../google/google-accounts.js";
import { googleService } from "../google/google.service.js";
import { computeInsights, computeTeamInsights } from "../insights/insights.routes.js";
import { ensureChangeTable } from "../keyword-research/mcp-history.js";
import { ensureScheduledPostTable } from "../keyword-research/mcp-publishing.js";

// The tools in this file are all read-only. Each runs as the
// admin who made the access key and uses the same functions as the app's own pages.
// The WordPress tools (some of which change sites) are in mcp-wordpress-tools.ts; tasks,
// improvements and AI answer checks are in mcp-client-tools.ts.
// Keep names and descriptions in step with PLANNED_MCP_TOOLS in the frontend
// (quasaraiseo/lib/admin-mcp-api.ts).

export type McpToolContext = {
  userId: string;
  email: string;
  /** Tools that change something report what they changed, for the External MCP tracker. */
  track?: (change: TrackedChange) => void;
  /** Connected through MCP for Clients Portal, not with a key from Settings → MCP access. */
  tracked?: boolean;
  /** Name of the connected app, for example "Claude". */
  appName?: string;
};

export type TrackedChange = {
  /** What was changed, for example 'table "User"' or 'file skills/a.md'. */
  target: string;
  /** One line in plain words: "Updated 2 rows in User". */
  summary: string;
  before?: unknown;
  after?: unknown;
  /** How to take the change back; absent when it cannot be undone. */
  undo?: Record<string, unknown>;
};

export type McpToolAnnotations = { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean };

export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** "manage" tools change WordPress sites and need manage or full access; "full" tools reach the database, storage and server. Default "read". */
  access: "read" | "manage" | "full";
  /** Only for connections whose calls are tracked: not for keys from Settings → MCP access. */
  trackedOnly?: boolean;
  /** Name of a true/false argument that makes a read tool save something; needs manage access and a tracked connection. */
  writeOption?: string;
  /** Other words for the same tool on tracked connections. */
  forTracked?: { title: string; description: string };
  annotations: McpToolAnnotations;
  run(args: unknown, ctx: McpToolContext): Promise<unknown>;
}

export function tool<S extends z.ZodType>(def: {
  name: string;
  title: string;
  description: string;
  input: S;
  access?: "read" | "manage" | "full";
  /** Full tools that only look (database reads, server status). */
  readOnly?: boolean;
  destructive?: boolean;
  idempotent?: boolean;
  trackedOnly?: boolean;
  writeOption?: string;
  forTracked?: { title: string; description: string };
  run: (args: z.output<S>, ctx: McpToolContext) => Promise<unknown>;
}): McpTool {
  const { $schema: _schema, ...inputSchema } = z.toJSONSchema(def.input) as Record<string, unknown>;
  void _schema;
  return {
    name: def.name,
    title: def.title,
    description: def.description,
    inputSchema,
    access: def.access ?? "read",
    trackedOnly: def.trackedOnly,
    writeOption: def.writeOption,
    forTracked: def.forTracked,
    annotations: {
      readOnlyHint: (def.access ?? "read") === "read" || def.readOnly === true,
      destructiveHint: def.destructive === true,
      idempotentHint: def.idempotent ?? ((def.access ?? "read") === "read" || def.readOnly === true),
    },
    run: (args, ctx) => def.run(def.input.parse(args ?? {}), ctx),
  };
}

// ─── Shared inputs ───

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const days = z.number().int().min(1).max(365).optional().describe("How many days back. Default 30.");
const limit = (fallback: number, max: number) =>
  z.number().int().min(1).max(max).optional().describe(`Most rows to return. Default ${fallback}, max ${max}.`);

function dayString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Last 28 days unless the caller says otherwise. */
function dateRange(args: { startDate?: string; endDate?: string }) {
  const endDate = args.endDate ?? dayString(new Date());
  const startDate = args.startDate ?? dayString(new Date(Date.parse(endDate) - 27 * 86_400_000));
  return { startDate, endDate };
}

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Failed.";
}

// ─── Tools ───

export const MCP_TOOLS: McpTool[] = [
  tool({
    name: "list_websites",
    title: "List websites",
    description: "Every website in the system: Search Console sites and Analytics properties from all Google accounts, WordPress sites and brand profiles. Use the siteUrl and propertyId from here in the report tools.",
    input: z.object({}),
    run: async (_args, ctx) => {
      const [sites, properties, wordpress, brands] = await Promise.all([
        googleService.getSearchConsoleSites(ctx.userId).catch((error) => ({ error: errorText(error) })),
        googleService.getAnalyticsProperties(ctx.userId).catch((error) => ({ error: errorText(error) })),
        prisma.wordPressSite.findMany({
          select: { siteUrl: true, siteName: true, connected: true, lastSyncAt: true, user: { select: { email: true } } },
          orderBy: { createdAt: "asc" },
        }),
        prisma.branding.findMany({
          select: { companyName: true, website: true, industry: true, user: { select: { email: true } } },
          orderBy: { createdAt: "asc" },
        }),
      ]);
      return {
        searchConsoleSites: Array.isArray(sites)
          ? sites.map((s) => ({ siteUrl: s.siteUrl, permission: s.permissionLevel, googleAccount: s.accountEmail }))
          : sites,
        analyticsProperties: Array.isArray(properties)
          ? properties.map((p) => ({ propertyId: p.propertyId, name: p.displayName, websiteUrls: p.websiteUrls, googleAccount: p.accountEmail }))
          : properties,
        wordpressSites: wordpress.map((w) => ({ siteUrl: w.siteUrl, name: w.siteName, connected: w.connected, lastSyncAt: w.lastSyncAt, owner: w.user.email })),
        brands: brands.map((b) => ({ company: b.companyName, website: b.website, industry: b.industry, owner: b.user.email })),
      };
    },
  }),

  tool({
    name: "list_google_accounts",
    title: "List Google accounts",
    description: "Connected Google accounts and which services each one gives access to.",
    input: z.object({}),
    run: async () => (await listGoogleAccounts()).map(toPublic),
  }),

  tool({
    name: "search_console_report",
    title: "Search Console report",
    description: "Clicks, impressions, CTR and position for a site from Google Search Console, with totals for the period. Split by date, query, page, country or device. Defaults to the last 28 days by date.",
    input: z.object({
      siteUrl: z.string().min(1).describe("Exactly as list_websites shows it, e.g. https://example.com/ or sc-domain:example.com"),
      startDate: isoDay.optional(),
      endDate: isoDay.optional(),
      dimensions: z.array(z.enum(["date", "query", "page", "country", "device", "searchAppearance"])).max(3).optional()
        .describe("How to split the rows. Default [\"date\"]."),
      searchType: z.enum(["web", "image", "video", "news", "discover", "googleNews"]).optional(),
      rowLimit: limit(100, 1000),
    }),
    run: async (args, ctx) => {
      const range = dateRange(args);
      const dimensions = args.dimensions?.length ? args.dimensions : ["date"];
      const [rows, daily] = await Promise.all([
        googleService.getSearchConsoleByDimension(ctx.userId, args.siteUrl, range.startDate, range.endDate, {
          dimensions,
          searchType: args.searchType,
          rowLimit: args.rowLimit ?? 100,
        }),
        // Date rows are complete; the totals must come from them, not from query rows.
        googleService.getSearchConsoleDaily(ctx.userId, args.siteUrl, range.startDate, range.endDate, args.searchType),
      ]);
      const clicks = daily.reduce((sum, r) => sum + r.clicks, 0);
      const impressions = daily.reduce((sum, r) => sum + r.impressions, 0);
      const position = impressions > 0 ? daily.reduce((sum, r) => sum + r.position * r.impressions, 0) / impressions : 0;
      return {
        siteUrl: args.siteUrl,
        ...range,
        totals: { clicks, impressions, ctr: impressions > 0 ? round(clicks / impressions, 4) : 0, position: round(position, 1) },
        dimensions,
        rows: rows.map((r) => ({
          ...Object.fromEntries(dimensions.map((d, i) => [d, r.keys[i]])),
          clicks: r.clicks,
          impressions: r.impressions,
          ctr: round(r.ctr, 4),
          position: round(r.position, 1),
        })),
      };
    },
  }),

  tool({
    name: "analytics_report",
    title: "Analytics report",
    description: "Google Analytics 4 report for a property: users, sessions, page views, engagement and any other GA4 metric, split by dimensions such as date, pagePath, sessionDefaultChannelGroup, country or deviceCategory. Defaults to the last 28 days by date.",
    input: z.object({
      propertyId: z.string().regex(/^\d+$/, "The numeric GA4 property id from list_websites."),
      startDate: isoDay.optional(),
      endDate: isoDay.optional(),
      metrics: z.array(z.string().min(1)).min(1).max(10).optional()
        .describe("GA4 metric names. Default totalUsers, sessions, screenPageViews, engagementRate, averageSessionDuration."),
      dimensions: z.array(z.string().min(1)).max(4).optional().describe("GA4 dimension names. Default [\"date\"]."),
      limit: limit(50, 1000),
    }),
    run: async (args, ctx) => {
      const range = dateRange(args);
      const report = await googleService.getAnalyticsReport(ctx.userId, args.propertyId, {
        ...range,
        metrics: args.metrics ?? ["totalUsers", "sessions", "screenPageViews", "engagementRate", "averageSessionDuration"],
        dimensions: args.dimensions?.length ? args.dimensions : ["date"],
        limit: args.limit ?? 50,
      });
      return {
        propertyId: args.propertyId,
        ...range,
        totals: Object.fromEntries(report.totals.map((t) => [t.metric, t.value])),
        rows: report.rows.map((r) => ({
          ...Object.fromEntries(report.dimensions.map((d, i) => [d, r.dimensionValues[i]])),
          ...Object.fromEntries(report.metrics.map((m, i) => [m, r.metricValues[i]])),
        })),
      };
    },
  }),

  tool({
    name: "analytics_realtime",
    title: "Analytics realtime",
    description: "People on a site right now (last 30 minutes), by country.",
    input: z.object({ propertyId: z.string().regex(/^\d+$/, "The numeric GA4 property id from list_websites.") }),
    run: async (args, ctx) => googleService.getRealtimeReport(ctx.userId, args.propertyId),
  }),

  tool({
    name: "team_activity",
    title: "Team activity",
    description: "Everyone's AI tokens, active time, tool runs, top website and cost, busiest first: who works the most.",
    input: z.object({ days }),
    run: async (args) => computeTeamInsights(args.days ?? 30),
  }),

  tool({
    name: "user_activity",
    title: "One person's activity",
    description: "One person's activity in detail: tokens per area, time and work per website, and the tools they used. Give their email (or user id from team_activity).",
    input: z.object({
      email: z.string().optional(),
      userId: z.string().optional(),
      days,
    }),
    run: async (args) => {
      if (!args.email && !args.userId) throw new Error("Give an email or a userId.");
      const user = await prisma.user.findFirst({
        where: args.userId ? { id: args.userId } : { email: { equals: args.email!, mode: "insensitive" } },
        select: { id: true, name: true, email: true, role: true },
      });
      if (!user) throw new Error("No person with that email or id.");
      return { user, ...(await computeInsights(user.id, args.days ?? 30)) };
    },
  }),

  tool({
    name: "ai_costs",
    title: "AI costs",
    description: "API spend by day, model, feature and person, with the 20 most recent calls.",
    input: z.object({ days }),
    run: async (args) => {
      const to = new Date();
      const from = new Date(to.getTime() - (args.days ?? 30) * 86_400_000);
      const summary = await computeCostSummary(from, to);
      return { ...summary, recent: summary.recent.slice(0, 20) };
    },
  }),

  tool({
    name: "list_scheduled_posts",
    title: "Scheduled posts",
    description: "Posts queued for publishing by MCP Chat, for everyone, with website, time (site-local), status and link once published. Soonest first.",
    input: z.object({
      status: z.string().optional().describe("queued, running, done, failed or cancelled"),
      from: isoDay.optional().describe("Only posts scheduled on or after this day."),
      to: isoDay.optional().describe("Only posts scheduled on or before this day."),
      limit: limit(100, 500),
    }),
    run: async (args) => {
      await ensureScheduledPostTable();
      return prisma.$queryRawUnsafe(
        `SELECT p."scheduledAt", p."status", p."topic", p."title", p."postType", p."permalink", p."wpStatus", p."error",
                p."createdAt", u."email" AS "createdBy", s."siteName", s."siteUrl"
         FROM "ScheduledPost" p
         LEFT JOIN "User" u ON u."id" = p."userId"
         LEFT JOIN "WordPressSite" s ON s."id" = p."siteId"
         WHERE ($1::text IS NULL OR p."status" = $1)
           AND ($2::text IS NULL OR left(p."scheduledAt", 10) >= $2)
           AND ($3::text IS NULL OR left(p."scheduledAt", 10) <= $3)
         ORDER BY p."scheduledAt" ASC
         LIMIT $4`,
        args.status ?? null, args.from ?? null, args.to ?? null, args.limit ?? 100);
    },
  }),

  tool({
    name: "list_content_changes",
    title: "Content changes",
    description: "Posts and pages MCP Chat created or edited, for everyone: what changed, on which website, who did it and when. Newest first.",
    input: z.object({ days, limit: limit(100, 500) }),
    run: async (args) => {
      await ensureChangeTable();
      return prisma.$queryRawUnsafe(
        `SELECT c."createdAt", c."label", c."title", c."postType", c."url", c."revertedAt",
                u."email" AS "by", s."siteName", s."siteUrl"
         FROM "McpChange" c
         LEFT JOIN "User" u ON u."id" = c."userId"
         LEFT JOIN "WordPressSite" s ON s."id" = c."siteId"
         WHERE c."createdAt" >= $1
         ORDER BY c."createdAt" DESC
         LIMIT $2`,
        new Date(Date.now() - (args.days ?? 30) * 86_400_000), args.limit ?? 100);
    },
  }),

  tool({
    name: "list_generation_jobs",
    title: "Post Writer jobs",
    description: "Post Writer jobs for everyone and their status. Newest first.",
    input: z.object({
      status: z.enum(["idle", "generating", "completed", "failed"]).optional(),
      limit: limit(50, 200),
    }),
    run: async (args) => {
      const jobs = await prisma.generationJob.findMany({
        where: args.status ? { status: args.status } : {},
        orderBy: { createdAt: "desc" },
        take: args.limit ?? 50,
        select: {
          status: true, prompt: true, errorMessage: true, model: true, result: true,
          createdAt: true, startedAt: true, completedAt: true, user: { select: { email: true } },
        },
      });
      return jobs.map(({ result, prompt, user, ...job }) => ({
        ...job,
        title: result && typeof result === "object" && "title" in result ? (result as { title?: unknown }).title ?? null : null,
        prompt: prompt.length > 200 ? `${prompt.slice(0, 200)}…` : prompt,
        by: user.email,
      }));
    },
  }),

  tool({
    name: "list_tasks",
    title: "SEO tasks",
    description: "SEO tasks of the team (Quasar → Tasks) with id, assignee, status, priority, website and due date. Most recently updated first. Use the id with update_task and add_task_comment.",
    input: z.object({
      status: z.enum(["todo", "in_progress", "review", "done"]).optional(),
      assignee: z.string().optional().describe("Part of the assignee's name."),
      limit: limit(100, 500),
    }),
    run: async (args) => prisma.seoTask.findMany({
      where: {
        ...(args.status ? { status: args.status } : {}),
        ...(args.assignee ? { assignee: { contains: args.assignee, mode: "insensitive" as const } } : {}),
      },
      orderBy: { updatedAt: "desc" },
      take: args.limit ?? 100,
      select: {
        id: true, title: true, description: true, assignee: true, status: true, priority: true, workType: true, websiteUrl: true,
        dueDate: true, progress: true, tags: true, updatedAt: true,
      },
    }),
  }),

  tool({
    name: "list_strategy_sessions",
    title: "MCP Chat threads",
    description: "MCP Chat threads per website (keyword research and content plans): who owns each, how long it is and when it was last used.",
    input: z.object({
      website: z.string().optional().describe("Part of the website name or URL."),
      limit: limit(50, 200),
    }),
    run: async (args) => prisma.$queryRawUnsafe(
      `SELECT s."websiteName", s."websiteUrl", s."createdAt", s."updatedAt", u."email" AS "owner",
              CASE WHEN jsonb_typeof(s."messages") = 'array' THEN jsonb_array_length(s."messages") ELSE 0 END AS "messages"
       FROM "KeywordChatSession" s
       LEFT JOIN "User" u ON u."id" = s."userId"
       WHERE ($1::text IS NULL OR s."websiteUrl" ILIKE $1 OR s."websiteName" ILIKE $1)
       ORDER BY s."updatedAt" DESC
       LIMIT $2`,
      args.website ? `%${args.website}%` : null, args.limit ?? 50),
  }),
];
