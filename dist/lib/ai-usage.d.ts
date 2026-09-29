import { AsyncLocalStorage } from "node:async_hooks";
import type { Request } from "express";
type UsageContext = {
    req?: Request;
    userId?: string;
    feature: string;
    sessionId?: string;
};
export declare const usageContext: AsyncLocalStorage<UsageContext>;
export declare function runWithUsageContext<T>(ctx: UsageContext, fn: () => T): T;
export declare function featureForPath(path: string): string;
/** Ties API calls made from here on in this request to one MCP chat thread. */
export declare function setUsageSession(sessionId: string): void;
export declare function ensureUsageTables(): Promise<void>;
export type ModelPrice = {
    inputPer1M: number;
    cachedInputPer1M: number | null;
    outputPer1M: number;
    source: "custom" | "synced" | "catalog";
};
export declare function priceFor(model: string, provider: string): Promise<ModelPrice | null>;
type Tokens = {
    inputTokens: number;
    cachedTokens: number;
    outputTokens: number;
    reasoningTokens: number;
};
export declare function costFromPrice(t: Tokens, p: ModelPrice): number;
export declare function installUsageTracking(): void;
export {};
