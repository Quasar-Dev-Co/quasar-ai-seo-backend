import { createHash, randomBytes, randomUUID } from "node:crypto";

import { prisma } from "../../lib/prisma.js";

// Access keys for the admin MCP server. Only a SHA-256 hash of each key is
// stored; the full key is shown to the admin once, when it is created.
// access: "read" keys only see read-only tools; "manage" keys may also change
// connected WordPress sites; "full" keys may also read and change the database,
// the file storage and run commands on the server (External MCP page). Keys made
// before access levels existed are "read".

export type McpAccess = "read" | "manage" | "full";

export function toAccess(value: unknown): McpAccess {
  return value === "full" || value === "manage" ? value : "read";
}

export type McpKeyRow = {
  id: string;
  name: string;
  prefix: string;
  keyHash: string;
  createdById: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  access: McpAccess;
};

const KEY_PREFIX = "qmcp_";

let tableReady: Promise<void> | null = null;

export function ensureMcpKeyTable(): Promise<void> {
  if (!tableReady) {
    tableReady = (async () => {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "McpAccessKey" (
          "id" TEXT PRIMARY KEY,
          "name" TEXT NOT NULL,
          "prefix" TEXT NOT NULL,
          "keyHash" TEXT NOT NULL UNIQUE,
          "createdById" TEXT NOT NULL,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "lastUsedAt" TIMESTAMPTZ,
          "expiresAt" TIMESTAMPTZ,
          "revokedAt" TIMESTAMPTZ
        )`);
      await prisma.$executeRawUnsafe(`ALTER TABLE "McpAccessKey" ADD COLUMN IF NOT EXISTS "access" TEXT NOT NULL DEFAULT 'read'`);
    })().catch((error) => { tableReady = null; throw error; });
  }
  return tableReady;
}

function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Keys that have not been revoked, newest first, with who made them. */
export async function listMcpKeys() {
  await ensureMcpKeyTable();
  return prisma.$queryRawUnsafe<Array<{
    id: string; name: string; prefix: string; createdAt: Date; createdByEmail: string | null;
    lastUsedAt: Date | null; expiresAt: Date | null; access: McpAccess;
  }>>(
    `SELECT k."id", k."name", k."prefix", k."createdAt", u."email" AS "createdByEmail", k."lastUsedAt", k."expiresAt", k."access"
     FROM "McpAccessKey" k LEFT JOIN "User" u ON u."id" = k."createdById"
     WHERE k."revokedAt" IS NULL
     ORDER BY k."createdAt" DESC`);
}

export async function createMcpKey(input: { name: string; expiresInDays: number | null; createdById: string; access: McpAccess }) {
  await ensureMcpKeyTable();
  const secret = `${KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  const id = randomUUID();
  const prefix = secret.slice(0, 9);
  const expiresAt = input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null;
  await prisma.$executeRawUnsafe(
    `INSERT INTO "McpAccessKey" ("id", "name", "prefix", "keyHash", "createdById", "expiresAt", "access") VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    id, input.name, prefix, hashKey(secret), input.createdById, expiresAt, input.access);
  const [key] = (await listMcpKeys()).filter((k) => k.id === id);
  return { key, secret };
}

export async function revokeMcpKey(id: string): Promise<boolean> {
  await ensureMcpKeyTable();
  const count = await prisma.$executeRawUnsafe(
    `UPDATE "McpAccessKey" SET "revokedAt" = NOW() WHERE "id" = $1 AND "revokedAt" IS NULL`, id);
  return count > 0;
}

/**
 * The admin a key acts as, or null when the key is unknown, revoked or
 * expired, or its maker is no longer a super user.
 */
export async function userForMcpKey(secret: string): Promise<{ keyId: string; name: string; prefix: string; userId: string; email: string; access: McpAccess } | null> {
  if (!secret.startsWith(KEY_PREFIX)) return null;
  await ensureMcpKeyTable();
  const [row] = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; prefix: string; createdById: string; lastUsedAt: Date | null; role: string | null; email: string | null; access: string }>>(
    `SELECT k."id", k."name", k."prefix", k."createdById", k."lastUsedAt", u."role"::text AS "role", u."email", k."access"
     FROM "McpAccessKey" k LEFT JOIN "User" u ON u."id" = k."createdById"
     WHERE k."keyHash" = $1 AND k."revokedAt" IS NULL AND (k."expiresAt" IS NULL OR k."expiresAt" > NOW())`,
    hashKey(secret));
  if (!row || row.role !== "super" || !row.email) return null;

  // Record use at most once a minute.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await prisma.$executeRawUnsafe(`UPDATE "McpAccessKey" SET "lastUsedAt" = NOW() WHERE "id" = $1`, row.id).catch(() => undefined);
  }
  return { keyId: row.id, name: row.name, prefix: row.prefix, userId: row.createdById, email: row.email, access: toAccess(row.access) };
}
