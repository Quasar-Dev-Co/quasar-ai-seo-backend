import { Prisma } from "@prisma/client";
interface ChatAttachment {
    id: string;
    fileName: string;
    mimeType: string;
    kind: "image" | "sheet" | "document" | "pdf" | "file";
    size: number;
    url: string;
    mediaId?: number;
    excerpt?: string;
}
export declare const keywordMcpService: {
    getOrCreateSession(userId: string): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        websiteUrl: string | null;
        websiteName: string | null;
        websiteLogoUrl: string | null;
        additionalInstructions: string | null;
        mcpConnectionId: string | null;
        messages: Prisma.JsonValue;
        lastReport: Prisma.JsonValue | null;
    }>;
    createNewSession(userId: string, siteData?: {
        websiteName?: string;
        websiteUrl?: string;
        websiteLogoUrl?: string;
        additionalInstructions?: string;
        mcpConnectionId?: string;
        skillIds?: string[];
    }): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        websiteUrl: string | null;
        websiteName: string | null;
        websiteLogoUrl: string | null;
        additionalInstructions: string | null;
        mcpConnectionId: string | null;
        messages: Prisma.JsonValue;
        lastReport: Prisma.JsonValue | null;
    }>;
    updateSession(userId: string, sessionId: string, data: {
        websiteName?: string;
        websiteUrl?: string;
        websiteLogoUrl?: string;
        additionalInstructions?: string;
        mcpConnectionId?: string | null;
        skillIds?: string[];
    }): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        websiteUrl: string | null;
        websiteName: string | null;
        websiteLogoUrl: string | null;
        additionalInstructions: string | null;
        mcpConnectionId: string | null;
        messages: Prisma.JsonValue;
        lastReport: Prisma.JsonValue | null;
    } | {
        skillIds: string[];
        websiteName: any;
        websiteUrl: any;
        websiteLogoUrl: any;
        additionalInstructions: any;
        mcpConnectionId: any;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        messages: Prisma.JsonValue;
        lastReport: Prisma.JsonValue | null;
    }>;
    listSessions(userId: string): Promise<{
        id: string;
        preview: string;
        websiteName: any;
        websiteUrl: any;
        websiteLogoUrl: any;
        additionalInstructions: any;
        mcpConnectionId: any;
        skillIds: string[];
        messageCount: number;
        updatedAt: Date;
        createdAt: Date;
    }[]>;
    getSession(userId: string, sessionId: string): Promise<{
        websiteName: any;
        websiteUrl: any;
        websiteLogoUrl: any;
        additionalInstructions: any;
        mcpConnectionId: any;
        skillIds: string[];
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        messages: Prisma.JsonValue;
        lastReport: Prisma.JsonValue | null;
    } | null>;
    clearSession(userId: string, sessionId: string): Promise<void>;
    sendMessage(userId: string, sessionId: string, userMessage: string, selectedModel?: string, mode?: string, siteContext?: {
        websiteName?: string;
        websiteUrl?: string;
        websiteLogoUrl?: string;
        additionalInstructions?: string;
        mcpConnectionId?: string | null;
    }, attachments?: ChatAttachment[]): Promise<{
        response: string;
        toolCalls?: Array<{
            name: string;
            args: Record<string, unknown>;
            result?: string;
        }>;
        files?: Array<{
            fileId: string;
            fileName: string;
            fileType: string;
        }>;
        report?: Record<string, unknown>;
    }>;
    listWebsiteMedia(userId: string, sessionId: string): Promise<{
        siteName: string | null;
        media: Array<{
            id: number;
            title: string;
            url: string;
            alt: string;
        }>;
    }>;
    getGeneratedFile(userId: string, fileId: string): Promise<{
        id: string;
        createdAt: Date;
        fileName: string;
        filePath: string;
        fileSize: number;
        agentJobId: string;
        fileType: import("@prisma/client").$Enums.GeneratedFileType;
        mimeType: string;
    } | null>;
    savePendingPostBrief(userId: string, data: {
        contentFileId?: string;
        prompt: string;
        title?: string;
        keyword?: string;
    }): Promise<{
        id: string;
        contentFileId: string | null;
        prompt: string;
        title: string | null;
        keyword: string | null;
        createdAt: Date;
    }>;
    getPendingPostBrief(userId: string, briefId: string): Promise<{
        id: string;
        contentFileId: string | null;
        prompt: string;
        title: string | null;
        keyword: string | null;
        createdAt: Date;
    } | null>;
};
export {};
