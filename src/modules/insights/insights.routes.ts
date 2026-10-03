import { Router, type Request, type Response } from "express";

import { requireAuth, requireSuperUser } from "../auth/auth.middleware.js";
import { prisma } from "../../lib/prisma.js";

// A person's own activity summary for the Overview page: how many AI tokens
// they used and on what, which website they spent the most time on, and which
// tools they used. Always scoped to the signed-in user, admins included.
export const insightsRouter = Router();
insightsRouter.use(requireAuth);

type ChatMessage = {
  role?: string;
  timestamp?: number;
  toolCalls?: Array<{ name?: string }>;
};

// Gaps between messages up to this long count as active time; longer gaps mean
// the person stepped away.
const ACTIVE_GAP_MS = 10 * 60 * 1000;
// Each burst of activity gets a minute, so a single message isn't worth 0.
const BURST_BONUS_MS = 60 * 1000;

function siteKey(name: string | null, url: string | null): { key: string; label: string; url: string | null } {
  const host = (url || "").replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase();
  if (host) return { key: host, label: name?.trim() || host, url: host };
  if (name?.trim()) return { key: `name:${name.trim().toLowerCase()}`, label: name.trim(), url: null };
  return { key: "none", label: "No website chosen", url: null };
}

function activeMs(times: number[]): number {
  const sorted = [...times].sort((a, b) => a - b);
  let total = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0 || sorted[i] - sorted[i - 1] > ACTIVE_GAP_MS) total += BURST_BONUS_MS;
    else total += sorted[i] - sorted[i - 1];
  }
  return total;
}

export type Insights = Awaited<ReturnType<typeof computeInsights>>;

export async function computeInsights(userId: string, days: number) {
  const since = new Date(Date.now() - days * 86_400_000);

    // Tokens (the usage table may not exist yet on a fresh deploy).
    let byFeature: Array<{ feature: string; tokens: number; calls: number }> = [];
    let costUsd = 0;
    let lastUsageAt = 0;
    let tokensBySession = new Map<string, number>();
    try {
      const rows = await prisma.$queryRawUnsafe<Array<{ feature: string; tokens: number; calls: number }>>(
        `SELECT "feature", COALESCE(SUM("inputTokens" + "outputTokens"),0)::float8 AS "tokens", COUNT(*)::int AS "calls"
         FROM "AiUsageLog" WHERE "userId" = $1 AND "createdAt" >= $2 AND "kind" <> 'data'
         GROUP BY 1 ORDER BY 2 DESC`, userId, since);
      byFeature = rows;
      const sess = await prisma.$queryRawUnsafe<Array<{ sessionId: string; tokens: number }>>(
        `SELECT "sessionId", COALESCE(SUM("inputTokens" + "outputTokens"),0)::float8 AS "tokens"
         FROM "AiUsageLog" WHERE "userId" = $1 AND "createdAt" >= $2 AND "sessionId" IS NOT NULL AND "kind" <> 'data'
         GROUP BY 1`, userId, since);
      tokensBySession = new Map(sess.map((r) => [r.sessionId, r.tokens]));
      const [extra] = await prisma.$queryRawUnsafe<Array<{ cost: number; last: Date | null }>>(
        `SELECT COALESCE(SUM("costUsd"),0)::float8 AS "cost", MAX("createdAt") AS "last"
         FROM "AiUsageLog" WHERE "userId" = $1 AND "createdAt" >= $2`, userId, since);
      costUsd = extra?.cost ?? 0;
      lastUsageAt = extra?.last ? new Date(extra.last).getTime() : 0;
    } catch { /* tracking not set up yet: show zeros */ }

    // Websites and tools come from the person's MCP chat threads.
    const sessions = await prisma.keywordChatSession.findMany({
      where: { userId, updatedAt: { gte: since } },
      select: { id: true, websiteName: true, websiteUrl: true, messages: true },
    });

    const sites = new Map<string, { label: string; url: string | null; times: number[]; chats: number; messages: number; toolCalls: number; tokens: number }>();
    const tools = new Map<string, number>();
    const allTimes: number[] = [];

    for (const s of sessions) {
      const { key, label, url } = siteKey(s.websiteName, s.websiteUrl);
      const site = sites.get(key) ?? { label, url, times: [], chats: 0, messages: 0, toolCalls: 0, tokens: 0 };
      site.chats += 1;
      site.tokens += tokensBySession.get(s.id) ?? 0;
      for (const m of ((s.messages as unknown as ChatMessage[]) || [])) {
        const at = typeof m.timestamp === "number" ? m.timestamp : 0;
        if (!at || at < since.getTime()) continue;
        site.times.push(at);
        allTimes.push(at);
        if (m.role === "user") site.messages += 1;
        for (const tc of m.toolCalls || []) {
          if (!tc?.name) continue;
          site.toolCalls += 1;
          tools.set(tc.name, (tools.get(tc.name) ?? 0) + 1);
        }
      }
      sites.set(key, site);
    }

    const websites = [...sites.values()]
      .filter((s) => s.times.length > 0 || s.tokens > 0)
      .map((s) => ({
        name: s.label,
        url: s.url,
        minutes: Math.round(activeMs(s.times) / 60_000),
        chats: s.chats,
        messages: s.messages,
        toolCalls: s.toolCalls,
        tokens: Math.round(s.tokens),
      }))
      .sort((a, b) => b.minutes - a.minutes || b.tokens - a.tokens);

    const toolList = [...tools.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    const totalTokens = byFeature.reduce((sum, f) => sum + f.tokens, 0);
    const lastActiveAt = Math.max(0, ...allTimes, lastUsageAt);

    return {
      days,
      totals: {
        tokens: Math.round(totalTokens),
        aiCalls: byFeature.reduce((sum, f) => sum + f.calls, 0),
        activeMinutes: Math.round(activeMs(allTimes) / 60_000),
        toolCalls: toolList.reduce((sum, t) => sum + t.count, 0),
        distinctTools: toolList.length,
        chats: sessions.length,
      },
      byFeature: byFeature.map((f) => ({ ...f, tokens: Math.round(f.tokens) })),
      websites: websites.slice(0, 8),
      tools: toolList.slice(0, 8),
      lastActiveAt: lastActiveAt ? new Date(lastActiveAt).toISOString() : null,
      costUsd,
    };
}

function parseDays(value: unknown): number {
  return Math.min(365, Math.max(1, Number(value) || 30));
}

// A person's own summary. Cost is left out: dollars are an admin view.
insightsRouter.get("/me", async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const { costUsd: _cost, ...mine } = await computeInsights(request.user.sub, parseDays(request.query.days));
    void _cost;
    response.json(mine);
  } catch (error) {
    response.status(500).json({ message: error instanceof Error ? error.message : "Could not load your activity." });
  }
});

// ─── Admin: everyone's activity ───

// One person's summary, exactly as they see it, plus their cost.
insightsRouter.get("/users/:userId", requireSuperUser, async (request: Request, response: Response) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: String(request.params.userId) }, select: { id: true, name: true, email: true, role: true } });
    if (!user) { response.status(404).json({ message: "User not found." }); return; }
    response.json({ user, ...(await computeInsights(user.id, parseDays(request.query.days))) });
  } catch (error) {
    response.status(500).json({ message: error instanceof Error ? error.message : "Could not load this user's activity." });
  }
});

/** Everyone's activity, busiest first. Also used by the admin MCP server. */
export async function computeTeamInsights(days: number) {
  const users = await prisma.user.findMany({
    select: { id: true, name: true, email: true, role: true, createdAt: true },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const rows: Array<{ user: (typeof users)[number]; insights: Insights }> = [];
  for (let i = 0; i < users.length; i += 5) {
    const chunk = users.slice(i, i + 5);
    const done = await Promise.all(chunk.map(async (user) => ({ user, insights: await computeInsights(user.id, days) })));
    rows.push(...done);
  }
  const list = rows.map(({ user, insights }) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    lastActiveAt: insights.lastActiveAt,
    activeMinutes: insights.totals.activeMinutes,
    tokens: insights.totals.tokens,
    aiCalls: insights.totals.aiCalls,
    distinctTools: insights.totals.distinctTools,
    toolCalls: insights.totals.toolCalls,
    chats: insights.totals.chats,
    costUsd: insights.costUsd,
    topWebsite: insights.websites.find((w) => w.minutes > 0)?.name ?? null,
    topTool: insights.tools[0]?.name ?? null,
    topArea: insights.byFeature[0]?.feature ?? null,
  })).sort((a, b) => b.tokens - a.tokens || b.activeMinutes - a.activeMinutes);

  return {
    days,
    totals: {
      users: list.length,
      activeUsers: list.filter((u) => u.tokens > 0 || u.activeMinutes > 0 || u.toolCalls > 0).length,
      tokens: list.reduce((s, u) => s + u.tokens, 0),
      activeMinutes: list.reduce((s, u) => s + u.activeMinutes, 0),
      toolCalls: list.reduce((s, u) => s + u.toolCalls, 0),
      costUsd: list.reduce((s, u) => s + u.costUsd, 0),
    },
    users: list,
  };
}

insightsRouter.get("/users", requireSuperUser, async (request: Request, response: Response) => {
  try {
    response.json(await computeTeamInsights(parseDays(request.query.days)));
  } catch (error) {
    response.status(500).json({ message: error instanceof Error ? error.message : "Could not load team activity." });
  }
});
