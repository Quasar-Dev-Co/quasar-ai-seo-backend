interface KeywordResearchParams {
    seed: string;
    location: string | null;
    industryType: string | null;
    businessName: string | null;
}
export declare const keywordResearchService: {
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
    runResearch(jobId: string, userId: string, params: KeywordResearchParams): Promise<{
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
