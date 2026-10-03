import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { prisma } from "../../lib/prisma.js";
import { GoogleServiceError } from "./google.types.js";

// Every Google login the admin has connected. GoogleConnection allows one row
// per user and the app shares the first super user's row, so it can only ever
// hold one account; this table holds any number, one row per Google email.
// Like the other newer tables it creates itself, and when it is first created
// it copies the old connection over so nobody has to reconnect.

export type GoogleAccountRow = {
  id: string;
  email: string;
  name: string | null;
  accessToken: string;
  refreshToken: string;
  tokenExpiry: Date;
  scope: string;
  isPrimary: boolean;
  lastError: string | null;
  connectedById: string | null;
  connectedAt: Date;
  updatedAt: Date;
};

/** What the frontend sees. Never includes tokens. */
export type GoogleAccountPublic = {
  id: string;
  email: string;
  name: string | null;
  services: { searchConsole: boolean; analytics: boolean; sheets: boolean };
  scopes: string[];
  connectedAt: string;
  isPrimary: boolean;
  error: string | null;
};

// ─── Tokens are encrypted at rest ───

const KEY = createHash("sha256").update(`google-tokens:${env.JWT_SECRET}`).digest();

function seal(text: string): string {
  if (!text) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", KEY, iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${data.toString("base64")}`;
}

function unseal(value: string): string {
  if (!value.startsWith("v1:")) return value;
  const [, iv, tag, data] = value.split(":");
  const decipher = createDecipheriv("aes-256-gcm", KEY, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}

// ─── Table ───

const COLUMNS = `"id", "email", "name", "accessToken", "refreshToken", "tokenExpiry", "scope", "isPrimary", "lastError", "connectedById", "connectedAt", "updatedAt"`;

let tableReady: Promise<void> | null = null;

export function ensureGoogleAccountTable(): Promise<void> {
  if (!tableReady) {
    tableReady = (async () => {
      const [{ existed }] = await prisma.$queryRawUnsafe<Array<{ existed: boolean }>>(
        `SELECT to_regclass('"GoogleAccount"') IS NOT NULL AS "existed"`);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "GoogleAccount" (
          "id" TEXT PRIMARY KEY,
          "email" TEXT NOT NULL UNIQUE,
          "name" TEXT,
          "accessToken" TEXT NOT NULL,
          "refreshToken" TEXT NOT NULL,
          "tokenExpiry" TIMESTAMPTZ NOT NULL,
          "scope" TEXT NOT NULL,
          "isPrimary" BOOLEAN NOT NULL DEFAULT FALSE,
          "lastError" TEXT,
          "connectedById" TEXT,
          "connectedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      // Copy the old single connection only when the table is new, so an
      // account disconnected later is not brought back on the next restart.
      if (!existed) await seedFromOldConnection();
    })().catch((error) => { tableReady = null; throw error; });
  }
  return tableReady;
}

async function seedFromOldConnection(): Promise<void> {
  const superUser = await prisma.user.findFirst({ where: { role: "super" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!superUser) return;
  const old = await prisma.googleConnection.findUnique({ where: { userId: superUser.id } });
  if (!old) return;
  await prisma.$executeRawUnsafe(
    `INSERT INTO "GoogleAccount" ("id", "email", "accessToken", "refreshToken", "tokenExpiry", "scope", "isPrimary", "connectedById", "connectedAt")
     VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8)
     ON CONFLICT ("email") DO NOTHING`,
    randomUUID(), old.email.toLowerCase(), seal(old.accessToken), seal(old.refreshToken), old.tokenExpiry, old.scope, superUser.id, old.connectedAt);
  logger.info({ email: old.email }, "Moved the existing Google connection into GoogleAccount");
}

// ─── Reads ───

export async function listGoogleAccounts(): Promise<GoogleAccountRow[]> {
  await ensureGoogleAccountTable();
  return prisma.$queryRawUnsafe<GoogleAccountRow[]>(
    `SELECT ${COLUMNS} FROM "GoogleAccount" ORDER BY "isPrimary" DESC, "connectedAt" ASC`);
}

/** The primary account, or the oldest one when none is marked. */
export function primaryOf(accounts: GoogleAccountRow[]): GoogleAccountRow | null {
  return accounts.find((a) => a.isPrimary) ?? accounts[0] ?? null;
}

export function scopeNames(account: Pick<GoogleAccountRow, "scope">): string[] {
  return account.scope.split(" ").filter(Boolean).map((s) => s.split("/").pop() ?? s);
}

export function servicesOf(account: Pick<GoogleAccountRow, "scope">) {
  const names = scopeNames(account);
  return {
    searchConsole: names.includes("webmasters.readonly"),
    analytics: names.includes("analytics.readonly"),
    sheets: names.includes("spreadsheets"),
  };
}

export function toPublic(account: GoogleAccountRow): GoogleAccountPublic {
  return {
    id: account.id,
    email: account.email,
    name: account.name,
    services: servicesOf(account),
    scopes: scopeNames(account),
    connectedAt: account.connectedAt.toISOString(),
    isPrimary: account.isPrimary,
    error: account.lastError,
  };
}

// ─── Writes ───

/** Adds a Google login, or refreshes its tokens when the email is already connected. */
export async function upsertGoogleAccount(data: {
  email: string;
  name: string | null;
  accessToken: string;
  refreshToken: string;
  tokenExpiry: Date;
  scope: string;
  connectedById: string;
}): Promise<GoogleAccountRow> {
  await ensureGoogleAccountTable();
  const [row] = await prisma.$queryRawUnsafe<GoogleAccountRow[]>(
    `INSERT INTO "GoogleAccount" ("id", "email", "name", "accessToken", "refreshToken", "tokenExpiry", "scope", "isPrimary", "connectedById")
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOT EXISTS (SELECT 1 FROM "GoogleAccount"), $8)
     ON CONFLICT ("email") DO UPDATE SET
       "name" = COALESCE(EXCLUDED."name", "GoogleAccount"."name"),
       "accessToken" = EXCLUDED."accessToken",
       -- Google only sends a refresh token on consent; keep the old one otherwise.
       "refreshToken" = CASE WHEN EXCLUDED."refreshToken" = '' THEN "GoogleAccount"."refreshToken" ELSE EXCLUDED."refreshToken" END,
       "tokenExpiry" = EXCLUDED."tokenExpiry",
       "scope" = EXCLUDED."scope",
       "lastError" = NULL,
       "updatedAt" = NOW()
     RETURNING ${COLUMNS}`,
    randomUUID(), data.email.toLowerCase(), data.name, seal(data.accessToken), seal(data.refreshToken),
    data.tokenExpiry, data.scope, data.connectedById);
  return row;
}

export async function setPrimaryGoogleAccount(id: string): Promise<boolean> {
  await ensureGoogleAccountTable();
  const found = await prisma.$queryRawUnsafe<Array<{ id: string }>>(`SELECT "id" FROM "GoogleAccount" WHERE "id" = $1`, id);
  if (found.length === 0) return false;
  await prisma.$executeRawUnsafe(`UPDATE "GoogleAccount" SET "isPrimary" = ("id" = $1), "updatedAt" = NOW()`, id);
  return true;
}

/** Removes one account. If it was primary, the oldest remaining account takes over. */
export async function removeGoogleAccount(id: string): Promise<GoogleAccountRow | null> {
  await ensureGoogleAccountTable();
  const [removed] = await prisma.$queryRawUnsafe<GoogleAccountRow[]>(
    `DELETE FROM "GoogleAccount" WHERE "id" = $1 RETURNING ${COLUMNS}`, id);
  if (!removed) return null;
  if (removed.isPrimary) {
    await prisma.$executeRawUnsafe(
      `UPDATE "GoogleAccount" SET "isPrimary" = TRUE
       WHERE "id" = (SELECT "id" FROM "GoogleAccount" ORDER BY "connectedAt" ASC LIMIT 1)`);
  }
  return removed;
}

export async function removeAllGoogleAccounts(): Promise<GoogleAccountRow[]> {
  await ensureGoogleAccountTable();
  const removed = await prisma.$queryRawUnsafe<GoogleAccountRow[]>(`DELETE FROM "GoogleAccount" RETURNING ${COLUMNS}`);
  // The old table must not hold a stale copy either.
  await prisma.googleConnection.deleteMany({});
  return removed;
}

/** Best effort: tell Google to drop the grant, so a removed login stops working there too. */
export async function revokeAtGoogle(account: GoogleAccountRow): Promise<void> {
  try {
    const token = unseal(account.refreshToken) || unseal(account.accessToken);
    if (!token) return;
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    logger.warn({ error, email: account.email }, "Could not revoke the Google token");
  }
}

// ─── Access tokens ───

const refreshing = new Map<string, Promise<string>>();

async function markError(id: string, message: string): Promise<void> {
  await prisma.$executeRawUnsafe(`UPDATE "GoogleAccount" SET "lastError" = $2, "updatedAt" = NOW() WHERE "id" = $1`, id, message)
    .catch(() => undefined);
}

/** A working access token for this account, refreshed when it is about to expire. */
export async function accessTokenFor(account: GoogleAccountRow): Promise<string> {
  if (account.tokenExpiry.getTime() > Date.now() + 60_000) {
    try {
      return unseal(account.accessToken);
    } catch {
      // Sealed with another JWT_SECRET; a refresh below can still fix it.
    }
  }

  const inFlight = refreshing.get(account.id);
  if (inFlight) return inFlight;

  const job = (async () => {
    let refreshToken = "";
    try {
      refreshToken = unseal(account.refreshToken);
    } catch {
      refreshToken = "";
    }
    if (!refreshToken || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      await markError(account.id, "Login expired. Reconnect this account.");
      throw new GoogleServiceError(`Google login for ${account.email} expired. Please reconnect it in Settings.`, 401);
    }

    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      logger.error({ email: account.email, error: body.error }, "Google token refresh failed");
      if (body.error === "invalid_grant") {
        await markError(account.id, "Google no longer accepts this login. Reconnect it.");
      }
      throw new GoogleServiceError(`Google login for ${account.email} expired. Please reconnect it in Settings.`, 401);
    }

    const refreshed = (await res.json()) as { access_token: string; expires_in: number };
    const expiry = new Date(Date.now() + refreshed.expires_in * 1000);
    await prisma.$executeRawUnsafe(
      `UPDATE "GoogleAccount" SET "accessToken" = $2, "tokenExpiry" = $3, "lastError" = NULL, "updatedAt" = NOW() WHERE "id" = $1`,
      account.id, seal(refreshed.access_token), expiry);
    return refreshed.access_token;
  })().finally(() => refreshing.delete(account.id));

  refreshing.set(account.id, job);
  return job;
}
