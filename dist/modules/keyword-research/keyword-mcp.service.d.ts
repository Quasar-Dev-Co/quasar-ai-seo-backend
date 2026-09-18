export declare const keywordMcpService: {
    getOrCreateSession(userId: string): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        messages: import("@prisma/client/runtime/library").JsonValue;
        lastReport: import("@prisma/client/runtime/library").JsonValue | null;
    }>;
    createNewSession(userId: string): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        messages: import("@prisma/client/runtime/library").JsonValue;
        lastReport: import("@prisma/client/runtime/library").JsonValue | null;
    }>;
    listSessions(userId: string): Promise<{
        id: string;
        preview: string;
        messageCount: number;
        updatedAt: Date;
        createdAt: Date;
    }[]>;
    getSession(userId: string, sessionId: string): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        messages: import("@prisma/client/runtime/library").JsonValue;
        lastReport: import("@prisma/client/runtime/library").JsonValue | null;
    } | null>;
    clearSession(userId: string, sessionId: string): Promise<void>;
    sendMessage(userId: string, sessionId: string, userMessage: string, selectedModel?: string, mode?: string): Promise<{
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
