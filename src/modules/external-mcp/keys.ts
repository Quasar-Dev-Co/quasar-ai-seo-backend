import { createHash, randomBytes, randomUUID } from "node:crypto";

import { prisma } from "../../lib/prisma.js";
import { toAccess, type McpAccess } from "../admin-mcp/mcp-keys.js";

// Access keys made on the External MCP page, for apps that cannot sign in.
// Kept apart from the keys of Settings → MCP access (table "McpAccessKey"):
// those are not listed on External MCP and their calls are not tracked there.
// Only a SHA-256 hash of each key is stored; the key is shown once.

const KEY_PREFIX = "qext_";

let tableReady: Promise<void> | null = null;

function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "ExternalMcpKey" (
        "id" TEXT PRIMARY KEY,
        "name" TEXT NOT NULL,
        "prefix" TEXT NOT NULL,
        "keyHash" TEXT NOT NULL UNIQUE,
        "access" TEXT NOT NULL DEFAULT 'read',
        "createdById" TEXT NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "lastUsedAt" TIMESTAMPTZ,
        "revokedAt" TIMESTAMPTZ
      )`).then(() => undefined).catch((error) => { tableReady = null; throw error; });
  }
  return tableReady;
}

const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

/** Keys that have not been revoked, newest first. */
export async function listExternalKeys() {
  await ensureTable();
  return prisma.$queryRawUnsafe<Array<{
    id: string; name: string; prefix: string; createdAt: Date; createdByEmail: string | null;
    lastUsedAt: Date | null; expiresAt: Date | null; access: McpAccess;
  }>>(
    `SELECT k."id", k."name", k."prefix", k."createdAt", u."email" AS "createdByEmail", k."lastUsedAt", NULL::timestamptz AS "expiresAt", k."access"
     FROM "ExternalMcpKey" k LEFT JOIN "User" u ON u."id" = k."createdById"
     WHERE k."revokedAt" IS NULL
     ORDER BY k."createdAt" DESC`);
}

export async function createExternalKey(input: { name: string; access: McpAccess; createdById: string }) {
  await ensureTable();
  const secret = `${KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  const id = randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "ExternalMcpKey" ("id", "name", "prefix", "keyHash", "access", "createdById") VALUES ($1, $2, $3, $4, $5, $6)`,
    id, input.name, secret.slice(0, 9), hashKey(secret), input.access, input.createdById);
  const [key] = (await listExternalKeys()).filter((k) => k.id === id);
  return { key, secret };
}

export async function revokeExternalKey(id: string): Promise<boolean> {
  await ensureTable();
  const count = await prisma.$executeRawUnsafe(
    `UPDATE "ExternalMcpKey" SET "revokedAt" = NOW() WHERE "id" = $1 AND "revokedAt" IS NULL`, id);
  return count > 0;
}

/** The admin a key acts as, or null when it is unknown, revoked, or its maker is no longer a super user. */
export async function userForExternalKey(secret: string): Promise<{ keyId: string; name: string; prefix: string; userId: string; email: string; access: McpAccess } | null> {
  if (!secret.startsWith(KEY_PREFIX)) return null;
  await ensureTable();
  const [row] = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; prefix: string; createdById: string; lastUsedAt: Date | null; role: string | null; email: string | null; access: string }>>(
    `SELECT k."id", k."name", k."prefix", k."createdById", k."lastUsedAt", u."role"::text AS "role", u."email", k."access"
     FROM "ExternalMcpKey" k LEFT JOIN "User" u ON u."id" = k."createdById"
     WHERE k."keyHash" = $1 AND k."revokedAt" IS NULL`,
    hashKey(secret));
  if (!row || row.role !== "super" || !row.email) return null;
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await prisma.$executeRawUnsafe(`UPDATE "ExternalMcpKey" SET "lastUsedAt" = NOW() WHERE "id" = $1`, row.id).catch(() => undefined);
  }
  return { keyId: row.id, name: row.name, prefix: row.prefix, userId: row.createdById, email: row.email, access: toAccess(row.access) };
}
