interface AiToolCall {
    id: string;
    function: {
        name: string;
        arguments: string;
    };
}
interface AiApiResponse {
    choices: Array<{
        message: {
            content: string | null;
            tool_calls?: AiToolCall[];
        };
        finish_reason: string;
    }>;
}
export declare const agentService: {
    uploadSkill(userId: string, filename: string, base64Data: string): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        slug: string;
        description: string;
        userId: string;
        fileName: string;
        filePath: string;
        fileSize: number;
        fileCount: number;
        mainFile: string;
    }>;
    listSkills(userId: string): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        slug: string;
        description: string;
        userId: string;
        fileName: string;
        filePath: string;
        fileSize: number;
        fileCount: number;
        mainFile: string;
    }[]>;
    getSkill(userId: string, skillId: string): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        slug: string;
        description: string;
        userId: string;
        fileName: string;
        filePath: string;
        fileSize: number;
        fileCount: number;
        mainFile: string;
    } | null>;
    deleteSkill(userId: string, skillId: string): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        slug: string;
        description: string;
        userId: string;
        fileName: string;
        filePath: string;
        fileSize: number;
        fileCount: number;
        mainFile: string;
    } | null>;
    createAgentJob(userId: string, prompt: string, skillId?: string, model?: string): Promise<{
        result: string | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        status: import("@prisma/client").$Enums.AgentJobStatus;
        skillId: string | null;
        prompt: string;
        errorMessage: string | null;
        startedAt: Date | null;
        completedAt: Date | null;
    }>;
    runAgentLoop(jobId: string, userId: string, prompt: string, skillId?: string, model?: string): Promise<void>;
    callAIProvider(messages: Array<Record<string, unknown>>, tools: Array<Record<string, unknown>>, model?: string, userId?: string): Promise<AiApiResponse>;
    parseTextToolCalls(content: string): Array<{
        name: string;
        args: Record<string, unknown>;
    }>;
    extractBalancedJson(str: string, startIndex: number): {
        json: string;
        endIndex: number;
    } | null;
    getBuiltInTools(jobId: string): Array<Record<string, unknown>>;
    executeTool(name: string, args: Record<string, unknown>, jobId: string, userId: string): Promise<string>;
    handleCreateDocument(args: Record<string, unknown>, jobId: string): Promise<string>;
    handleCreateSpreadsheet(args: Record<string, unknown>, jobId: string): Promise<string>;
    handleDeliverFile(args: Record<string, unknown>, jobId: string): Promise<string>;
    handleHttpRequest(args: Record<string, unknown>): Promise<string>;
    listAgentJobs(userId: string): Promise<({
        skill: {
            name: string;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            slug: string;
            description: string;
            userId: string;
            fileName: string;
            filePath: string;
            fileSize: number;
            fileCount: number;
            mainFile: string;
        } | null;
        outputFiles: {
            id: string;
            createdAt: Date;
            fileName: string;
            filePath: string;
            fileSize: number;
            agentJobId: string;
            fileType: import("@prisma/client").$Enums.GeneratedFileType;
            mimeType: string;
        }[];
    } & {
        result: string | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        status: import("@prisma/client").$Enums.AgentJobStatus;
        skillId: string | null;
        prompt: string;
        errorMessage: string | null;
        startedAt: Date | null;
        completedAt: Date | null;
    })[]>;
    getAgentJob(userId: string, jobId: string): Promise<({
        skill: {
            name: string;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            slug: string;
            description: string;
            userId: string;
            fileName: string;
            filePath: string;
            fileSize: number;
            fileCount: number;
            mainFile: string;
        } | null;
        outputFiles: {
            id: string;
            createdAt: Date;
            fileName: string;
            filePath: string;
            fileSize: number;
            agentJobId: string;
            fileType: import("@prisma/client").$Enums.GeneratedFileType;
            mimeType: string;
        }[];
    } & {
        result: string | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        status: import("@prisma/client").$Enums.AgentJobStatus;
        skillId: string | null;
        prompt: string;
        errorMessage: string | null;
        startedAt: Date | null;
        completedAt: Date | null;
    }) | null>;
    deleteAgentJob(userId: string, jobId: string): Promise<({
        outputFiles: {
            id: string;
            createdAt: Date;
            fileName: string;
            filePath: string;
            fileSize: number;
            agentJobId: string;
            fileType: import("@prisma/client").$Enums.GeneratedFileType;
            mimeType: string;
        }[];
    } & {
        result: string | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        status: import("@prisma/client").$Enums.AgentJobStatus;
        skillId: string | null;
        prompt: string;
        errorMessage: string | null;
        startedAt: Date | null;
        completedAt: Date | null;
    }) | null>;
    retryAgentJob(userId: string, jobId: string): Promise<{
        result: string | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        status: import("@prisma/client").$Enums.AgentJobStatus;
        skillId: string | null;
        prompt: string;
        errorMessage: string | null;
        startedAt: Date | null;
        completedAt: Date | null;
    } | null>;
    deleteAllAgentJobs(userId: string): Promise<number>;
    getGeneratedFile(userId: string, fileId: string): Promise<({
        agentJob: {
            result: string | null;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            userId: string;
            status: import("@prisma/client").$Enums.AgentJobStatus;
            skillId: string | null;
            prompt: string;
            errorMessage: string | null;
            startedAt: Date | null;
            completedAt: Date | null;
        };
    } & {
        id: string;
        createdAt: Date;
        fileName: string;
        filePath: string;
        fileSize: number;
        agentJobId: string;
        fileType: import("@prisma/client").$Enums.GeneratedFileType;
        mimeType: string;
    }) | null>;
    listModels(userId?: string): Promise<Array<{
        id: string;
        label?: string;
    }>>;
};
export {};
