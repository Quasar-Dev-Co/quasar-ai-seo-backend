/**
 * Streamable HTTP MCP client.
 *
 * Speaks the same JSON-RPC protocol that Cursor, Claude Desktop,
 * Windsurf, and Codex use to talk to MCP servers such as the
 * QuasarAISEO Addons Pack (Custom Web Render) WordPress plugin.
 */

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export interface McpServerInfo {
  serverName: string;
  serverTitle: string;
  serverVersion: string;
  protocolVersion: string;
  instructions?: string;
}

export interface McpCallResult {
  ok: boolean;
  text: string;
  structured?: unknown;
}

const SUPPORTED_PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26"];

let requestCounter = 0;

function nextId(): number {
  requestCounter = (requestCounter + 1) % 1_000_000;
  return requestCounter;
}

async function rpc(
  url: string,
  token: string,
  method: string,
  params?: unknown,
): Promise<any> {
  const body: Record<string, unknown> = {
    jsonrpc: "2.0",
    id: nextId(),
    method,
  };
  if (params !== undefined) {
    body.params = params;
  }

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.text()).slice(0, 300);
    } catch {
      // ignore body read errors
    }
    throw new Error(`MCP server returned HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
  }

  const contentType = res.headers.get("content-type") || "";
  let payload: any = null;

  if (contentType.includes("text/event-stream")) {
    // Streamable HTTP servers may answer with SSE. Parse the first data event.
    const raw = await res.text();
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (trimmed.startsWith("data:")) {
        const json = trimmed.slice(5).trim();
        if (json) {
          try {
            payload = JSON.parse(json);
            break;
          } catch {
            // skip malformed events
          }
        }
      }
    }
  } else {
    payload = await res.json().catch(() => null);
  }

  if (!payload || typeof payload !== "object") {
    throw new Error("MCP server returned an unreadable response.");
  }
  if (payload.error) {
    const message = payload.error.message || "Unknown MCP error";
    throw new Error(`MCP error: ${message}`);
  }
  return payload.result;
}

/** Send the MCP `initialize` handshake and return server metadata. */
export async function mcpInitialize(url: string, token: string): Promise<McpServerInfo> {
  const result = await rpc(url, token, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: {
      name: "quasar-ai-seo",
      title: "Quasar AI SEO",
      version: "1.0.0",
    },
  });

  const serverInfo = result?.serverInfo || {};
  let protocolVersion: string = result?.protocolVersion || "";
  if (!SUPPORTED_PROTOCOLS.includes(protocolVersion)) {
    protocolVersion = "2025-06-18";
  }

  return {
    serverName: String(serverInfo.name || "unknown"),
    serverTitle: String(serverInfo.title || serverInfo.name || "Unknown MCP server"),
    serverVersion: String(serverInfo.version || ""),
    protocolVersion,
    instructions: typeof result?.instructions === "string" ? result.instructions : undefined,
  };
}

/** Fetch the tool catalog from the MCP server (`tools/list`). */
export async function mcpListTools(url: string, token: string): Promise<McpToolDefinition[]> {
  const result = await rpc(url, token, "tools/list");
  const tools = Array.isArray(result?.tools) ? result.tools : [];
  return tools
    .filter((t: any) => t && typeof t.name === "string")
    .map((t: any) => ({
      name: t.name,
      description: typeof t.description === "string" ? t.description : "",
      inputSchema: t.inputSchema,
    }));
}

/** Invoke a tool on the MCP server (`tools/call`). */
export async function mcpCallTool(
  url: string,
  token: string,
  toolName: string,
  args: Record<string, unknown>,
): Promise<McpCallResult> {
  const result = await rpc(url, token, "tools/call", {
    name: toolName,
    arguments: args,
  });

  const isError = result?.isError === true;
  const content = Array.isArray(result?.content) ? result.content : [];
  const text = content
    .filter((c: any) => c && c.type === "text" && typeof c.text === "string")
    .map((c: any) => c.text)
    .join("\n");

  return {
    ok: !isError,
    text: text || (isError ? "MCP tool call failed." : JSON.stringify(result ?? null)),
    structured: result?.structuredContent,
  };
}

/** Full connection test: initialize + tools/list. Returns diagnostics. */
export async function mcpTestConnection(
  url: string,
  token: string,
): Promise<{
  ok: boolean;
  message: string;
  serverInfo?: McpServerInfo;
  tools?: McpToolDefinition[];
}> {
  try {
    const serverInfo = await mcpInitialize(url, token);
    const tools = await mcpListTools(url, token);
    return {
      ok: true,
      message: `Connected to ${serverInfo.serverTitle} — ${tools.length} tools available.`,
      serverInfo,
      tools,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Connection failed.",
    };
  }
}
