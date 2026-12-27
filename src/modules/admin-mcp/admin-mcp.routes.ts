import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { requireAuth, requireSuperUser } from "../auth/auth.middleware.js";
import { runWithUsageContext } from "../../lib/ai-usage.js";
import { createMcpKey, listMcpKeys, revokeMcpKey, userForMcpKey, type McpAccess } from "./mcp-keys.js";
import { MCP_TOOLS as DATA_TOOLS, type McpTool, type McpToolContext, type TrackedChange } from "./mcp-tools.js";
import { CLIENT_TOOLS } from "./mcp-client-tools.js";
import { WORDPRESS_TOOLS } from "./mcp-wordpress-tools.js";
import { SYSTEM_TOOLS } from "../external-mcp/system-tools.js";
import { recordActivity } from "../external-mcp/activity.js";
import { protectedResourceMetadataUrl, userForOAuthToken } from "../external-mcp/oauth.js";
import { userForExternalKey } from "../external-mcp/keys.js";

const MCP_TOOLS: McpTool[] = [...DATA_TOOLS, ...CLIENT_TOOLS, ...WORDPRESS_TOOLS, ...SYSTEM_TOOLS];
const RANK: Record<McpTool["access"], number> = { read: 0, manage: 1, full: 2 };
const allowed = (access: McpAccess, t: McpTool) => RANK[t.access] <= RANK[access];
/** Keys from Settings → MCP access are not tracked, so tools that must be tracked are not for them. */
const toolsFor = (access: McpAccess, tracked: boolean) => MCP_TOOLS.filter((t) => allowed(access, t) && (tracked || !t.trackedOnly));
const maySave = (access: McpAccess, tracked: boolean) => tracked && RANK[access] >= RANK.manage;

/** A tool as this connection may use it: an option that saves something is only there for who may save. */
function describeTool(t: McpTool, canSave: boolean) {
  let { inputSchema, annotations } = t;
  if (t.writeOption && canSave) annotations = { ...annotations, readOnlyHint: false, idempotentHint: false };
  else if (t.writeOption) {
    const { [t.writeOption]: _hidden, ...properties } = (inputSchema.properties ?? {}) as Record<string, unknown>;
    void _hidden;
    inputSchema = { ...inputSchema, properties };
  }
  return { inputSchema, annotations };
}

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
      tools: MCP_TOOLS.filter((t) => t.access !== "full" && !t.trackedOnly).map((t) => ({ name: t.name, title: t.title, description: t.description, access: t.access })),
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

function instructions(access: McpAccess, canSave: boolean): string {
  const data =
    "Quasar AI SEO: SEO data and the client WordPress sites connected to Quasar.\n" +
    "Data: start with list_websites (Search Console siteUrl, Analytics propertyId, WordPress sites), then search_console_report or analytics_report. " +
    "team_activity shows who works the most; list_scheduled_posts shows what will be published. Dates are YYYY-MM-DD; reports default to the last 28 days.\n";
  const clients =
    "Clients: list_tasks is the team's own task list. list_fixes (the Improvements page: technical fixes), speed_report (website speed), geo_report (how often AI answers name the client) and portal_report_get (the monthly report with the AI answer figures) are what a client sees in the client portal." +
    (canSave ? " Before you add anything for a client, call quasar_guide and follow its checklist: it says what a complete page needs and in which form. After you improved something on a client's website, add it with create_fix so the client can see the work. When the user says \"add GEO\" for a website, complete the whole report in one go as quasar_guide says, without asking for numbers: ai_answers_report measures them and portal_report_upsert saves them. create_fix, update_fix, measure_speed, geo_add_results and portal_report_upsert save drafts: a client sees them only after the team approved them in Quasar → Client approvals, or at once when auto approve is on there. The note in each answer says which: tell the user exactly that." : "") + "\n";
  const wp =
    "WordPress: call quasar_guide first for the rules and step-by-step recipes. Every wp_ tool takes \"site\" (an address from wp_list_sites). " +
    "Read before you write. For small edits to an existing post use wp_patch_post_content (dry_run first), never wp_update_post with the whole body. " +
    "Deleting and hiding from search engines need confirm: true, sent only after the user agreed. Report exactly what each tool returned; edits can be undone in Quasar → MCP Chat → History.";
  const full =
    "\nFull system access: db_ tools read and change the PostgreSQL database (start with db_list_tables and db_describe_table; prefer db_update/db_delete/db_insert, which can be undone, over db_execute_sql), " +
    "storage_ tools read and change stored files, server_ tools show the VPS status and logs and run shell commands. Ask the user before deleting, dropping or restarting anything. " +
    "Every call is recorded in Quasar → MCP for Clients Portal → Tracker, where the admin can undo database and file changes.";
  if (access === "full") return data + clients + wp + full;
  return data + clients + wp + (access === "manage" ? "" : "\nThis connection is read-only: tools that change sites are not available. An admin can give more access in Quasar → MCP for Clients Portal (or, for an access key, Settings → MCP access).");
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
  const message = error instanceof Error ? error.message : "The tool failed.";
  // Prisma wraps database errors in a long text; the AI app needs only PostgreSQL's own message.
  const db = /Code: `(\w+)`\. Message: `([\s\S]*?)`\s*$/.exec(message.trim());
  return db ? `Database error ${db[1]}: ${db[2]}` : message;
}

type CallerContext = McpToolContext & { keyPrefix: string; access: McpAccess; connectionId: string; connectionKind: "settings" | "key" | "oauth"; connectionName: string };

async function handleMessage(message: unknown, ctx: CallerContext): Promise<object | null> {
  const msg = (message && typeof message === "object" ? message : {}) as JsonRpcMessage;
  // Replies the client sends back to us need no answer.
  if (msg.method === undefined && ("result" in msg || "error" in msg)) return null;
  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return { jsonrpc: "2.0", id: msg.id ?? null, error: { code: -32600, message: "Invalid Request" } };
  }
  // Notifications (no id) get no reply.
  if (msg.id === undefined) return null;

  const id = msg.id;
  const tracked = ctx.connectionKind !== "settings";
  const reply = (result: object) => ({ jsonrpc: "2.0", id, result });

  switch (msg.method) {
    case "initialize": {
      const requested = (msg.params as { protocolVersion?: unknown } | undefined)?.protocolVersion;
      return reply({
        protocolVersion: typeof requested === "string" && PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "quasar-seo", title: "Quasar AI SEO", version: "2.0.0" },
        instructions: instructions(ctx.access, maySave(ctx.access, tracked)),
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({
        tools: toolsFor(ctx.access, tracked).map((t) => {
          const { inputSchema, annotations } = describeTool(t, maySave(ctx.access, tracked)), words = (tracked && t.forTracked) || t;
          return {
            name: t.name,
            title: words.title,
            description: words.description,
            inputSchema,
            annotations: { title: words.title, ...annotations, openWorldHint: t.name.startsWith("wp_") || t.name.startsWith("seo_") },
          };
        }),
      });
    case "tools/call": {
      const params = (msg.params ?? {}) as { name?: unknown; arguments?: unknown };
      const tool = MCP_TOOLS.find((t) => t.name === params.name);
      if (!tool) {
        return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${String(params.name)}` } };
      }
      const saves = tool.writeOption !== undefined && (params.arguments as Record<string, unknown> | undefined)?.[tool.writeOption] === true;
      const name = saves ? `${tool.name} with ${tool.writeOption}: true` : tool.name;
      if (!tracked && (tool.trackedOnly || saves)) {
        return reply({
          content: [{ type: "text", text: `${name} is not available with a key from Settings → MCP access, because calls with those keys are not tracked. An admin can connect this app in Quasar → MCP for Clients Portal. Nothing was changed.` }],
          isError: true,
        });
      }
      if (!allowed(ctx.access, tool) || (saves && !maySave(ctx.access, tracked))) {
        const need = tool.access === "full" ? "full system access" : tool.trackedOnly || saves ? "access to make changes" : "access to change WordPress sites";
        return reply({
          content: [{ type: "text", text: `${name} needs ${need}, and this connection does not have it. An admin can change the access in Quasar → MCP for Clients Portal (or, for an access key, Settings → MCP access). Nothing was changed.` }],
          isError: true,
        });
      }
      const started = Date.now();
      const changes: TrackedChange[] = [];
      // Every call goes to the External MCP tracker, with what it changed.
      // Keys from Settings → MCP access are not External MCP connections: not tracked there.
      const track = async (status: "ok" | "error", error?: string) => {
        if (ctx.connectionKind === "settings") return;
        await recordActivity({
          connectionId: ctx.connectionId, connectionKind: ctx.connectionKind, connectionName: ctx.connectionName, userEmail: ctx.email,
          tool: tool.name, access: tool.access, args: params.arguments ?? {}, changes,
          changesSomething: !tool.annotations.readOnlyHint, status, error, ms: Date.now() - started,
        }).catch((e) => logger.warn({ error: describeError(e), tool: tool.name }, "Could not record MCP activity"));
      };
      try {
        // Attribute any AI or API cost to the admin who made the key.
        const data = await runWithUsageContext({ userId: ctx.userId, feature: "MCP server" }, () =>
          tool.run(params.arguments ?? {}, { userId: ctx.userId, email: ctx.email, tracked, appName: ctx.connectionKind === "oauth" ? ctx.connectionName : undefined, track: (c) => changes.push(c) }));
        logger.info({ key: ctx.keyPrefix, tool: tool.name, access: tool.access, ms: Date.now() - started }, "MCP tool call");
        await track("ok");
        const text = JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? Number(v) : v));
        return reply({ content: [{ type: "text", text }] });
      } catch (error) {
        logger.warn({ key: ctx.keyPrefix, tool: tool.name, error: describeError(error) }, "MCP tool call failed");
        await track("error", describeError(error));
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
  const byKey = key ? await userForMcpKey(key).catch(() => null) : null;
  const byExtKey = key && !byKey ? await userForExternalKey(key).catch(() => null) : null;
  const byOAuth = key && !byKey && !byExtKey ? await userForOAuthToken(key).catch(() => null) : null;
  if (!byKey && !byExtKey && !byOAuth) {
    // Tells apps where to sign in (MCP authorization), so they can connect with just this address.
    response
      .status(401)
      .set("WWW-Authenticate", `Bearer resource_metadata="${protectedResourceMetadataUrl()}"${key ? ', error="invalid_token"' : ""}`)
      .json({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32001, message: "Sign in to connect, or use an access key. An admin connects apps in Quasar under MCP for Clients Portal." },
      });
    return;
  }
  const ctx: CallerContext = byKey
    // Settings → MCP access keys keep their old reach: read, or read + change WordPress.
    ? { userId: byKey.userId, email: byKey.email, keyPrefix: byKey.prefix, access: byKey.access === "manage" ? "manage" : "read", connectionId: byKey.keyId, connectionKind: "settings", connectionName: byKey.name }
    : byExtKey
    ? { userId: byExtKey.userId, email: byExtKey.email, keyPrefix: byExtKey.prefix, access: byExtKey.access, connectionId: byExtKey.keyId, connectionKind: "key", connectionName: `${byExtKey.name} (key ${byExtKey.prefix}…)` }
    : { userId: byOAuth!.userId, email: byOAuth!.email, keyPrefix: byOAuth!.appName, access: byOAuth!.access, connectionId: byOAuth!.connectionId, connectionKind: "oauth", connectionName: byOAuth!.appName };
  if (!withinRateLimit(ctx.connectionId)) {
    response.status(429).json({ jsonrpc: "2.0", id: null, error: { code: -32002, message: "Too many requests. Try again in a minute." } });
    return;
  }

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
