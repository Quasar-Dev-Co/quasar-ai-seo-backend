export interface AiProviderConfig {
    provider: "openai" | "openrouter";
    apiKey: string;
    defaultModel: string;
}
export declare const aiProviderService: {
    /**
     * Get the user's saved AI provider settings (with decrypted API key).
     * Falls back to server-level env vars if no per-user setting exists.
     */
    getUserProvider(userId: string): Promise<AiProviderConfig | null>;
    /**
     * Get the user's provider info WITHOUT the raw API key (for frontend display).
     */
    getUserProviderSafe(userId: string): Promise<{
        provider: string;
        defaultModel: string;
        hasApiKey: boolean;
        apiKeyPreview: string;
    } | null>;
    /**
     * Save or update the user's AI provider settings.
     */
    saveUserProvider(userId: string, data: {
        provider: "openai" | "openrouter";
        apiKey: string;
        defaultModel?: string;
    }): Promise<void>;
    /**
     * Delete the user's AI provider settings.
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
     * Returns a curated list of popular models for each provider.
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
};
