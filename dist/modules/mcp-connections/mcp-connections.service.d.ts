import { Prisma } from "@prisma/client";
import { type McpToolDefinition } from "./mcp-client.js";
export declare class McpConnectionServiceError extends Error {
    statusCode: number;
    constructor(message: string, statusCode?: number);
}
export declare const mcpConnectionService: {
    list(userId: string): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        token: string;
        url: string;
        enabled: boolean;
        serverName: string;
        serverTitle: string;
        serverVersion: string;
        protocolVersion: string;
        toolCount: number;
        toolsJson: Prisma.JsonValue | null;
        lastTestedAt: Date | null;
        lastTestOk: boolean;
        lastTestMessage: string;
    }[]>;
    get(userId: string, id: string): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        token: string;
        url: string;
        enabled: boolean;
        serverName: string;
        serverTitle: string;
        serverVersion: string;
        protocolVersion: string;
        toolCount: number;
        toolsJson: Prisma.JsonValue | null;
        lastTestedAt: Date | null;
        lastTestOk: boolean;
        lastTestMessage: string;
    }>;
    create(userId: string, input: {
        name: string;
        url: string;
        token: string;
        enabled?: boolean;
    }): Promise<{
        connection: {
            name: string;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            userId: string;
            token: string;
            url: string;
            enabled: boolean;
            serverName: string;
            serverTitle: string;
            serverVersion: string;
            protocolVersion: string;
            toolCount: number;
            toolsJson: Prisma.JsonValue | null;
            lastTestedAt: Date | null;
            lastTestOk: boolean;
            lastTestMessage: string;
        };
        test: {
            ok: boolean;
            message: string;
            serverInfo?: import("./mcp-client.js").McpServerInfo;
            tools?: McpToolDefinition[];
        };
    }>;
    update(userId: string, id: string, input: Partial<{
        name: string;
        url: string;
        token: string;
        enabled: boolean;
    }>): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        token: string;
        url: string;
        enabled: boolean;
        serverName: string;
        serverTitle: string;
        serverVersion: string;
        protocolVersion: string;
        toolCount: number;
        toolsJson: Prisma.JsonValue | null;
        lastTestedAt: Date | null;
        lastTestOk: boolean;
        lastTestMessage: string;
    }>;
    remove(userId: string, id: string): Promise<{
        success: boolean;
    }>;
    test(userId: string, id: string): Promise<{
        connection: {
            name: string;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            userId: string;
            token: string;
            url: string;
            enabled: boolean;
            serverName: string;
            serverTitle: string;
            serverVersion: string;
            protocolVersion: string;
            toolCount: number;
            toolsJson: Prisma.JsonValue | null;
            lastTestedAt: Date | null;
            lastTestOk: boolean;
            lastTestMessage: string;
        };
        test: {
            ok: boolean;
            message: string;
            serverInfo?: import("./mcp-client.js").McpServerInfo;
            tools?: McpToolDefinition[];
        };
    }>;
    /** Get the first enabled MCP connection for a user (primary route target). */
    getEnabled(userId: string): Promise<{
        id: string;
        name: string;
        url: string;
        token: string;
    } | null>;
    /** List tools from the user's enabled MCP connection. */
    listTools(userId: string): Promise<McpToolDefinition[]>;
    /** Call a tool on the user's enabled MCP connection. */
    callTool(userId: string, toolName: string, args: Record<string, unknown>): Promise<import("./mcp-client.js").McpCallResult>;
};
