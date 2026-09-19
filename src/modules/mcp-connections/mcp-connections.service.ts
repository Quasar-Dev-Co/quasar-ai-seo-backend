import { prisma } from "../../lib/prisma.js";
import { logger } from "../../config/logger.js";
import { Prisma } from "@prisma/client";
import { mcpTestConnection, mcpListTools, mcpCallTool, type McpToolDefinition } from "./mcp-client.js";

export class McpConnectionServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function normalizeUrl(raw: string): string {
  let url = raw.trim();
  if (!url) throw new McpConnectionServiceError("URL is required.");
  if (!/^https?:\/\//i.test(url)) {
    url = `https://${url}`;
  }
  url = url.replace(/\/+$/, "");
  return url;
}

export const mcpConnectionService = {
  async list(userId: string) {
    return prisma.mcpConnection.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
  },

  async get(userId: string, id: string) {
    const connection = await prisma.mcpConnection.findFirst({ where: { id, userId } });
    if (!connection) {
      throw new McpConnectionServiceError("MCP connection not found.", 404);
    }
    return connection;
  },

  async create(userId: string, input: { name: string; url: string; token: string; enabled?: boolean }) {
    const name = String(input.name || "").trim();
    if (!name) throw new McpConnectionServiceError("Name is required.");
    if (!input.token || !String(input.token).trim()) {
      throw new McpConnectionServiceError("Bearer token is required.");
    }
    const url = normalizeUrl(String(input.url || ""));
    if (!/\/mcp$/.test(url)) {
      throw new McpConnectionServiceError(
        "URL should point to the MCP endpoint, e.g. https://yoursite.com/wp-json/custom-web-render/v1/mcp",
      );
    }

    const existing = await prisma.mcpConnection.findFirst({ where: { userId, url } });
    if (existing) {
      throw new McpConnectionServiceError("An MCP connection with this URL already exists.", 409);
    }

    // Try to connect immediately so we can store server metadata + tool catalog.
    const test = await mcpTestConnection(url, String(input.token).trim());
    const connection = await prisma.mcpConnection.create({
      data: {
        userId,
        name,
        url,
        token: String(input.token).trim(),
        enabled: input.enabled !== false,
        serverName: test.serverInfo?.serverName || "",
        serverTitle: test.serverInfo?.serverTitle || "",
        serverVersion: test.serverInfo?.serverVersion || "",
        protocolVersion: test.serverInfo?.protocolVersion || "",
        toolCount: test.tools?.length || 0,
        toolsJson: test.tools ? (test.tools as unknown as Prisma.InputJsonValue) : undefined,
        lastTestedAt: new Date(),
        lastTestOk: test.ok,
        lastTestMessage: test.message,
      },
    });
    return { connection, test };
  },

  async update(
    userId: string,
    id: string,
    input: Partial<{ name: string; url: string; token: string; enabled: boolean }>,
  ) {
    const existing = await this.get(userId, id);
    const data: Record<string, unknown> = {};

    if (input.name !== undefined) {
      const name = String(input.name).trim();
      if (!name) throw new McpConnectionServiceError("Name cannot be empty.");
      data.name = name;
    }
    if (input.url !== undefined) {
      const url = normalizeUrl(String(input.url));
      if (url !== existing.url) {
        const dupe = await prisma.mcpConnection.findFirst({ where: { userId, url } });
        if (dupe) throw new McpConnectionServiceError("Another MCP connection already uses this URL.", 409);
      }
      data.url = url;
    }
    if (input.token !== undefined && String(input.token).trim()) {
      data.token = String(input.token).trim();
    }
    if (input.enabled !== undefined) {
      data.enabled = Boolean(input.enabled);
    }

    return prisma.mcpConnection.update({ where: { id }, data });
  },

  async remove(userId: string, id: string) {
    await this.get(userId, id);
    await prisma.mcpConnection.delete({ where: { id } });
    return { success: true };
  },

  async test(userId: string, id: string) {
    const connection = await this.get(userId, id);
    const test = await mcpTestConnection(connection.url, connection.token);
    const updated = await prisma.mcpConnection.update({
      where: { id },
      data: {
        serverName: test.serverInfo?.serverName || connection.serverName,
        serverTitle: test.serverInfo?.serverTitle || connection.serverTitle,
        serverVersion: test.serverInfo?.serverVersion || connection.serverVersion,
        protocolVersion: test.serverInfo?.protocolVersion || connection.protocolVersion,
        toolCount: test.tools?.length ?? connection.toolCount,
        toolsJson: test.tools ? (test.tools as unknown as Prisma.InputJsonValue) : connection.toolsJson ?? undefined,
        lastTestedAt: new Date(),
        lastTestOk: test.ok,
        lastTestMessage: test.message,
      },
    });
    return { connection: updated, test };
  },

  /** Get the first enabled MCP connection for a user (primary route target). */
  async getEnabled(userId: string): Promise<{
    id: string;
    name: string;
    url: string;
    token: string;
  } | null> {
    const connection = await prisma.mcpConnection.findFirst({
      where: { userId, enabled: true },
      orderBy: { createdAt: "asc" },
    });
    if (!connection) return null;
    return { id: connection.id, name: connection.name, url: connection.url, token: connection.token };
  },

  /** List tools from the user's enabled MCP connection. */
  async listTools(userId: string): Promise<McpToolDefinition[]> {
    const connection = await this.getEnabled(userId);
    if (!connection) return [];
    try {
      return await mcpListTools(connection.url, connection.token);
    } catch (error) {
      logger.warn({ error }, "Failed to list tools from MCP connection");
      return [];
    }
  },

  /** Call a tool on the user's enabled MCP connection. */
  async callTool(userId: string, toolName: string, args: Record<string, unknown>) {
    const connection = await this.getEnabled(userId);
    if (!connection) {
      return { ok: false, text: "No enabled MCP connection found. Add one in Additional MCP first." };
    }
    try {
      return await mcpCallTool(connection.url, connection.token, toolName, args);
    } catch (error) {
      const message = error instanceof Error ? error.message : "MCP tool call failed.";
      logger.warn({ error, toolName }, "MCP tool call error");
      return { ok: false, text: `MCP tool "${toolName}" error: ${message}` };
    }
  },
};
