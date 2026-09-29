export declare const insightsRouter: import("express-serve-static-core").Router;
export type Insights = Awaited<ReturnType<typeof computeInsights>>;
export declare function computeInsights(userId: string, days: number): Promise<{
    days: number;
    totals: {
        tokens: number;
        aiCalls: number;
        activeMinutes: number;
        toolCalls: number;
        distinctTools: number;
        chats: number;
    };
    byFeature: {
        tokens: number;
        feature: string;
        calls: number;
    }[];
    websites: {
        name: string;
        url: string | null;
        minutes: number;
        chats: number;
        messages: number;
        toolCalls: number;
        tokens: number;
    }[];
    tools: {
        name: string;
        count: number;
    }[];
    lastActiveAt: string | null;
    costUsd: number;
}>;
