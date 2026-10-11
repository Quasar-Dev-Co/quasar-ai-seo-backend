import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { requireAuth, requireSuperUser } from "../auth/auth.middleware.js";
import { runWithUsageContext } from "../../lib/ai-usage.js";
import { createMcpKey, listMcpKeys, revokeMcpKey, userForMcpKey, type McpAccess } from "./mcp-keys.js";
import { MCP_TOOLS as DATA_TOOLS, type McpTool, type McpToolContext } from "./mcp-tools.js";
import { WORDPRESS_TOOLS } from "./mcp-wordpress-tools.js";

const MCP_TOOLS: McpTool[] = [...DATA_TOOLS, ...WORDPRESS_TOOLS];
const toolsFor = (access: McpAccess) => MCP_TOOLS.filter((t) => access === "manage" || t.access === "read");

// The admin MCP server: Claude, ChatGPT, Cursor or any MCP client connects to
// POST /mcp with an access key. Every key can read analytics, team activity,
// schedules and the connected WordPress sites; keys with "manage" access can also
// change those sites (posts, SEO fields, menus, media, setup, backups). Keys are
// managed by the admin under /api/admin-mcp.

const serverUrl = () => `${env.APP_URL.replace(/\/+$/, "")}/mcp`;

// ─── Admin: access keys (Settings → MCP access) ───

export const adminMcpRouter = Router();
adminMcpRouter.use(requireAuth, requireSuperUser);

adminMcpRouter.get("/", async (_request: Request, response: Response) => {
  try {
    response.json({
      serverUrl: serverUrl(),
      keys: await listMcpKeys(),
      tools: MCP_TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description, access: t.access })),
    });
  } catch (error) {
    response.status(500).json({ message: error instanceof Error ? error.message : "Could not load MCP access." });
  }
});

const createKeySchema = z.object({
  name: z.string().trim().min(1, "Give the key a name.").max(80),
  expiresInDays: z.number().int().min(1).max(3650).nullable(),
  access: z.enum(["read", "manage"]).default("read"),
});

adminMcpRouter.post("/keys", async (request: Request, response: Response) => {
  const parsed = createKeySchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid input." });
    return;
  }
  try {
    const created = await createMcpKey({ ...parsed.data, createdById: request.user!.sub });
    logger.info({ keyId: created.key?.id, access: parsed.data.access, by: request.user!.email }, "MCP access key created");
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

function instructions(access: McpAccess): string {
  const data =
    "Quasar AI SEO: SEO data and the client WordPress sites connected to Quasar.\n" +
    "Data: start with list_websites (Search Console siteUrl, Analytics propertyId, WordPress sites), then search_console_report or analytics_report. " +
    "team_activity shows who works the most; list_scheduled_posts shows what will be published. Dates are YYYY-MM-DD; reports default to the last 28 days.\n";
  const wp =
    "WordPress: call quasar_guide first for the rules and step-by-step recipes. Every wp_ tool takes \"site\" (an address from wp_list_sites). " +
    "Read before you write. For small edits to an existing post use wp_patch_post_content (dry_run first), never wp_update_post with the whole body. " +
    "Deleting and hiding from search engines need confirm: true, sent only after the user agreed. Report exactly what each tool returned; edits can be undone in Quasar → MCP Chat → History.";
  return data + wp + (access === "manage" ? "" : "\nThis access key is read-only: tools that change sites are not available. An admin can create a key with manage access in Quasar → Settings → MCP access.");
}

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

async function handleMessage(message: unknown, ctx: McpToolContext & { keyPrefix: string; access: McpAccess }): Promise<object | null> {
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
        serverInfo: { name: "quasar-seo", title: "Quasar AI SEO", version: "2.0.0" },
        instructions: instructions(ctx.access),
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({
        tools: toolsFor(ctx.access).map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { title: t.title, ...t.annotations, openWorldHint: t.name.startsWith("wp_") || t.name.startsWith("seo_") },
        })),
      });
    case "tools/call": {
      const params = (msg.params ?? {}) as { name?: unknown; arguments?: unknown };
      const tool = MCP_TOOLS.find((t) => t.name === params.name);
      if (!tool) {
        return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${String(params.name)}` } };
      }
      if (tool.access === "manage" && ctx.access !== "manage") {
        return reply({
          content: [{ type: "text", text: `${tool.name} changes a WordPress site, and this access key is read-only. An admin can create a key with manage access in Quasar → Settings → MCP access. Nothing was changed.` }],
          isError: true,
        });
      }
      const started = Date.now();
      try {
        // Attribute any AI or API cost to the admin who made the key.
        const data = await runWithUsageContext({ userId: ctx.userId, feature: "MCP server" }, () => tool.run(params.arguments ?? {}, ctx));
        logger.info({ key: ctx.keyPrefix, tool: tool.name, access: tool.access, ms: Date.now() - started }, "MCP tool call");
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

  const ctx = { userId: who.userId, email: who.email, keyPrefix: who.prefix, access: who.access };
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
