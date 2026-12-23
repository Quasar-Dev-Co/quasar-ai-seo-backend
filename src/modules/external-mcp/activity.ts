import { randomUUID } from "node:crypto";

import { prisma } from "../../lib/prisma.js";
import type { TrackedChange } from "../admin-mcp/mcp-tools.js";

// The External MCP tracker: every tool call an outside AI app makes through the
// MCP server, with what it changed (before and after) and, where possible, a way
// to take it back. Shown to the admin under External MCP → Tracker.

export type ActivityRow = {
  id: string;
  createdAt: Date;
  connectionId: string;
  connectionKind: "key" | "oauth" | "admin";
  connectionName: string;
  userEmail: string;
  tool: string;
  access: string;
  changed: boolean;
  target: string | null;
  summary: string | null;
  args: unknown;
  before: unknown;
  after: unknown;
  undo: Record<string, unknown> | null;
  status: "ok" | "error";
  error: string | null;
  ms: number;
  undoneAt: Date | null;
  undoneBy: string | null;
  undoOfId: string | null;
};

let ready: Promise<void> | null = null;

export function ensureActivityTable(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "McpActivity" (
          "id" TEXT PRIMARY KEY,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "connectionId" TEXT NOT NULL,
          "connectionKind" TEXT NOT NULL,
          "connectionName" TEXT NOT NULL,
          "userEmail" TEXT NOT NULL,
          "tool" TEXT NOT NULL,
          "access" TEXT NOT NULL,
          "changed" BOOLEAN NOT NULL DEFAULT FALSE,
          "target" TEXT,
          "summary" TEXT,
          "args" JSONB,
          "before" JSONB,
          "after" JSONB,
          "undo" JSONB,
          "status" TEXT NOT NULL,
          "error" TEXT,
          "ms" INTEGER NOT NULL DEFAULT 0,
          "undoneAt" TIMESTAMPTZ,
          "undoneBy" TEXT,
          "undoOfId" TEXT
        )`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "McpActivity_created_idx" ON "McpActivity" ("createdAt" DESC)`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "McpActivity_changed_idx" ON "McpActivity" ("changed", "createdAt" DESC)`);
    })().catch((error) => { ready = null; throw error; });
  }
  return ready;
}

const MAX_TEXT = 4000;

/** Arguments as they are kept in the tracker: long text cut, file contents replaced by their size. */
export function keptArgs(tool: string, args: unknown): unknown {
  const walk = (value: unknown, key = ""): unknown => {
    if (typeof value === "string") {
      if ((tool === "storage_write" && (key === "text" || key === "base64")) || value.length > MAX_TEXT) {
        return `[${value.length.toLocaleString("en")} characters]`;
      }
      return value;
    }
    if (Array.isArray(value)) return value.length > 200 ? [...value.slice(0, 200).map((v) => walk(v)), `[${value.length - 200} more]`] : value.map((v) => walk(v));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k)]));
    return value;
  };
  return walk(args ?? {});
}

const toJson = (value: unknown): string | null =>
  value === undefined ? null : JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? Number(v) : v));

export async function recordActivity(entry: {
  connectionId: string;
  connectionKind: ActivityRow["connectionKind"];
  connectionName: string;
  userEmail: string;
  tool: string;
  access: string;
  args: unknown;
  changes: TrackedChange[];
  /** Tools that change things but report no details (WordPress tools). */
  changesSomething: boolean;
  status: "ok" | "error";
  error?: string;
  ms: number;
  undoOfId?: string;
}): Promise<string> {
  await ensureActivityTable();
  const id = randomUUID();
  const one = entry.changes.length === 1 ? entry.changes[0] : null;
  const many = entry.changes.length > 1;
  await prisma.$executeRawUnsafe(
    `INSERT INTO "McpActivity" ("id", "connectionId", "connectionKind", "connectionName", "userEmail", "tool", "access", "changed",
       "target", "summary", "args", "before", "after", "undo", "status", "error", "ms", "undoOfId")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb, $14::jsonb, $15, $16, $17, $18)`,
    id, entry.connectionId, entry.connectionKind, entry.connectionName, entry.userEmail, entry.tool, entry.access,
    entry.status === "ok" && (entry.changes.length > 0 || entry.changesSomething),
    one?.target ?? (many ? entry.changes.map((c) => c.target).join(", ") : null),
    one?.summary ?? (many ? entry.changes.map((c) => c.summary).join("; ") : null),
    toJson(keptArgs(entry.tool, entry.args)),
    toJson(one ? one.before : many ? entry.changes.map((c) => c.before ?? null) : undefined),
    toJson(one ? one.after : many ? entry.changes.map((c) => c.after ?? null) : undefined),
    toJson(one?.undo),
    entry.status, entry.error ?? null, Math.round(entry.ms), entry.undoOfId ?? null,
  );
  return id;
}

export async function getActivity(id: string): Promise<ActivityRow | null> {
  await ensureActivityTable();
  const [row] = await prisma.$queryRawUnsafe<ActivityRow[]>(`SELECT * FROM "McpActivity" WHERE "id" = $1`, id);
  return row ?? null;
}

export async function markUndone(id: string, by: string): Promise<void> {
  await prisma.$executeRawUnsafe(`UPDATE "McpActivity" SET "undoneAt" = NOW(), "undoneBy" = $2 WHERE "id" = $1`, id, by);
}

export async function listActivity(filter: {
  changedOnly: boolean;
  connectionId?: string;
  search?: string;
  before?: string;
  limit: number;
}): Promise<ActivityRow[]> {
  await ensureActivityTable();
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown) => { params.push(value); where.push(sql.replace("?", `$${params.length}`)); };
  if (filter.changedOnly) where.push(`"changed"`);
  if (filter.connectionId) add(`"connectionId" = ?`, filter.connectionId);
  if (filter.before) add(`"createdAt" < ?::timestamptz`, filter.before);
  if (filter.search) {
    add(`("tool" ILIKE ? OR "target" ILIKE $${params.length} OR "summary" ILIKE $${params.length} OR "connectionName" ILIKE $${params.length} OR "args"::text ILIKE $${params.length})`, `%${filter.search}%`);
  }
  params.push(filter.limit);
  return prisma.$queryRawUnsafe<ActivityRow[]>(
    `SELECT * FROM "McpActivity" ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY "createdAt" DESC LIMIT $${params.length}`,
    ...params,
  );
}

export async function activityTotals(): Promise<{ calls: number; changes: number; today: number; errors: number }> {
  await ensureActivityTable();
  const [row] = await prisma.$queryRawUnsafe<Array<{ calls: bigint; changes: bigint; today: bigint; errors: bigint }>>(
    `SELECT COUNT(*) AS calls, COUNT(*) FILTER (WHERE "changed") AS changes,
            COUNT(*) FILTER (WHERE "createdAt" > NOW() - INTERVAL '24 hours') AS today,
            COUNT(*) FILTER (WHERE "status" = 'error') AS errors
     FROM "McpActivity"`);
  return { calls: Number(row?.calls ?? 0), changes: Number(row?.changes ?? 0), today: Number(row?.today ?? 0), errors: Number(row?.errors ?? 0) };
}
