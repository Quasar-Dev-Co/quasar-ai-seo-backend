export interface AiProviderConfig {
    provider: "openai" | "openrouter";
    apiKey: string;
    defaultModel: string;
}
/**
 * Detects whether a model is a "new-style" OpenAI model that requires
 * `max_completion_tokens` instead of `max_tokens`.
 *
 * GPT-5.x models and o-series reasoning models (o1, o3, o4) use
 * `max_completion_tokens`. Legacy models (gpt-4o, gpt-4.1, gpt-3.5)
 * still use `max_tokens`.
 *
 * OpenRouter models generally accept both, but when routing to OpenAI
 * models they may enforce the same restrictions.
 */
export declare function isNewStyleModel(model: string): boolean;
/**
 * Builds the correct request body for a chat completion, automatically
 * using `max_completion_tokens` for new-style models and `max_tokens`
 * for legacy models. Also omits `temperature` for reasoning models
 * that don't support it.
 */
export declare function buildChatRequestBody(opts: {
    model: string;
    messages: unknown[];
    maxTokens?: number;
    tools?: unknown[];
    temperature?: number;
    stream?: boolean;
    responseFormat?: unknown;
}): Record<string, unknown>;
export declare const CURATED_OPENAI_MODELS: Array<{
    id: string;
    label: string;
}>;
export declare const CURATED_OPENROUTER_MODELS: Array<{
    id: string;
    label: string;
}>;
export declare const aiProviderService: {
    /**
     * Every AI call uses the super user's saved provider.
     * Falls back to the caller only when no super user exists yet.
     */
    isSuperUser(userId: string): Promise<boolean>;
    /**
     * The model an AI call should use. Only the super user may pick a model per
     * request; everyone else always gets the fixed model set in Settings.
     */
    resolveModel(userId: string | undefined, requested: string | undefined, fixedModel: string): Promise<string>;
    /**
     * Set the fixed model for the active (or given) provider. Super user only.
     */
    setFixedModel(userId: string, model: string, provider?: "openai" | "openrouter"): Promise<void>;
    sharedProviderUserId(userId: string): Promise<string>;
    /**
     * Get the shared AI provider settings (with decrypted API key).
     * Falls back to server-level env vars if no setting exists.
     */
    getUserProvider(userId: string): Promise<AiProviderConfig | null>;
    /**
     * Get the user's provider info WITHOUT the raw API key (for frontend display).
     * Returns BOTH providers' status so frontend can show both.
     */
    getUserProviderSafe(userId: string): Promise<{
        activeProvider: string;
        openai: {
            hasApiKey: boolean;
            apiKeyPreview: string;
            defaultModel: string;
        };
        openrouter: {
            hasApiKey: boolean;
            apiKeyPreview: string;
            defaultModel: string;
        };
    } | null>;
    /**
     * Save API key for a specific provider (does NOT switch active provider).
     * Both keys can be saved simultaneously.
     */
    saveProviderKey(userId: string, data: {
        provider: "openai" | "openrouter";
        apiKey: string;
        defaultModel?: string;
    }): Promise<void>;
    /**
     * Switch the active provider (does NOT delete the other key).
     */
    switchProvider(userId: string, provider: "openai" | "openrouter"): Promise<void>;
    /**
     * Delete a specific provider's key (does NOT delete the other).
     */
    deleteProviderKey(userId: string, provider: "openai" | "openrouter"): Promise<void>;
    /**
     * Delete ALL provider settings (both keys).
     */
    deleteUserProvider(userId: string): Promise<void>;
    /**
     * Test the API key end-to-end: sends a real chat completion request
     * and verifies a response comes back. Uses a free/cheap model so it
     * costs nothing or fractions of a cent.
     */
    testProvider(provider: "openai" | "openrouter", apiKey: string): Promise<{
        success: boolean;
        message: string;
        modelCount?: number;
        testModel?: string;
        testResponse?: string;
    }>;
    /**
     * List available models from the user's configured provider.
     * Merges the curated list with any new models discovered by the
     * cron sync job — so newly released models appear in the dropdowns
     * automatically without waiting for a curated list update.
     */
    listModels(userId: string): Promise<Array<{
        id: string;
        label?: string;
    }>>;
    /**
     * Get the API URL for a provider.
     */
    getProviderUrl(provider: "openai" | "openrouter"): string;
    /**
     * Get the default model for a provider.
     */
    getProviderDefaultModel(provider: "openai" | "openrouter"): string;
    /**
     * Fetch all models from OpenAI's /v1/models endpoint.
     * Uses the server-level OPENAI_API_KEY (cron runs without a user context).
     */
    fetchOpenaiModels(): Promise<Array<{
        modelId: string;
        modelName: string | null;
        contextLength: number | null;
        inputCostPer1M: number | null;
        outputCostPer1M: number | null;
        isFree: boolean;
    }>>;
    /**
     * Fetch all models from OpenRouter's /v1/models endpoint.
     * OpenRouter returns pricing and context length in the response.
     * No API key required for the models list endpoint.
     */
    fetchOpenrouterModels(): Promise<Array<{
        modelId: string;
        modelName: string | null;
        contextLength: number | null;
        inputCostPer1M: number | null;
        outputCostPer1M: number | null;
        isFree: boolean;
    }>>;
    /**
     * Sync models from both providers into the AiModel table.
     * Only inserts NEW models that don't already exist. Updates lastSeenAt
     * for existing models. Returns a summary of what was inserted.
     */
    syncModels(): Promise<{
        openai: {
            total: number;
            new: number;
        };
        openrouter: {
            total: number;
            new: number;
        };
        newModels: Array<{
            provider: string;
            modelId: string;
            modelName: string | null;
            inputCostPer1M: number | null;
            outputCostPer1M: number | null;
            isFree: boolean;
            discoveredAt: Date;
        }>;
    }>;
    /**
     * List all discovered models from the database, newest first.
     */
    listDiscoveredModels(filters?: {
        provider?: string;
        onlyNew?: boolean;
        limit?: number;
    }): Promise<Array<{
        id: string;
        provider: string;
        modelId: string;
        modelName: string | null;
        contextLength: number | null;
        inputCostPer1M: number | null;
        outputCostPer1M: number | null;
        isFree: boolean;
        discoveredAt: Date;
        lastSeenAt: Date;
    }>>;
    /**
     * Get models discovered in the last 7 days (for the "new models" view).
     */
    getRecentModels(days?: number): Promise<Array<{
        id: string;
        provider: string;
        modelId: string;
        modelName: string | null;
        contextLength: number | null;
        inputCostPer1M: number | null;
        outputCostPer1M: number | null;
        isFree: boolean;
        discoveredAt: Date;
        lastSeenAt: Date;
    }>>;
    /**
     * Get the user's OpenAI API key specifically (regardless of which provider is active).
     * Used by features that only work with OpenAI (e.g. image generation).
     * Falls back to the server-level OPENAI_API_KEY if the user has no OpenAI key saved.
     * Returns null if neither is available.
     */
    getOpenAiApiKey(userId: string): Promise<string | null>;
};
