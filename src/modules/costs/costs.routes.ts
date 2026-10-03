import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { requireAuth, requireSuperUser } from "../auth/auth.middleware.js";
import { prisma } from "../../lib/prisma.js";
import { priceFor } from "../../lib/ai-usage.js";

// API cost reporting for the super user. Figures come from the AiUsageLog
// table written by lib/ai-usage.ts.
export const costsRouter = Router();
costsRouter.use(requireAuth, requireSuperUser);

type Row = Record<string, unknown>;

// Sums come back as bigint/numeric; normalise everything to plain numbers.
function plain<T extends Row>(rows: T[]): T[] {
  return rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : v])) as T);
}

function range(request: Request): { from: Date; to: Date } {
  const days = Math.min(365, Math.max(1, Number(request.query.days) || 30));
  const to = request.query.to ? new Date(String(request.query.to)) : new Date();
  const from = request.query.from ? new Date(String(request.query.from)) : new Date(to.getTime() - days * 86_400_000);
  return { from, to };
}

function sums(t = ""): string {
  const c = (name: string) => `${t}"${name}"`;
  return `
  COUNT(*)::int AS "calls",
  COALESCE(SUM(${c("inputTokens")}),0)::float8 AS "inputTokens",
  COALESCE(SUM(${c("cachedTokens")}),0)::float8 AS "cachedTokens",
  COALESCE(SUM(${c("outputTokens")}),0)::float8 AS "outputTokens",
  COALESCE(SUM(${c("costUsd")}),0)::float8 AS "costUsd",
  COUNT(*) FILTER (WHERE ${c("costSource")} = 'unpriced')::int AS "unpricedCalls"`;
}
const SUMS = sums();

/** Spend between two dates, by day, model, feature and person. Also used by the admin MCP server. */
export async function computeCostSummary(from: Date, to: Date) {
  const where = `WHERE "createdAt" >= $1 AND "createdAt" <= $2`;
  const [totals] = plain(await prisma.$queryRawUnsafe<Row[]>(`SELECT ${SUMS} FROM "AiUsageLog" ${where}`, from, to));
  const byDay = plain(await prisma.$queryRawUnsafe<Row[]>(
    `SELECT to_char(date_trunc('day', "createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS "day", ${SUMS}
     FROM "AiUsageLog" ${where} GROUP BY 1 ORDER BY 1`, from, to));
  const byModel = plain(await prisma.$queryRawUnsafe<Row[]>(
    `SELECT "provider", "model", ${SUMS}, array_agg(DISTINCT "costSource") AS "costSources"
     FROM "AiUsageLog" ${where} GROUP BY 1, 2 ORDER BY "costUsd" DESC, "calls" DESC`, from, to));
  const byFeature = plain(await prisma.$queryRawUnsafe<Row[]>(
    `SELECT "feature", ${SUMS} FROM "AiUsageLog" ${where} GROUP BY 1 ORDER BY "costUsd" DESC`, from, to));
  const byUser = plain(await prisma.$queryRawUnsafe<Row[]>(
    `SELECT l."userId", u."name", u."email", ${sums("l.")}
     FROM "AiUsageLog" l LEFT JOIN "User" u ON u."id" = l."userId"
     ${where.replace(/"createdAt"/g, 'l."createdAt"')} GROUP BY 1, 2, 3 ORDER BY "costUsd" DESC`, from, to));
  const recent = plain(await prisma.$queryRawUnsafe<Row[]>(
    `SELECT l."createdAt", l."feature", l."provider", l."model", l."kind", l."inputTokens", l."cachedTokens",
            l."outputTokens", l."reasoningTokens", l."costUsd", l."costSource", u."email"
     FROM "AiUsageLog" l LEFT JOIN "User" u ON u."id" = l."userId"
     ${where.replace(/"createdAt"/g, 'l."createdAt"')} ORDER BY l."createdAt" DESC LIMIT 100`, from, to));

  // Price currently applied to each model, so the table can show the rate.
  const models = await Promise.all(byModel.map(async (m) => {
    if (m.provider === "dataforseo") return { ...m, price: null };
    const price = await priceFor(String(m.model), String(m.provider));
    return { ...m, price };
  }));

  return { from, to, totals, byDay, byModel: models, byFeature, byUser, recent };
}

costsRouter.get("/summary", async (request: Request, response: Response) => {
  const { from, to } = range(request);
  try {
    response.json(await computeCostSummary(from, to));
  } catch (error) {
    response.status(500).json({ message: error instanceof Error ? error.message : "Could not load costs." });
  }
});

const priceSchema = z.object({
  model: z.string().min(1),
  inputPer1M: z.number().min(0),
  cachedInputPer1M: z.number().min(0).nullable().optional(),
  outputPer1M: z.number().min(0),
});

// Re-price every logged call for a model that wasn't billed with an exact
// provider-reported cost, using whatever price now applies.
async function repriceModel(model: string) {
  const providers = await prisma.$queryRawUnsafe<Array<{ provider: string }>>(
    `SELECT DISTINCT "provider" FROM "AiUsageLog" WHERE "model" = $1 AND "costSource" <> 'provider'`, model);
  for (const { provider } of providers) {
    const price = await priceFor(model, provider);
    if (!price) {
      await prisma.$executeRawUnsafe(
        `UPDATE "AiUsageLog" SET "costUsd" = 0, "costSource" = 'unpriced' WHERE "model" = $1 AND "provider" = $2 AND "costSource" <> 'provider'`,
        model, provider);
      continue;
    }
    await prisma.$executeRawUnsafe(
      `UPDATE "AiUsageLog" SET
         "costUsd" = (GREATEST("inputTokens" - "cachedTokens", 0) * $3::float8
                      + "cachedTokens" * $4::float8
                      + "outputTokens" * $5::float8) / 1000000.0,
         "costSource" = $6
       WHERE "model" = $1 AND "provider" = $2 AND "costSource" <> 'provider'`,
      model, provider, price.inputPer1M, price.cachedInputPer1M ?? price.inputPer1M, price.outputPer1M, price.source);
  }
}

costsRouter.get("/prices", async (_request: Request, response: Response) => {
  const rows = await prisma.$queryRawUnsafe<Row[]>(`SELECT * FROM "AiModelPrice" ORDER BY "model"`);
  response.json({ prices: rows });
});

costsRouter.put("/prices", async (request: Request, response: Response) => {
  try {
    const p = priceSchema.parse(request.body);
    await prisma.$executeRawUnsafe(
      `INSERT INTO "AiModelPrice" ("model","inputPer1M","cachedInputPer1M","outputPer1M","updatedAt")
       VALUES ($1,$2,$3,$4,NOW())
       ON CONFLICT ("model") DO UPDATE SET "inputPer1M" = EXCLUDED."inputPer1M",
         "cachedInputPer1M" = EXCLUDED."cachedInputPer1M", "outputPer1M" = EXCLUDED."outputPer1M", "updatedAt" = NOW()`,
      p.model, p.inputPer1M, p.cachedInputPer1M ?? null, p.outputPer1M);
    await repriceModel(p.model);
    response.json({ success: true });
  } catch (error) {
    response.status(400).json({ message: error instanceof Error ? error.message : "Could not save price." });
  }
});

// Model ids can contain "/" (OpenRouter), so the id travels as a query param.
costsRouter.delete("/prices", async (request: Request, response: Response) => {
  const model = String(request.query.model || "");
  if (!model) { response.status(400).json({ message: "model is required." }); return; }
  await prisma.$executeRawUnsafe(`DELETE FROM "AiModelPrice" WHERE "model" = $1`, model);
  await repriceModel(model);
  response.json({ success: true });
});
