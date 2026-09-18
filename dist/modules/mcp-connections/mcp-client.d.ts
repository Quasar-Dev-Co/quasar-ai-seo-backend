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
/** Send the MCP `initialize` handshake and return server metadata. */
export declare function mcpInitialize(url: string, token: string): Promise<McpServerInfo>;
/** Fetch the tool catalog from the MCP server (`tools/list`). */
export declare function mcpListTools(url: string, token: string): Promise<McpToolDefinition[]>;
/** Invoke a tool on the MCP server (`tools/call`). */
export declare function mcpCallTool(url: string, token: string, toolName: string, args: Record<string, unknown>): Promise<McpCallResult>;
/** Full connection test: initialize + tools/list. Returns diagnostics. */
export declare function mcpTestConnection(url: string, token: string): Promise<{
    ok: boolean;
    message: string;
    serverInfo?: McpServerInfo;
    tools?: McpToolDefinition[];
}>;
