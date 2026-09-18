interface AgentStep {
    id: string;
    label: string;
    tool: string;
    status: "pending" | "running" | "completed" | "failed";
    detail?: string;
    result?: string;
    timestamp: number;
}
interface KeywordResearchParams {
    seed: string;
    location: string | null;
    industryType: string | null;
    businessName: string | null;
}
export declare const keywordResearchAgentService: {
    startResearch(userId: string, params: KeywordResearchParams): Promise<{
        result: import("@prisma/client/runtime/library").JsonValue | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        location: string | null;
        status: string;
        errorMessage: string | null;
        completedAt: Date | null;
        seed: string;
        industryType: string | null;
        businessName: string | null;
        steps: import("@prisma/client/runtime/library").JsonValue | null;
    }>;
    runAgentLoop(jobId: string, userId: string, params: KeywordResearchParams): Promise<void>;
    getStepLabel(toolName: string, args: Record<string, unknown>): string;
    addStep(jobId: string, step: AgentStep): Promise<void>;
    updateStep(jobId: string, stepId: string, update: Partial<AgentStep>): Promise<void>;
    getJob(jobId: string, userId: string): Promise<{
        result: import("@prisma/client/runtime/library").JsonValue | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        location: string | null;
        status: string;
        errorMessage: string | null;
        completedAt: Date | null;
        seed: string;
        industryType: string | null;
        businessName: string | null;
        steps: import("@prisma/client/runtime/library").JsonValue | null;
    } | null>;
    listJobs(userId: string): Promise<{
        result: import("@prisma/client/runtime/library").JsonValue | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        location: string | null;
        status: string;
        errorMessage: string | null;
        completedAt: Date | null;
        seed: string;
        industryType: string | null;
        businessName: string | null;
        steps: import("@prisma/client/runtime/library").JsonValue | null;
    }[]>;
    deleteJob(jobId: string, userId: string): Promise<void>;
};
export {};
