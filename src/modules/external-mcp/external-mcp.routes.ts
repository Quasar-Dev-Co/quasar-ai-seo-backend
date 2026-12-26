import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { requireAuth, requireSuperUser } from "../auth/auth.middleware.js";
import { activityTotals, getActivity, listActivity, markUndone, recordActivity, type ActivityRow } from "./activity.js";
import { createExternalKey, listExternalKeys, revokeExternalKey } from "./keys.js";
import { approveRequest, changeConnectionAccess, denyRequest, disconnect, getPendingRequest, listOAuthConnections, mcpResourceUrl } from "./oauth.js";
import { runUndo, UndoConflict } from "./system-tools.js";

// The admin's External MCP page (super user only): which outside AI apps are
// connected, the Allow screen for a new app, and the tracker of everything the
// apps did, with Undo.

export const externalMcpRouter = Router();
externalMcpRouter.use(requireAuth, requireSuperUser);

const accessInput = z.enum(["read", "manage", "full"]);
const fail = (response: Response, error: unknown, fallback: string, status = 500) =>
  response.status(status).json({ message: error instanceof Error ? error.message : fallback });

// Secrets never leave the server, even to the admin's own screen.
const SECRET = /(password|secret|token|hash|apikey|api_key|privatekey|private_key|credential|refresh|session)/i;
function masked(value: unknown, depth = 0): unknown {
  if (depth > 8) return value;
  if (Array.isArray(value)) return value.map((v) => masked(v, depth + 1));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET.test(k) && v !== null && v !== "" ? "•••• (hidden)" : masked(v, depth + 1)]));
  }
  return value;
}

function publicRow(row: ActivityRow) {
  const { undo, ...rest } = row;
  return {
    ...rest,
    args: masked(row.args),
    before: masked(row.before),
    after: masked(row.after),
    canUndo: Boolean(undo) && !row.undoneAt && row.status === "ok",
  };
}

externalMcpRouter.get("/", async (_request: Request, response: Response) => {
  try {
    const [connections, keys, totals] = await Promise.all([listOAuthConnections(), listExternalKeys(), activityTotals()]);
    response.json({ serverUrl: mcpResourceUrl(), connections, keys, totals });
  } catch (error) {
    fail(response, error, "Could not load MCP for Clients Portal.");
  }
});

externalMcpRouter.get("/activity", async (request: Request, response: Response) => {
  const q = request.query as Record<string, string | undefined>;
  try {
    const rows = await listActivity({
      changedOnly: q.changed === "1",
      connectionId: q.connection || undefined,
      search: q.q?.trim() || undefined,
      before: q.before || undefined,
      limit: Math.min(Math.max(Number(q.limit) || 50, 1), 200),
    });
    response.json({ items: rows.map(publicRow) });
  } catch (error) {
    fail(response, error, "Could not load the tracker.");
  }
});

externalMcpRouter.post("/activity/:id/undo", async (request: Request, response: Response) => {
  const id = String(request.params.id);
  const force = (request.body as { force?: unknown } | undefined)?.force === true;
  const row = await getActivity(id).catch(() => null);
  if (!row) return void response.status(404).json({ message: "This change was not found." });
  if (row.undoneAt) return void response.status(409).json({ message: "This change was already undone." });
  if (!row.undo) return void response.status(400).json({ message: "This change cannot be undone from here." });
  const started = Date.now();
  try {
    const result = await runUndo(row.undo, force);
    const undoId = await recordActivity({
      connectionId: "admin", connectionKind: "admin", connectionName: "Undo in MCP for Clients Portal", userEmail: request.user!.email,
      tool: "undo", access: "full", args: { of: row.id, tool: row.tool, force },
      changes: [{ target: row.target ?? "", summary: `Undo: ${result.summary}`, before: result.before, after: result.after }],
      changesSomething: true, status: "ok", ms: Date.now() - started, undoOfId: row.id,
    });
    await markUndone(row.id, request.user!.email);
    logger.info({ activity: row.id, by: request.user!.email }, "External MCP change undone");
    response.json({ ok: true, summary: result.summary, undoId });
  } catch (error) {
    if (error instanceof UndoConflict) return void response.status(409).json({ message: error.message, conflict: true });
    fail(response, error, "Could not undo this change.");
  }
});

// ─── Connections ───

externalMcpRouter.delete("/connections/:id", async (request: Request, response: Response) => {
  try {
    if (!(await disconnect(String(request.params.id)))) return void response.status(404).json({ message: "This connection was not found." });
    logger.info({ connection: request.params.id, by: request.user!.email }, "MCP app disconnected");
    response.json({ ok: true });
  } catch (error) {
    fail(response, error, "Could not disconnect.");
  }
});

externalMcpRouter.patch("/connections/:id", async (request: Request, response: Response) => {
  const parsed = z.object({ access: accessInput }).safeParse(request.body);
  if (!parsed.success) return void response.status(400).json({ message: "Choose read, manage or full." });
  try {
    if (!(await changeConnectionAccess(String(request.params.id), parsed.data.access))) return void response.status(404).json({ message: "This connection was not found." });
    response.json({ ok: true });
  } catch (error) {
    fail(response, error, "Could not change the access.");
  }
});

externalMcpRouter.post("/keys", async (request: Request, response: Response) => {
  const parsed = z.object({ name: z.string().trim().min(1, "Give the key a name.").max(80), access: accessInput.default("full") }).safeParse(request.body);
  if (!parsed.success) return void response.status(400).json({ message: parsed.error.issues[0]?.message ?? "Check the name." });
  try {
    const created = await createExternalKey({ name: parsed.data.name, access: parsed.data.access, createdById: request.user!.sub });
    logger.info({ keyId: created.key?.id, access: parsed.data.access, by: request.user!.email }, "MCP access key created (External MCP)");
    response.status(201).json(created);
  } catch (error) {
    fail(response, error, "Could not create the key.");
  }
});

externalMcpRouter.delete("/keys/:id", async (request: Request, response: Response) => {
  try {
    if (!(await revokeExternalKey(String(request.params.id)))) return void response.status(404).json({ message: "This key was not found." });
    response.json({ ok: true });
  } catch (error) {
    fail(response, error, "Could not revoke the key.");
  }
});

// ─── The Allow screen ───

externalMcpRouter.get("/oauth/requests/:id", async (request: Request, response: Response) => {
  const req = await getPendingRequest(String(request.params.id)).catch(() => null);
  if (!req) return void response.status(404).json({ message: "This sign-in request was not found. Start connecting again in the app." });
  let returnsTo = req.redirectUri;
  try { const u = new URL(req.redirectUri); returnsTo = u.protocol.startsWith("http") ? u.host : `${u.protocol}//${u.host}`; } catch { /* keep as is */ }
  response.json({ id: req.id, appName: req.appName, returnsTo, status: req.status, expired: req.expired, serverUrl: mcpResourceUrl(), frontend: env.FRONTEND_URL });
});

externalMcpRouter.post("/oauth/requests/:id/approve", async (request: Request, response: Response) => {
  const parsed = z.object({ access: accessInput }).safeParse(request.body);
  if (!parsed.success) return void response.status(400).json({ message: "Choose the access level." });
  try {
    const redirect = await approveRequest(String(request.params.id), request.user!.sub, parsed.data.access);
    logger.info({ request: request.params.id, access: parsed.data.access, by: request.user!.email }, "MCP app allowed");
    response.json({ redirect });
  } catch (error) {
    fail(response, error, "Could not allow the app.", 400);
  }
});

externalMcpRouter.post("/oauth/requests/:id/deny", async (request: Request, response: Response) => {
  try {
    response.json({ redirect: await denyRequest(String(request.params.id)) });
  } catch (error) {
    fail(response, error, "Could not answer the request.", 400);
  }
});
