import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

import type { Request } from "express";

import { logger } from "../config/logger.js";
import { prisma } from "./prisma.js";

// Records the tokens and cost of every paid API call (OpenAI, OpenRouter,
// DataForSEO) by watching outgoing fetch requests, so each of the many call
// sites doesn't need its own bookkeeping. The request that triggered the call
// (and so the user and feature) comes from AsyncLocalStorage.
//
// Tables are created with raw SQL on startup, so deploying needs no Prisma
// migration or client regeneration.

type UsageContext = { req?: Request; userId?: string; feature: string; sessionId?: string };

export const usageContext = new AsyncLocalStorage<UsageContext>();

export function runWithUsageContext<T>(ctx: UsageContext, fn: () => T): T {
  return usageContext.run(ctx, fn);
}

const FEATURE_BY_PREFIX: Array<[string, string]> = [
  ["/api/keyword-mcp", "Quasar MCP"],
  ["/api/keyword-research", "Keyword research"],
  ["/api/wordpress", "Post Create"],
  ["/api/agent", "Audit MCP"],
  ["/api/web-builder", "Web builder"],
  ["/api/branding", "Branding"],
  ["/api/ai-provider", "Settings"],
  ["/api/cron", "Scheduled jobs"],
  ["/api/google", "Google"],
  ["/api/client-links/greetings", "Client greetings"],
];

export function featureForPath(path: string): string {
  return FEATURE_BY_PREFIX.find(([prefix]) => path.startsWith(prefix))?.[1] ?? "Other";
}

function currentAttribution(): { userId: string | null; feature: string; sessionId: string | null } {
  const ctx = usageContext.getStore();
  const userId = ctx?.userId ?? ctx?.req?.user?.sub ?? null;
  return { userId, feature: ctx?.feature ?? "Background", sessionId: ctx?.sessionId ?? null };
}

/** Ties API calls made from here on in this request to one MCP chat thread. */
export function setUsageSession(sessionId: string): void {
  const ctx = usageContext.getStore();
  if (ctx) ctx.sessionId = sessionId;
}

// ─── Tables ───

export async function ensureUsageTables(): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "AiUsageLog" (
      "id" TEXT PRIMARY KEY,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "userId" TEXT,
      "feature" TEXT NOT NULL,
      "provider" TEXT NOT NULL,
      "model" TEXT NOT NULL,
      "kind" TEXT NOT NULL,
      "inputTokens" INTEGER NOT NULL DEFAULT 0,
      "cachedTokens" INTEGER NOT NULL DEFAULT 0,
      "outputTokens" INTEGER NOT NULL DEFAULT 0,
      "reasoningTokens" INTEGER NOT NULL DEFAULT 0,
      "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
      "costSource" TEXT NOT NULL
    )`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "AiUsageLog" ADD COLUMN IF NOT EXISTS "sessionId" TEXT`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "AiUsageLog_user_idx" ON "AiUsageLog" ("userId", "createdAt")`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "AiUsageLog_createdAt_idx" ON "AiUsageLog" ("createdAt")`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "AiUsageLog_model_idx" ON "AiUsageLog" ("model")`);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "AiModelPrice" (
      "model" TEXT PRIMARY KEY,
      "inputPer1M" DOUBLE PRECISION NOT NULL,
      "cachedInputPer1M" DOUBLE PRECISION,
      "outputPer1M" DOUBLE PRECISION NOT NULL,
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
}

// ─── Prices ───

export type ModelPrice = { inputPer1M: number; cachedInputPer1M: number | null; outputPer1M: number; source: "custom" | "synced" | "catalog" };

let catalogPrices: Map<string, { input: number; output: number }> | null = null;

async function loadCatalogPrices(): Promise<Map<string, { input: number; output: number }>> {
  if (catalogPrices) return catalogPrices;
  const { CURATED_OPENAI_MODELS, CURATED_OPENROUTER_MODELS } = await import("../modules/ai-provider/ai-provider.service.js");
  const map = new Map<string, { input: number; output: number }>();
  for (const m of [...CURATED_OPENAI_MODELS, ...CURATED_OPENROUTER_MODELS]) {
    const pair = m.label.match(/\$([\d.]+)\s*\/\s*\$([\d.]+)\s*per 1M/i);
    if (pair) map.set(m.id, { input: Number(pair[1]), output: Number(pair[2]) });
    else if (/\bFREE\b|\(\$0[,)]/.test(m.label)) map.set(m.id, { input: 0, output: 0 });
  }
  catalogPrices = map;
  return map;
}

// Providers sometimes report a dated snapshot ("gpt-4o-2024-08-06"); fall back
// to the base name when the exact id has no price.
function candidateIds(model: string): string[] {
  const ids = [model];
  const undated = model.replace(/-\d{4}-\d{2}-\d{2}$/, "");
  if (undated !== model) ids.push(undated);
  if (model.includes("/")) ids.push(model.split("/").pop()!);
  return ids;
}

export async function priceFor(model: string, provider: string): Promise<ModelPrice | null> {
  const ids = candidateIds(model);
  const custom = await prisma.$queryRawUnsafe<Array<{ model: string; inputPer1M: number; cachedInputPer1M: number | null; outputPer1M: number }>>(
    `SELECT "model", "inputPer1M", "cachedInputPer1M", "outputPer1M" FROM "AiModelPrice" WHERE "model" = ANY($1::text[])`,
    ids,
  );
  for (const id of ids) {
    const row = custom.find((r) => r.model === id);
    if (row) return { inputPer1M: row.inputPer1M, cachedInputPer1M: row.cachedInputPer1M, outputPer1M: row.outputPer1M, source: "custom" };
  }
  const synced = await prisma.aiModel.findFirst({
    where: { modelId: { in: ids }, provider, inputCostPer1M: { not: null }, outputCostPer1M: { not: null } },
  });
  if (synced) return { inputPer1M: synced.inputCostPer1M!, cachedInputPer1M: null, outputPer1M: synced.outputCostPer1M!, source: "synced" };
  const catalog = await loadCatalogPrices();
  for (const id of ids) {
    const hit = catalog.get(id);
    if (hit) return { inputPer1M: hit.input, cachedInputPer1M: null, outputPer1M: hit.output, source: "catalog" };
  }
  return null;
}

type Tokens = { inputTokens: number; cachedTokens: number; outputTokens: number; reasoningTokens: number };

// Cached input tokens are billed at the cached price when one is known;
// otherwise at the normal input price (an upper bound, never an undercount).
export function costFromPrice(t: Tokens, p: ModelPrice): number {
  const uncached = Math.max(0, t.inputTokens - t.cachedTokens);
  const cachedRate = p.cachedInputPer1M ?? p.inputPer1M;
  return (uncached * p.inputPer1M + t.cachedTokens * cachedRate + t.outputTokens * p.outputPer1M) / 1_000_000;
}

// ─── Recording ───

async function record(entry: {
  provider: string; model: string; kind: string; tokens: Tokens; providerCost?: number | null;
}) {
  const { userId, feature, sessionId } = currentAttribution();
  let costUsd = 0;
  let costSource = "unpriced";
  if (typeof entry.providerCost === "number" && Number.isFinite(entry.providerCost)) {
    costUsd = entry.providerCost;
    costSource = "provider";
  } else {
    const price = await priceFor(entry.model, entry.provider);
    if (price) {
      costUsd = costFromPrice(entry.tokens, price);
      costSource = price.source;
    }
  }
  await prisma.$executeRawUnsafe(
    `INSERT INTO "AiUsageLog" ("id","userId","feature","provider","model","kind","inputTokens","cachedTokens","outputTokens","reasoningTokens","costUsd","costSource","sessionId")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    randomUUID(), userId, feature, entry.provider, entry.model, entry.kind,
    entry.tokens.inputTokens, entry.tokens.cachedTokens, entry.tokens.outputTokens, entry.tokens.reasoningTokens,
    costUsd, costSource, sessionId,
  );
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function tokensFromUsage(usage: any): Tokens {
  // Chat completions: prompt/completion; images & Responses API: input/output.
  const input = num(usage?.prompt_tokens) || num(usage?.input_tokens);
  const output = num(usage?.completion_tokens) || num(usage?.output_tokens);
  const cached = num(usage?.prompt_tokens_details?.cached_tokens) || num(usage?.input_tokens_details?.cached_tokens);
  const reasoning = num(usage?.completion_tokens_details?.reasoning_tokens) || num(usage?.output_tokens_details?.reasoning_tokens);
  return { inputTokens: input, cachedTokens: cached, outputTokens: output, reasoningTokens: reasoning };
}

function requestModel(init: RequestInit | undefined): string | null {
  const body = init?.body;
  if (typeof body === "string") {
    try { return (JSON.parse(body) as { model?: string }).model ?? null; } catch { return null; }
  }
  if (body instanceof FormData) {
    const m = body.get("model");
    return typeof m === "string" ? m : null;
  }
  return null;
}

type Target = { provider: "openai" | "openrouter" | "dataforseo"; kind: string };

function classify(url: string): Target | null {
  if (url.startsWith("https://api.openai.com/")) {
    if (url.includes("/chat/completions")) return { provider: "openai", kind: "chat" };
    if (url.includes("/images/")) return { provider: "openai", kind: "image" };
    if (url.includes("/responses")) return { provider: "openai", kind: "chat" };
    if (url.includes("/embeddings")) return { provider: "openai", kind: "embedding" };
    return null;
  }
  if (url.startsWith("https://openrouter.ai/api/")) {
    if (url.includes("/chat/completions")) return { provider: "openrouter", kind: "chat" };
    return null;
  }
  if (url.startsWith("https://api.dataforseo.com/")) return { provider: "dataforseo", kind: "data" };
  return null;
}

let installed = false;

export function installUsageTracking(): void {
  if (installed) return;
  installed = true;
  const realFetch = globalThis.fetch.bind(globalThis);

  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const target = classify(url);
    if (!target) return realFetch(input, init);

    let effectiveInit = init;
    let streamed = false;
    if (typeof init?.body === "string") {
      try {
        const parsed = JSON.parse(init.body) as Record<string, unknown>;
        streamed = parsed.stream === true;
        // Ask OpenRouter for the exact billed cost of each call.
        if (target.provider === "openrouter" && !streamed) {
          effectiveInit = { ...init, body: JSON.stringify({ ...parsed, usage: { ...(parsed.usage as object || {}), include: true } }) };
        }
      } catch { /* not JSON; leave as is */ }
    }

    const response = await realFetch(input, effectiveInit);
    if (!response.ok || streamed) return response;

    // Read the usage from a copy so the caller's body stays untouched, and
    // never let bookkeeping failures affect the real request.
    const copy = response.clone();
    const reqModel = requestModel(init);
    void (async () => {
      try {
        const data = await copy.json() as any;
        if (target.provider === "dataforseo") {
          const cost = num(data?.cost);
          const endpoint = new URL(url).pathname.replace(/^\/v3\//, "");
          await record({ provider: "dataforseo", model: endpoint, kind: "data", tokens: { inputTokens: 0, cachedTokens: 0, outputTokens: 0, reasoningTokens: 0 }, providerCost: cost });
          return;
        }
        if (!data?.usage) return;
        await record({
          provider: target.provider,
          // The requested id is what the admin picked; the response may add a date suffix.
          model: String(reqModel || data.model || "unknown"),
          kind: target.kind,
          tokens: tokensFromUsage(data.usage),
          providerCost: target.provider === "openrouter" ? (typeof data.usage.cost === "number" ? data.usage.cost : null) : null,
        });
      } catch (error) {
        logger.warn({ error: error instanceof Error ? error.message : error, url }, "Could not record API usage");
      }
    })();
    return response;
  }) as typeof fetch;
}
