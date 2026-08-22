import crypto from "node:crypto";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { logger } from "../../config/logger.js";
const ENCRYPTION_KEY = env.JWT_SECRET.padEnd(32, "0").slice(0, 32);
const IV_LENGTH = 16;
function encrypt(text) {
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv("aes-256-cbc", Buffer.from(ENCRYPTION_KEY), iv);
    let encrypted = cipher.update(text, "utf8", "hex");
    encrypted += cipher.final("hex");
    return iv.toString("hex") + ":" + encrypted;
}
function decrypt(encrypted) {
    const parts = encrypted.split(":");
    if (parts.length !== 2)
        return "";
    const iv = Buffer.from(parts[0], "hex");
    const encryptedText = Buffer.from(parts[1], "hex");
    const decipher = crypto.createDecipheriv("aes-256-cbc", Buffer.from(ENCRYPTION_KEY), iv);
    let decrypted = decipher.update(encryptedText);
    decrypted = Buffer.concat([decrypted, decipher.final()]);
    return decrypted.toString("utf8");
}
const PROVIDER_DEFAULTS = {
    openai: {
        model: "gpt-4o",
        url: "https://api.openai.com/v1",
        label: "OpenAI",
    },
    openrouter: {
        model: "anthropic/claude-3.5-sonnet",
        url: "https://openrouter.ai/api/v1",
        label: "OpenRouter",
    },
};
// Curated OpenAI models — the most useful ones for SEO content + agent tasks
const CURATED_OPENAI_MODELS = [
    { id: "gpt-4o", label: "GPT-4o (best overall — recommended)" },
    { id: "gpt-4o-mini", label: "GPT-4o Mini (fast & cheap)" },
    { id: "gpt-4.1", label: "GPT-4.1 (latest, strong reasoning)" },
    { id: "gpt-4.1-mini", label: "GPT-4.1 Mini (fast, affordable)" },
    { id: "gpt-4.1-nano", label: "GPT-4.1 Nano (cheapest)" },
    { id: "o4-mini", label: "o4 Mini (reasoning + tools)" },
    { id: "o3", label: "o3 (deep reasoning)" },
    { id: "o3-mini", label: "o3 Mini (fast reasoning)" },
    { id: "gpt-4-turbo", label: "GPT-4 Turbo (legacy)" },
    { id: "gpt-3.5-turbo", label: "GPT-3.5 Turbo (legacy, cheapest)" },
];
// Curated OpenRouter models — hand-picked from 300+ available models
// Organized by provider for easy selection
const CURATED_OPENROUTER_MODELS = [
    // ─── Anthropic Claude ───
    { id: "anthropic/claude-sonnet-4.6", label: "Claude Sonnet 4.6 (best Claude — recommended)" },
    { id: "anthropic/claude-sonnet-4.6-thinking", label: "Claude Sonnet 4.6 Thinking (with reasoning)" },
    { id: "anthropic/claude-opus-4.2", label: "Claude Opus 4.2 (most powerful Claude)" },
    { id: "anthropic/claude-3.5-sonnet", label: "Claude 3.5 Sonnet (proven, fast)" },
    { id: "anthropic/claude-3.5-haiku", label: "Claude 3.5 Haiku (fast & cheap)" },
    { id: "anthropic/claude-3-opus", label: "Claude 3 Opus (legacy)" },
    // ─── GLM (Zhipu AI) ───
    { id: "z-ai/glm-5.2", label: "GLM-5.2 (same as WindsurfAPI default)" },
    { id: "z-ai/glm-5.2-flash", label: "GLM-5.2 Flash (fast version)" },
    { id: "z-ai/glm-4.6", label: "GLM-4.6 (previous generation)" },
    // ─── OpenAI (via OpenRouter) ───
    { id: "openai/gpt-4o", label: "GPT-4o (via OpenRouter)" },
    { id: "openai/gpt-4o-mini", label: "GPT-4o Mini (via OpenRouter)" },
    { id: "openai/gpt-4.1", label: "GPT-4.1 (via OpenRouter)" },
    { id: "openai/gpt-4.1-mini", label: "GPT-4.1 Mini (via OpenRouter)" },
    { id: "openai/o4-mini", label: "o4 Mini (via OpenRouter)" },
    { id: "openai/o3", label: "o3 (via OpenRouter)" },
    { id: "openai/o3-mini", label: "o3 Mini (via OpenRouter)" },
    // ─── Google Gemini ───
    { id: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash (fast, large context)" },
    { id: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro (most capable Gemini)" },
    { id: "google/gemini-2.0-flash", label: "Gemini 2.0 Flash (cheap & fast)" },
    { id: "google/gemini-2.0-flash-thinking", label: "Gemini 2.0 Flash Thinking (with reasoning)" },
    // ─── DeepSeek ───
    { id: "deepseek/deepseek-chat", label: "DeepSeek Chat (affordable, strong)" },
    { id: "deepseek/deepseek-r1", label: "DeepSeek R1 (reasoning model)" },
    { id: "deepseek/deepseek-r1-distill-llama-70b", label: "DeepSeek R1 Distill Llama 70B" },
    // ─── Meta Llama ───
    { id: "meta-llama/llama-3.3-70b-instruct", label: "Llama 3.3 70B (open source, strong)" },
    { id: "meta-llama/llama-3.1-405b-instruct", label: "Llama 3.1 405B (largest open model)" },
    { id: "meta-llama/llama-3.1-70b-instruct", label: "Llama 3.1 70B (balanced)" },
    // ─── Mistral ───
    { id: "mistralai/mistral-large", label: "Mistral Large (top Mistral model)" },
    { id: "mistralai/mistral-medium", label: "Mistral Medium (balanced)" },
    { id: "mistralai/mistral-small", label: "Mistral Small (fast & cheap)" },
    { id: "mistralai/codestral-2501", label: "Codestral (code-focused)" },
    // ─── Qwen (Alibaba) ───
    { id: "qwen/qwen-2.5-72b-instruct", label: "Qwen 2.5 72B (strong multilingual)" },
    { id: "qwen/qwen-2.5-coder-32b-instruct", label: "Qwen 2.5 Coder 32B" },
    { id: "qwen/qwq-32b", label: "Qwen QwQ 32B (reasoning)" },
    // ─── xAI Grok ───
    { id: "x-ai/grok-2", label: "Grok 2 (xAI)" },
    { id: "x-ai/grok-2-vision", label: "Grok 2 Vision (xAI, with image support)" },
    { id: "x-ai/grok-beta", label: "Grok Beta (xAI)" },
    // ─── Microsoft Phi ───
    { id: "microsoft/phi-4", label: "Phi-4 (small but capable)" },
    { id: "microsoft/phi-3.5-mini-128k-instruct", label: "Phi-3.5 Mini (tiny & fast)" },
    // ─── Other notable ───
    { id: "amazon/nova-pro-v1", label: "Amazon Nova Pro" },
    { id: "amazon/nova-lite-v1", label: "Amazon Nova Lite (affordable)" },
    { id: "cohere/command-r-plus", label: "Cohere Command R+ (RAG optimized)" },
    { id: "perplexity/sonar-pro", label: "Perplexity Sonar Pro (with web search)" },
    { id: "perplexity/sonar", label: "Perplexity Sonar (with web search)" },
];
export const aiProviderService = {
    /**
     * Get the user's saved AI provider settings (with decrypted API key).
     * Falls back to server-level env vars if no per-user setting exists.
     */
    async getUserProvider(userId) {
        const setting = await prisma.userAiSetting.findUnique({
            where: { userId },
        });
        if (!setting) {
            // Fallback: if server has OPENAI_API_KEY, use that
            if (env.OPENAI_API_KEY) {
                return {
                    provider: "openai",
                    apiKey: env.OPENAI_API_KEY,
                    defaultModel: env.OPENAI_MODEL,
                };
            }
            return null;
        }
        return {
            provider: setting.provider,
            apiKey: decrypt(setting.apiKey),
            defaultModel: setting.defaultModel,
        };
    },
    /**
     * Get the user's provider info WITHOUT the raw API key (for frontend display).
     */
    async getUserProviderSafe(userId) {
        const setting = await prisma.userAiSetting.findUnique({
            where: { userId },
        });
        if (!setting) {
            if (env.OPENAI_API_KEY) {
                return {
                    provider: "openai",
                    defaultModel: env.OPENAI_MODEL,
                    hasApiKey: true,
                    apiKeyPreview: env.OPENAI_API_KEY.slice(0, 7) + "..." + env.OPENAI_API_KEY.slice(-4),
                };
            }
            return null;
        }
        const decrypted = decrypt(setting.apiKey);
        return {
            provider: setting.provider,
            defaultModel: setting.defaultModel,
            hasApiKey: true,
            apiKeyPreview: decrypted.slice(0, 7) + "..." + decrypted.slice(-4),
        };
    },
    /**
     * Save or update the user's AI provider settings.
     */
    async saveUserProvider(userId, data) {
        const defaults = PROVIDER_DEFAULTS[data.provider];
        const model = data.defaultModel || defaults.model;
        const encryptedKey = encrypt(data.apiKey);
        await prisma.userAiSetting.upsert({
            where: { userId },
            update: {
                provider: data.provider,
                apiKey: encryptedKey,
                defaultModel: model,
            },
            create: {
                userId,
                provider: data.provider,
                apiKey: encryptedKey,
                defaultModel: model,
            },
        });
        logger.info({ userId, provider: data.provider }, "AI provider settings saved");
    },
    /**
     * Delete the user's AI provider settings.
     */
    async deleteUserProvider(userId) {
        await prisma.userAiSetting.deleteMany({
            where: { userId },
        });
    },
    /**
     * Test the API key end-to-end: sends a real chat completion request
     * and verifies a response comes back. Uses a free/cheap model so it
     * costs nothing or fractions of a cent.
     */
    async testProvider(provider, apiKey) {
        const config = PROVIDER_DEFAULTS[provider];
        // Use the cheapest/free model for the test to minimize cost
        // OpenRouter has free models that change — we try multiple in order
        const openRouterTestModels = [
            "z-ai/glm-5.2:free", // GLM 5.2 free (currently available)
            "google/gemini-2.0-flash-exp:free", // Gemini Flash free
            "meta-llama/llama-3.3-70b-instruct:free", // Llama 3.3 free (may not always be available)
            "deepseek/deepseek-r1:free", // DeepSeek R1 free
            "qwen/qwen-2.5-72b-instruct:free", // Qwen free
            "meta-llama/llama-3.3-70b-instruct", // Fallback: paid but very cheap (~$0.23/1M)
        ];
        const openaiTestModel = "gpt-4o-mini"; // ~$0.15 per 1M tokens — practically free for 5 words
        const headers = {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
        };
        if (provider === "openrouter") {
            headers["HTTP-Referer"] = env.APP_URL;
            headers["X-Title"] = env.APP_NAME;
        }
        // ─── Step 1: Verify key is valid by fetching model list ───
        try {
            const modelsResponse = await fetch(`${config.url}/models`, {
                headers,
                signal: AbortSignal.timeout(15000),
            });
            if (!modelsResponse.ok) {
                const text = await modelsResponse.text();
                return {
                    success: false,
                    message: `API key rejected (${modelsResponse.status}): ${text.slice(0, 200)}`,
                };
            }
            const modelsData = (await modelsResponse.json());
            const modelCount = modelsData.data?.length || 0;
            // ─── Step 2: Send a real chat completion and get a response ───
            // For OpenRouter, try multiple free models until one works
            const modelsToTry = provider === "openrouter" ? openRouterTestModels : [openaiTestModel];
            let lastError = "";
            for (const testModel of modelsToTry) {
                try {
                    const chatResponse = await fetch(`${config.url}/chat/completions`, {
                        method: "POST",
                        headers,
                        body: JSON.stringify({
                            model: testModel,
                            messages: [
                                { role: "system", content: "You are a test assistant. Reply with exactly: API connection successful" },
                                { role: "user", content: "Say hello and confirm you are working." },
                            ],
                            max_tokens: 20,
                            stream: false,
                        }),
                        signal: AbortSignal.timeout(30000),
                    });
                    if (!chatResponse.ok) {
                        const text = await chatResponse.text();
                        lastError = `(${chatResponse.status}): ${text.slice(0, 200)}`;
                        continue; // Try next model
                    }
                    const chatData = (await chatResponse.json());
                    const aiResponse = chatData.choices?.[0]?.message?.content?.trim() || "(empty response)";
                    const isFree = testModel.includes(":free");
                    return {
                        success: true,
                        message: `Perfect! API key works. Sent a test message and got a response back.`,
                        modelCount,
                        testModel,
                        testResponse: aiResponse,
                    };
                }
                catch (err) {
                    lastError = err instanceof Error ? err.message : "Request failed";
                    continue; // Try next model
                }
            }
            // All models failed
            return {
                success: false,
                message: `Key is valid but all test models failed. Last error: ${lastError}`,
                modelCount,
            };
        }
        catch (error) {
            return {
                success: false,
                message: error instanceof Error ? error.message : "Connection failed",
            };
        }
    },
    /**
     * List available models from the user's configured provider.
     * Returns a curated list of popular models for each provider.
     */
    async listModels(userId) {
        const config = await this.getUserProvider(userId);
        if (!config) {
            throw new Error("No AI provider configured. Go to Settings to add your API key.");
        }
        if (config.provider === "openrouter") {
            return CURATED_OPENROUTER_MODELS;
        }
        if (config.provider === "openai") {
            return CURATED_OPENAI_MODELS;
        }
        // Fallback: fetch from provider API
        const providerConfig = PROVIDER_DEFAULTS[config.provider];
        const headers = {
            Authorization: `Bearer ${config.apiKey}`,
        };
        if (config.provider === "openrouter") {
            headers["HTTP-Referer"] = env.APP_URL;
            headers["X-Title"] = env.APP_NAME;
        }
        const response = await fetch(`${providerConfig.url}/models`, {
            headers,
            signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) {
            throw new Error(`Failed to fetch models: ${response.status}`);
        }
        const data = (await response.json());
        return data.data.map((m) => ({
            id: m.id,
            label: m.name || m.id,
        }));
    },
    /**
     * Get the API URL for a provider.
     */
    getProviderUrl(provider) {
        return PROVIDER_DEFAULTS[provider].url;
    },
    /**
     * Get the default model for a provider.
     */
    getProviderDefaultModel(provider) {
        return PROVIDER_DEFAULTS[provider].model;
    },
};
//# sourceMappingURL=ai-provider.service.js.map