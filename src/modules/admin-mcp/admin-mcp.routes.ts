import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { requireAuth, requireSuperUser } from "../auth/auth.middleware.js";
import { createMcpKey, listMcpKeys, revokeMcpKey, userForMcpKey } from "./mcp-keys.js";
import { MCP_TOOLS, type McpToolContext } from "./mcp-tools.js";

// The admin MCP server: Claude, ChatGPT, Cursor or any MCP client connects to
// POST /mcp with an access key and can read analytics, team activity,
// schedules and more. Keys are managed by the admin under /api/admin-mcp.

const serverUrl = () => `${env.APP_URL.replace(/\/+$/, "")}/mcp`;

// ─── Admin: access keys (Settings → MCP access) ───

export const adminMcpRouter = Router();
adminMcpRouter.use(requireAuth, requireSuperUser);

adminMcpRouter.get("/", async (_request: Request, response: Response) => {
  try {
    response.json({
      serverUrl: serverUrl(),
      keys: await listMcpKeys(),
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
    });
  } catch (error) {
    response.status(500).json({ message: error instanceof Error ? error.message : "Could not load MCP access." });
  }
});

const createKeySchema = z.object({
  name: z.string().trim().min(1, "Give the key a name.").max(80),
  expiresInDays: z.number().int().min(1).max(3650).nullable(),
});

adminMcpRouter.post("/keys", async (request: Request, response: Response) => {
  const parsed = createKeySchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid input." });
    return;
  }
  try {
    const created = await createMcpKey({ ...parsed.data, createdById: request.user!.sub });
    logger.info({ keyId: created.key?.id, by: request.user!.email }, "MCP access key created");
    response.status(201).json(created);
  } catch (error) {
    response.status(500).json({ message: error instanceof Error ? error.message : "Could not create the key." });
  }
});

adminMcpRouter.delete("/keys/:id", async (request: Request, response: Response) => {
  try {
    if (!(await revokeMcpKey(String(request.params.id)))) {
      response.status(404).json({ message: "Key not found." });
      return;
    }
    logger.info({ keyId: request.params.id, by: request.user!.email }, "MCP access key revoked");
    response.json({ success: true });
  } catch (error) {
    response.status(500).json({ message: error instanceof Error ? error.message : "Could not revoke the key." });
  }
});

// ─── The MCP endpoint (Streamable HTTP, stateless, JSON responses) ───

export const mcpServerRouter = Router();

// Newest first; an unknown requested version gets the newest.
const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS =
  "Quasar AI SEO data, read-only. Start with list_websites to get each site's Search Console siteUrl and Analytics propertyId, " +
  "then use search_console_report or analytics_report. team_activity shows who works the most; list_scheduled_posts shows what will be published. " +
  "Dates are YYYY-MM-DD; reports default to the last 28 days.";

const RATE_LIMIT_PER_MINUTE = 120;
const usage = new Map<string, { windowStart: number; count: number }>();

function withinRateLimit(keyId: string): boolean {
  const now = Date.now();
  const entry = usage.get(keyId);
  if (!entry || now - entry.windowStart > 60_000) {
    usage.set(keyId, { windowStart: now, count: 1 });
    return true;
  }
  entry.count += 1;
  return entry.count <= RATE_LIMIT_PER_MINUTE;
}

/** The key from "Authorization: Bearer …", or from ?key= for apps that only take a URL. */
function keyFrom(request: Request): string | null {
  const [scheme, token] = (request.headers.authorization ?? "").split(" ");
  if (scheme === "Bearer" && token) return token;
  return typeof request.query.key === "string" && request.query.key ? request.query.key : null;
}

type JsonRpcMessage = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown; result?: unknown; error?: unknown };

function describeError(error: unknown): string {
  if (error instanceof z.ZodError) {
    return error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
  }
  return error instanceof Error ? error.message : "The tool failed.";
}

async function handleMessage(message: unknown, ctx: McpToolContext & { keyPrefix: string }): Promise<object | null> {
  const msg = (message && typeof message === "object" ? message : {}) as JsonRpcMessage;
  // Replies the client sends back to us need no answer.
  if (msg.method === undefined && ("result" in msg || "error" in msg)) return null;
  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return { jsonrpc: "2.0", id: msg.id ?? null, error: { code: -32600, message: "Invalid Request" } };
  }
  // Notifications (no id) get no reply.
  if (msg.id === undefined) return null;

  const id = msg.id;
  const reply = (result: object) => ({ jsonrpc: "2.0", id, result });

  switch (msg.method) {
    case "initialize": {
      const requested = (msg.params as { protocolVersion?: unknown } | undefined)?.protocolVersion;
      return reply({
        protocolVersion: typeof requested === "string" && PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "quasar-seo", title: "Quasar AI SEO", version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({
        tools: MCP_TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { title: t.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        })),
      });
    case "tools/call": {
      const params = (msg.params ?? {}) as { name?: unknown; arguments?: unknown };
      const tool = MCP_TOOLS.find((t) => t.name === params.name);
      if (!tool) {
        return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${String(params.name)}` } };
      }
      const started = Date.now();
      try {
        const data = await tool.run(params.arguments ?? {}, ctx);
        logger.info({ key: ctx.keyPrefix, tool: tool.name, ms: Date.now() - started }, "MCP tool call");
        const text = JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? Number(v) : v));
        return reply({ content: [{ type: "text", text }] });
      } catch (error) {
        logger.warn({ key: ctx.keyPrefix, tool: tool.name, error: describeError(error) }, "MCP tool call failed");
        return reply({ content: [{ type: "text", text: describeError(error) }], isError: true });
      }
    }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${msg.method}` } };
  }
}

// Mounted before the request logger in app.ts, so a key in ?key= is never logged.
mcpServerRouter.post("/", async (request: Request, response: Response) => {
  const key = keyFrom(request);
  const who = key ? await userForMcpKey(key).catch(() => null) : null;
  if (!who) {
    response.status(401).json({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32001, message: "Missing or invalid access key. An admin can create one in Quasar under Settings → MCP access." },
    });
    return;
  }
  if (!withinRateLimit(who.keyId)) {
    response.status(429).json({ jsonrpc: "2.0", id: null, error: { code: -32002, message: "Too many requests. Try again in a minute." } });
    return;
  }

  const ctx = { userId: who.userId, email: who.email, keyPrefix: who.prefix };
  const body: unknown = request.body;
  const batch = Array.isArray(body);
  const replies = (await Promise.all((batch ? body : [body]).map((m) => handleMessage(m, ctx)))).filter((r) => r !== null);
  if (replies.length === 0) {
    response.status(202).end();
    return;
  }
  response.json(batch ? replies : replies[0]);
});

// Stateless server: no event stream to open and no session to end.
mcpServerRouter.all("/", (_request: Request, response: Response) => {
  response.set("Allow", "POST").status(405).json({ message: "Use POST." });
});
