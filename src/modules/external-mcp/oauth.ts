import { createHash, randomBytes, randomUUID } from "node:crypto";

import express, { Router, type Request, type Response } from "express";
import cors from "cors";
import { z } from "zod";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { prisma } from "../../lib/prisma.js";
import { toAccess, type McpAccess } from "../admin-mcp/mcp-keys.js";

// Sign-in for outside AI apps (OAuth 2.1 with PKCE, as the MCP spec asks), so
// Claude, ChatGPT, Meta Muse, Antigravity, Cursor, VS Code and others connect with
// just the server address: the app opens Quasar, the admin chooses the access and
// clicks Allow, and the app gets its own token. Apps register themselves
// (dynamic client registration) or send a client metadata URL (CIMD).
//
// Endpoints (public, before the site's CORS rule):
//   /.well-known/oauth-protected-resource[/mcp]   which server signs in for /mcp
//   /.well-known/oauth-authorization-server       where to register, sign in and get tokens
//   /oauth/register, /oauth/authorize, /oauth/token, /oauth/revoke
// The admin's Allow screen is the dashboard page /external-mcp/authorize, which
// calls /api/external-mcp/oauth/requests/… (see external-mcp.routes.ts).

const ACCESS_TOKEN_SECONDS = 24 * 3600;
const REFRESH_TOKEN_DAYS = 180;
const REQUEST_MINUTES = 15;
const CODE_SECONDS = 120;

const base = () => env.APP_URL.replace(/\/+$/, "");
export const mcpResourceUrl = () => `${base()}/mcp`;
export const protectedResourceMetadataUrl = () => `${base()}/.well-known/oauth-protected-resource/mcp`;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const token = (prefix: string) => `${prefix}${randomBytes(32).toString("base64url")}`;

let ready: Promise<void> | null = null;

export function ensureOAuthTables(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "McpOAuthClient" (
          "id" TEXT PRIMARY KEY,
          "name" TEXT NOT NULL,
          "redirectUris" JSONB NOT NULL,
          "kind" TEXT NOT NULL DEFAULT 'registered',
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "McpOAuthRequest" (
          "id" TEXT PRIMARY KEY,
          "clientId" TEXT NOT NULL,
          "appName" TEXT NOT NULL,
          "redirectUri" TEXT NOT NULL,
          "state" TEXT,
          "codeChallenge" TEXT NOT NULL,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "expiresAt" TIMESTAMPTZ NOT NULL,
          "status" TEXT NOT NULL DEFAULT 'pending',
          "userId" TEXT,
          "access" TEXT,
          "codeHash" TEXT UNIQUE,
          "codeExpiresAt" TIMESTAMPTZ
        )`);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "McpOAuthConnection" (
          "id" TEXT PRIMARY KEY,
          "clientId" TEXT NOT NULL,
          "appName" TEXT NOT NULL,
          "userId" TEXT NOT NULL,
          "access" TEXT NOT NULL,
          "accessHash" TEXT UNIQUE,
          "accessExpiresAt" TIMESTAMPTZ,
          "refreshHash" TEXT UNIQUE,
          "refreshExpiresAt" TIMESTAMPTZ,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "lastUsedAt" TIMESTAMPTZ,
          "revokedAt" TIMESTAMPTZ
        )`);
    })().catch((error) => { ready = null; throw error; });
  }
  return ready;
}

// ─── Clients ───

type Client = { id: string; name: string; redirectUris: string[] };

const isLoopback = (u: URL) => u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);

function redirectAllowed(registered: string[], given: string): boolean {
  if (registered.includes(given)) return true;
  // Native apps listen on a loopback port chosen at run time (RFC 8252): the port may differ.
  try {
    const g = new URL(given);
    if (!isLoopback(g)) return false;
    return registered.some((r) => { const u = new URL(r); return isLoopback(u) && u.hostname === g.hostname && u.pathname === g.pathname; });
  } catch { return false; }
}

function safeRedirect(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (["javascript:", "data:", "file:", "vbscript:"].includes(u.protocol)) return false;
    return u.protocol !== "http:" || isLoopback(u) || env.NODE_ENV !== "production";
  } catch { return false; }
}

/** A client metadata document (CIMD): the client_id is an https address that describes the app. */
async function fetchClientMetadata(clientId: string): Promise<Client | null> {
  let url: URL;
  try { url = new URL(clientId); } catch { return null; }
  if (url.protocol !== "https:" || /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)/.test(url.hostname)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error", headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const text = await res.text();
    if (text.length > 64_000) return null;
    const doc = JSON.parse(text) as { client_id?: string; client_name?: string; redirect_uris?: unknown };
    if (doc.client_id !== clientId || !Array.isArray(doc.redirect_uris)) return null;
    const uris = doc.redirect_uris.filter((u): u is string => typeof u === "string" && safeRedirect(u));
    return uris.length ? { id: clientId, name: String(doc.client_name || url.hostname).slice(0, 120), redirectUris: uris } : null;
  } catch { return null; }
}

async function findClient(clientId: string): Promise<Client | null> {
  await ensureOAuthTables();
  const [row] = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; redirectUris: string[] }>>(
    `SELECT "id", "name", "redirectUris" FROM "McpOAuthClient" WHERE "id" = $1`, clientId);
  if (row) return row;
  const meta = await fetchClientMetadata(clientId);
  if (meta) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO "McpOAuthClient" ("id", "name", "redirectUris", "kind") VALUES ($1, $2, $3::jsonb, 'metadata')
       ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name", "redirectUris" = EXCLUDED."redirectUris"`,
      meta.id, meta.name, JSON.stringify(meta.redirectUris));
  }
  return meta;
}

// ─── Public endpoints ───

export const oauthPublicRouter = Router();
oauthPublicRouter.use(["/.well-known", "/oauth"], cors());

function resourceMetadata(_request: Request, response: Response) {
  response.json({
    resource: mcpResourceUrl(),
    resource_name: "Quasar AI SEO",
    authorization_servers: [base()],
    bearer_methods_supported: ["header"],
    scopes_supported: ["mcp"],
  });
}
oauthPublicRouter.get("/.well-known/oauth-protected-resource", resourceMetadata);
oauthPublicRouter.get("/.well-known/oauth-protected-resource/mcp", resourceMetadata);

function serverMetadata(_request: Request, response: Response) {
  response.json({
    issuer: base(),
    authorization_endpoint: `${base()}/oauth/authorize`,
    token_endpoint: `${base()}/oauth/token`,
    registration_endpoint: `${base()}/oauth/register`,
    revocation_endpoint: `${base()}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["mcp"],
    client_id_metadata_document_supported: true,
    service_documentation: `${env.FRONTEND_URL.replace(/\/+$/, "")}/external-mcp`,
  });
}
oauthPublicRouter.get("/.well-known/oauth-authorization-server", serverMetadata);
oauthPublicRouter.get("/.well-known/oauth-authorization-server/mcp", serverMetadata);
oauthPublicRouter.get("/.well-known/openid-configuration", serverMetadata);

const registerInput = z.object({
  client_name: z.string().trim().max(120).optional(),
  redirect_uris: z.array(z.string().max(2000)).min(1).max(20),
}).passthrough();

oauthPublicRouter.post("/oauth/register", express.json({ limit: "64kb" }), async (request: Request, response: Response) => {
  const parsed = registerInput.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "invalid_client_metadata", error_description: "Send redirect_uris (a list of addresses)." });
    return;
  }
  const bad = parsed.data.redirect_uris.find((u) => !safeRedirect(u));
  if (bad) {
    response.status(400).json({ error: "invalid_redirect_uri", error_description: `Not an allowed redirect address: ${bad}` });
    return;
  }
  await ensureOAuthTables();
  const id = `qc_${randomUUID()}`;
  const name = parsed.data.client_name || "AI app";
  await prisma.$executeRawUnsafe(
    `INSERT INTO "McpOAuthClient" ("id", "name", "redirectUris") VALUES ($1, $2, $3::jsonb)`, id, name, JSON.stringify(parsed.data.redirect_uris));
  logger.info({ clientId: id, name }, "MCP app registered for sign-in");
  response.status(201).json({
    client_id: id,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name,
    redirect_uris: parsed.data.redirect_uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: "mcp",
  });
});

function errorPage(response: Response, message: string) {
  response.status(400).type("html").send(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Quasar AI SEO</title>` +
    `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:80px auto;padding:0 20px;color:#0f172a"><h1 style="font-size:20px">This app could not connect</h1>` +
    `<p style="color:#475569;line-height:1.5">${message.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`)}</p></div>`);
}

oauthPublicRouter.get("/oauth/authorize", async (request: Request, response: Response) => {
  const q = request.query as Record<string, string | undefined>;
  const client = q.client_id ? await findClient(q.client_id) : null;
  if (!client) return errorPage(response, "The app is not known to Quasar. Remove the connector in the app and add it again.");
  if (!q.redirect_uri || !redirectAllowed(client.redirectUris, q.redirect_uri)) {
    return errorPage(response, "The app sent a return address it did not register. Remove the connector in the app and add it again.");
  }
  const back = (params: Record<string, string>) => {
    const u = new URL(q.redirect_uri!);
    for (const [k, v] of Object.entries({ ...params, ...(q.state ? { state: q.state } : {}), iss: base() })) u.searchParams.set(k, v);
    response.redirect(302, u.toString());
  };
  if (q.response_type !== "code") return back({ error: "unsupported_response_type" });
  if (!q.code_challenge || q.code_challenge_method !== "S256") return back({ error: "invalid_request", error_description: "PKCE with S256 is required." });
  if (q.resource && q.resource.replace(/\/+$/, "") !== mcpResourceUrl() && q.resource.replace(/\/+$/, "") !== base()) {
    return back({ error: "invalid_target", error_description: `This server only signs in for ${mcpResourceUrl()}.` });
  }
  const id = randomBytes(24).toString("base64url");
  await prisma.$executeRawUnsafe(
    `INSERT INTO "McpOAuthRequest" ("id", "clientId", "appName", "redirectUri", "state", "codeChallenge", "expiresAt")
     VALUES ($1, $2, $3, $4, $5, $6, NOW() + $7::int * INTERVAL '1 minute')`,
    id, client.id, client.name, q.redirect_uri, q.state ?? null, q.code_challenge, REQUEST_MINUTES);
  response.redirect(302, `${env.FRONTEND_URL.replace(/\/+$/, "")}/external-mcp/authorize?request=${encodeURIComponent(id)}`);
});

// ─── Allow screen (called by the dashboard for the signed-in admin) ───

type PendingRequest = { id: string; clientId: string; appName: string; redirectUri: string; state: string | null; status: string; expired: boolean };

export async function getPendingRequest(id: string): Promise<PendingRequest | null> {
  await ensureOAuthTables();
  const [row] = await prisma.$queryRawUnsafe<PendingRequest[]>(
    `SELECT "id", "clientId", "appName", "redirectUri", "state", "status", "expiresAt" < NOW() AS "expired" FROM "McpOAuthRequest" WHERE "id" = $1`, id);
  return row ?? null;
}

function withParams(redirectUri: string, params: Record<string, string>, state: string | null): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries({ ...params, ...(state ? { state } : {}), iss: base() })) u.searchParams.set(k, v);
  return u.toString();
}

/** The admin allowed the app: returns where to send the browser (the app's address with a one-time code). */
export async function approveRequest(id: string, userId: string, access: McpAccess): Promise<string> {
  const req = await getPendingRequest(id);
  if (!req || req.status !== "pending" || req.expired) throw new Error("This sign-in request has ended. Start connecting again in the app.");
  const code = token("qcode_");
  const n = await prisma.$executeRawUnsafe(
    `UPDATE "McpOAuthRequest" SET "status" = 'approved', "userId" = $2, "access" = $3, "codeHash" = $4, "codeExpiresAt" = NOW() + $5::int * INTERVAL '1 second'
     WHERE "id" = $1 AND "status" = 'pending'`, id, userId, access, hash(code), CODE_SECONDS);
  if (n !== 1) throw new Error("This sign-in request was already answered.");
  return withParams(req.redirectUri, { code }, req.state);
}

export async function denyRequest(id: string): Promise<string> {
  const req = await getPendingRequest(id);
  if (!req || req.status !== "pending") throw new Error("This sign-in request was already answered.");
  await prisma.$executeRawUnsafe(`UPDATE "McpOAuthRequest" SET "status" = 'denied' WHERE "id" = $1`, id);
  return withParams(req.redirectUri, { error: "access_denied", error_description: "The admin did not allow this app." }, req.state);
}

// ─── Tokens ───

function tokenError(response: Response, status: number, error: string, description: string) {
  response.status(status).set("Cache-Control", "no-store").json({ error, error_description: description });
}

async function issueTokens(connectionId: string): Promise<object> {
  const access = token("qmcpo_");
  const refresh = token("qmcpr_");
  await prisma.$executeRawUnsafe(
    `UPDATE "McpOAuthConnection" SET "accessHash" = $2, "accessExpiresAt" = NOW() + $3::int * INTERVAL '1 second',
       "refreshHash" = $4, "refreshExpiresAt" = NOW() + $5::int * INTERVAL '1 day' WHERE "id" = $1`,
    connectionId, hash(access), ACCESS_TOKEN_SECONDS, hash(refresh), REFRESH_TOKEN_DAYS);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TOKEN_SECONDS, refresh_token: refresh, scope: "mcp" };
}

oauthPublicRouter.post("/oauth/token", express.urlencoded({ extended: false, limit: "16kb" }), express.json({ limit: "16kb" }), async (request: Request, response: Response) => {
  await ensureOAuthTables();
  const b = (request.body ?? {}) as Record<string, string | undefined>;
  // Some apps send client_id in Basic auth even as public clients.
  let clientId = b.client_id;
  const basic = /^Basic (.+)$/.exec(request.headers.authorization ?? "")?.[1];
  if (!clientId && basic) clientId = decodeURIComponent(Buffer.from(basic, "base64").toString("utf8").split(":")[0] ?? "");

  if (b.grant_type === "authorization_code") {
    if (!b.code || !b.code_verifier) return tokenError(response, 400, "invalid_request", "code and code_verifier are required.");
    const [req] = await prisma.$queryRawUnsafe<Array<{ id: string; clientId: string; appName: string; redirectUri: string; codeChallenge: string; userId: string; access: string; live: boolean }>>(
      `UPDATE "McpOAuthRequest" SET "status" = 'used' WHERE "codeHash" = $1 AND "status" = 'approved'
       RETURNING "id", "clientId", "appName", "redirectUri", "codeChallenge", "userId", "access", "codeExpiresAt" > NOW() AS "live"`, hash(b.code));
    if (!req || !req.live) return tokenError(response, 400, "invalid_grant", "The code is unknown, used or expired. Connect again.");
    if (clientId && clientId !== req.clientId) return tokenError(response, 400, "invalid_grant", "The code was issued to another app.");
    if (b.redirect_uri && b.redirect_uri !== req.redirectUri) return tokenError(response, 400, "invalid_grant", "redirect_uri does not match.");
    if (createHash("sha256").update(b.code_verifier).digest("base64url") !== req.codeChallenge) return tokenError(response, 400, "invalid_grant", "code_verifier does not match.");
    const id = randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "McpOAuthConnection" ("id", "clientId", "appName", "userId", "access") VALUES ($1, $2, $3, $4, $5)`,
      id, req.clientId, req.appName, req.userId, toAccess(req.access));
    logger.info({ connectionId: id, app: req.appName, access: req.access }, "MCP app connected");
    response.set("Cache-Control", "no-store").json(await issueTokens(id));
    return;
  }

  if (b.grant_type === "refresh_token") {
    if (!b.refresh_token) return tokenError(response, 400, "invalid_request", "refresh_token is required.");
    const [row] = await prisma.$queryRawUnsafe<Array<{ id: string; clientId: string }>>(
      `SELECT "id", "clientId" FROM "McpOAuthConnection" WHERE "refreshHash" = $1 AND "revokedAt" IS NULL AND "refreshExpiresAt" > NOW()`, hash(b.refresh_token));
    if (!row || (clientId && clientId !== row.clientId)) return tokenError(response, 400, "invalid_grant", "The refresh token is unknown, expired or disconnected. Connect again.");
    response.set("Cache-Control", "no-store").json(await issueTokens(row.id));
    return;
  }

  tokenError(response, 400, "unsupported_grant_type", "Use authorization_code or refresh_token.");
});

oauthPublicRouter.post("/oauth/revoke", express.urlencoded({ extended: false, limit: "16kb" }), express.json({ limit: "16kb" }), async (request: Request, response: Response) => {
  await ensureOAuthTables();
  const value = String((request.body as { token?: string } | undefined)?.token ?? "");
  if (value) {
    await prisma.$executeRawUnsafe(
      `UPDATE "McpOAuthConnection" SET "revokedAt" = NOW() WHERE ("accessHash" = $1 OR "refreshHash" = $1) AND "revokedAt" IS NULL`, hash(value));
  }
  response.status(200).end();
});

// ─── Used by the MCP endpoint and the admin page ───

/** Who a sign-in token acts for, or null when it is unknown, expired or disconnected, or its admin is no longer super. */
export async function userForOAuthToken(secret: string): Promise<{ connectionId: string; appName: string; userId: string; email: string; access: McpAccess } | null> {
  if (!secret.startsWith("qmcpo_")) return null;
  await ensureOAuthTables();
  const [row] = await prisma.$queryRawUnsafe<Array<{ id: string; appName: string; userId: string; access: string; lastUsedAt: Date | null; role: string | null; email: string | null }>>(
    `SELECT c."id", c."appName", c."userId", c."access", c."lastUsedAt", u."role"::text AS "role", u."email"
     FROM "McpOAuthConnection" c LEFT JOIN "User" u ON u."id" = c."userId"
     WHERE c."accessHash" = $1 AND c."revokedAt" IS NULL AND c."accessExpiresAt" > NOW()`, hash(secret));
  if (!row || row.role !== "super" || !row.email) return null;
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await prisma.$executeRawUnsafe(`UPDATE "McpOAuthConnection" SET "lastUsedAt" = NOW() WHERE "id" = $1`, row.id).catch(() => undefined);
  }
  return { connectionId: row.id, appName: row.appName, userId: row.userId, email: row.email, access: toAccess(row.access) };
}

export async function listOAuthConnections() {
  await ensureOAuthTables();
  return prisma.$queryRawUnsafe<Array<{ id: string; appName: string; access: McpAccess; createdAt: Date; lastUsedAt: Date | null; userEmail: string | null }>>(
    `SELECT c."id", c."appName", c."access", c."createdAt", c."lastUsedAt", u."email" AS "userEmail"
     FROM "McpOAuthConnection" c LEFT JOIN "User" u ON u."id" = c."userId"
     WHERE c."revokedAt" IS NULL AND c."refreshExpiresAt" > NOW() ORDER BY c."createdAt" DESC`);
}

export async function disconnect(id: string): Promise<boolean> {
  await ensureOAuthTables();
  return (await prisma.$executeRawUnsafe(`UPDATE "McpOAuthConnection" SET "revokedAt" = NOW() WHERE "id" = $1 AND "revokedAt" IS NULL`, id)) > 0;
}

export async function changeConnectionAccess(id: string, access: McpAccess): Promise<boolean> {
  await ensureOAuthTables();
  return (await prisma.$executeRawUnsafe(`UPDATE "McpOAuthConnection" SET "access" = $2 WHERE "id" = $1 AND "revokedAt" IS NULL`, id, access)) > 0;
}
