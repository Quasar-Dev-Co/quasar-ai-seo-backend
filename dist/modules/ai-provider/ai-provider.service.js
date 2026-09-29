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
export function isNewStyleModel(model) {
    const m = model.toLowerCase();
    // GPT-5.x family (gpt-5, gpt-5-mini, gpt-5-nano, gpt-5.1, gpt-5.2, gpt-5.4, gpt-5.5, gpt-5.6, etc.)
    if (m.startsWith("gpt-5"))
        return true;
    // o-series reasoning models (o1, o3, o4 and their variants)
    if (/^o[134]-?/.test(m))
        return true;
    // OpenRouter-prefixed versions of the same models
    if (m.includes("/gpt-5"))
        return true;
    if (/\/o[134]-?/.test(m))
        return true;
    return false;
}
/**
 * Builds the correct request body for a chat completion, automatically
 * using `max_completion_tokens` for new-style models and `max_tokens`
 * for legacy models. Also omits `temperature` for reasoning models
 * that don't support it.
 */
export function buildChatRequestBody(opts) {
    const { model, messages, maxTokens, tools, temperature, stream, responseFormat } = opts;
    const newStyle = isNewStyleModel(model);
    const body = {
        model,
        messages,
        stream: stream ?? false,
    };
    // Use the correct token parameter
    if (maxTokens !== undefined) {
        if (newStyle) {
            body.max_completion_tokens = maxTokens;
        }
        else {
            body.max_tokens = maxTokens;
        }
    }
    // Temperature: GPT-5.x and o-series models reject any value except the
    // default (1) — e.g. gpt-5.6-luna: "temperature does not support 0.2 with
    // this model". Leave it out for them; older models still get it.
    if (temperature !== undefined && !newStyle) {
        body.temperature = temperature;
    }
    if (tools && tools.length > 0) {
        body.tools = tools;
        // GPT-5.x reasoning models (e.g. gpt-5.6-luna) don't support function tools
        // with default reasoning_effort. Set to "none" so tools work.
        if (newStyle) {
            body.reasoning_effort = "none";
        }
    }
    // Without tools, direct OpenAI GPT-5.x calls would otherwise spend part of
    // max_completion_tokens on hidden reasoning and can come back empty on small
    // budgets. Turn reasoning off (5.1+ accept "none"; the original gpt-5 line
    // only goes down to "minimal"), matching how gpt-4o behaved before.
    const m = model.toLowerCase();
    if (newStyle && body.reasoning_effort === undefined && !m.includes("/")) {
        if (/^gpt-5\.\d/.test(m))
            body.reasoning_effort = "none";
        else if (/^gpt-5/.test(m))
            body.reasoning_effort = "minimal";
    }
    if (responseFormat) {
        body.response_format = responseFormat;
    }
    return body;
}
const PROVIDER_DEFAULTS = {
    openai: {
        model: "gpt-5.6-luna",
        url: "https://api.openai.com/v1",
        label: "OpenAI",
    },
    openrouter: {
        model: "openai/gpt-5.6-luna",
        url: "https://openrouter.ai/api/v1",
        label: "OpenRouter",
    },
};
/**
 * Extracts a numeric version score from a model ID for sorting.
 * Higher score = newer/better model. Used to sort discovered models
 * so the latest releases appear at the top of the dropdown.
 *
 * Examples:
 *   gpt-6-astra     → 60000
 *   gpt-5.6-luna    → 50600
 *   gpt-5.5-pro     → 50500
 *   gpt-4o          → 40000
 *   o4-mini         → 40000
 *   o3              → 30000
 *   claude-sonnet-5 → 20500
 *   claude-opus-4.8 → 20480
 *   deepseek-v4     → 10400
 */
function getModelVersionScore(modelId) {
    const m = modelId.toLowerCase();
    // Extract version numbers: "gpt-5.6" → 5.6, "o4" → 4, "claude-sonnet-5" → 5
    const versionMatch = m.match(/(\d+(?:\.\d+)*)/);
    const version = versionMatch ? parseFloat(versionMatch[1]) : 0;
    // Brand family scores (higher = more important)
    if (/^gpt-6/.test(m))
        return 60000 + version * 100;
    if (/^gpt-5\.6/.test(m))
        return 50600 + version * 100;
    if (/^gpt-5\.5/.test(m))
        return 50500 + version * 100;
    if (/^gpt-5\.4/.test(m))
        return 50400 + version * 100;
    if (/^gpt-5\.[23]/.test(m))
        return 50300 + version * 100;
    if (/^gpt-5/.test(m))
        return 50200 + version * 100;
    if (/^gpt-4\.1/.test(m))
        return 40100 + version * 100;
    if (/^gpt-4o/.test(m))
        return 40000 + version * 100;
    if (/^gpt-4/.test(m))
        return 39000 + version * 100;
    if (/^gpt-3\.5/.test(m))
        return 30500 + version * 100;
    if (/^o4/.test(m))
        return 20400 + version * 100;
    if (/^o3/.test(m))
        return 20300 + version * 100;
    if (/^o1/.test(m))
        return 20100 + version * 100;
    if (/^chatgpt/.test(m))
        return 10000;
    // OpenRouter models — extract provider prefix and version
    if (m.includes("claude-sonnet-5") || m.includes("claude-5"))
        return 10500 + version * 100;
    if (m.includes("claude-opus-5") || m.includes("claude-5"))
        return 10450 + version * 100;
    if (m.includes("claude-sonnet-4") || m.includes("claude-4"))
        return 10400 + version * 100;
    if (m.includes("claude-opus-4"))
        return 10350 + version * 100;
    if (m.includes("claude"))
        return 10200 + version * 100;
    if (m.includes("gpt-5.6"))
        return 9560 + version * 100;
    if (m.includes("gpt-5.5"))
        return 9550 + version * 100;
    if (m.includes("gpt-5"))
        return 9520 + version * 100;
    if (m.includes("gpt-4.1"))
        return 9410 + version * 100;
    if (m.includes("gpt-4o"))
        return 9400 + version * 100;
    if (m.includes("gpt-4"))
        return 9390 + version * 100;
    if (m.includes("deepseek-v4") || m.includes("deepseek-v3"))
        return 8400 + version * 100;
    if (m.includes("deepseek"))
        return 8200 + version * 100;
    if (m.includes("grok-4"))
        return 8400 + version * 100;
    if (m.includes("grok"))
        return 8300 + version * 100;
    if (m.includes("glm-5"))
        return 8500 + version * 100;
    if (m.includes("glm"))
        return 8100 + version * 100;
    if (m.includes("gemini-3"))
        return 9300 + version * 100;
    if (m.includes("gemini"))
        return 9200 + version * 100;
    if (m.includes("llama-4") || m.includes("llama-3"))
        return 9400 + version * 100;
    if (m.includes("llama"))
        return 9100 + version * 100;
    if (m.includes("mistral"))
        return 9000 + version * 100;
    if (m.includes("qwen"))
        return 8800 + version * 100;
    if (m.includes("kimi") || m.includes("moonshot"))
        return 8700 + version * 100;
    if (m.includes("phi"))
        return 8600 + version * 100;
    if (m.includes("nova"))
        return 8500 + version * 100;
    if (m.includes("perplexity") || m.includes("sonar"))
        return 8400 + version * 100;
    // Default: use version * 100 as the score
    return Math.round(version * 100);
}
// Curated OpenAI models — latest models with pricing (per 1M tokens)
// Prices verified from OpenAI API pricing page on 2025-08-22
export const CURATED_OPENAI_MODELS = [
    // ─── GPT-5.6 (latest generation) ───
    { id: "gpt-5.6-sol", label: "GPT-5.6 Sol ($4/$20 per 1M — most powerful, 1M ctx)" },
    { id: "gpt-5.6-terra", label: "GPT-5.6 Terra ($2/$12 per 1M — balanced, 1M ctx)" },
    { id: "gpt-5.6-luna", label: "GPT-5.6 Luna ($0.20/$1.20 per 1M — cheapest 5.6, 1M ctx)" },
    // ─── GPT-5.5 (frontier model) ───
    { id: "gpt-5.5", label: "GPT-5.5 ($5/$30 per 1M — frontier model, 272K ctx)" },
    { id: "gpt-5.5-pro", label: "GPT-5.5 Pro ($30/$180 per 1M — most advanced, 272K ctx)" },
    // ─── GPT-5.4 ───
    { id: "gpt-5.4", label: "GPT-5.4 ($2.50/$15 per 1M — 272K ctx)" },
    { id: "gpt-5.4-mini", label: "GPT-5.4 Mini ($0.75/$4.50 per 1M — affordable)" },
    { id: "gpt-5.4-nano", label: "GPT-5.4 Nano ($0.20/$1.25 per 1M — cheap)" },
    { id: "gpt-5.4-pro", label: "GPT-5.4 Pro ($30/$180 per 1M — pro grade)" },
    // ─── GPT-5.2 / 5.1 / 5 ───
    { id: "gpt-5.2", label: "GPT-5.2 ($1.75/$14 per 1M — strong)" },
    { id: "gpt-5.2-pro", label: "GPT-5.2 Pro ($21/$168 per 1M — pro)" },
    { id: "gpt-5.1", label: "GPT-5.1 ($1.25/$10 per 1M — solid)" },
    { id: "gpt-5", label: "GPT-5 ($1.25/$10 per 1M — base GPT-5)" },
    { id: "gpt-5-mini", label: "GPT-5 Mini ($0.25/$2 per 1M — cheap)" },
    { id: "gpt-5-nano", label: "GPT-5 Nano ($0.05/$0.40 per 1M — cheapest GPT-5)" },
    { id: "gpt-5-pro", label: "GPT-5 Pro ($15/$120 per 1M — pro grade)" },
    // ─── GPT-4.1 (still excellent for tool calling) ───
    { id: "gpt-4.1", label: "GPT-4.1 ($2/$8 per 1M — 1M ctx, great for tools)" },
    { id: "gpt-4.1-mini", label: "GPT-4.1 Mini ($0.40/$1.60 per 1M — affordable)" },
    { id: "gpt-4.1-nano", label: "GPT-4.1 Nano ($0.10/$0.40 per 1M — very cheap)" },
    // ─── GPT-4o (proven, widely used) ───
    { id: "gpt-4o", label: "GPT-4o ($2.50/$10 per 1M — proven, 128K ctx)" },
    { id: "gpt-4o-mini", label: "GPT-4o Mini ($0.15/$0.60 per 1M — very cheap)" },
    // ─── Reasoning models (o-series) ───
    { id: "o3", label: "o3 ($2/$8 per 1M — deep reasoning)" },
    { id: "o3-mini", label: "o3 Mini ($1.10/$4.40 per 1M — fast reasoning)" },
    { id: "o3-pro", label: "o3 Pro ($20/$80 per 1M — pro reasoning)" },
    { id: "o4-mini", label: "o4 Mini ($1.10/$4.40 per 1M — reasoning + tools)" },
    // ─── Legacy (still available) ───
    { id: "gpt-4-turbo", label: "GPT-4 Turbo ($10/$30 per 1M — legacy)" },
    { id: "gpt-3.5-turbo", label: "GPT-3.5 Turbo ($0.50/$1.50 per 1M — legacy, cheapest)" },
];
// Curated OpenRouter models — hand-picked from 421 available models
// Organized by provider, with pricing info (per 1M tokens)
// Prices verified from OpenRouter API on 2025-08-22
export const CURATED_OPENROUTER_MODELS = [
    // ─── FREE MODELS (cost: $0) ───
    { id: "z-ai/glm-5.2:free", label: "GLM-5.2 FREE ($0, 256K ctx)" },
    { id: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "NVIDIA Nemotron 3 Ultra FREE (550B — $0, 1M ctx)" },
    { id: "nvidia/nemotron-3.5-lightning:free", label: "NVIDIA Nemotron 3.5 Lightning FREE ($0, 1M ctx)" },
    { id: "nvidia/nemotron-3-super-120b-a12b:free", label: "NVIDIA Nemotron 3 Super FREE (120B — $0, 262K ctx)" },
    { id: "google/gemma-4-26b-a4b-it:free", label: "Google Gemma 4 26B FREE ($0, 262K ctx)" },
    { id: "google/gemma-4-31b-it:free", label: "Google Gemma 4 31B FREE ($0, 262K ctx)" },
    { id: "poolside/laguna-s-2.1:free", label: "Poolside Laguna S 2.1 FREE ($0, 262K ctx)" },
    { id: "liquid/lfm-2.5-2.6b:free", label: "Liquid LFM 2.5 2.6B FREE ($0, 65K ctx)" },
    // ─── Anthropic Claude (premium) ───
    { id: "anthropic/claude-sonnet-4.6", label: "Claude Sonnet 4.6 ($3/$15 per 1M — best Claude, 1M ctx)" },
    { id: "anthropic/claude-sonnet-5", label: "Claude Sonnet 5 ($2/$10 per 1M — 1M ctx)" },
    { id: "anthropic/claude-opus-4.8", label: "Claude Opus 4.8 ($5/$25 per 1M — most powerful, 1M ctx)" },
    { id: "anthropic/claude-opus-5", label: "Claude Opus 5 ($5/$25 per 1M — 1M ctx)" },
    { id: "anthropic/claude-opus-5-fast", label: "Claude Opus 5 Fast ($10/$50 per 1M — fastest Opus)" },
    { id: "anthropic/claude-fable-5", label: "Claude Fable 5 ($10/$50 per 1M — creative writing)" },
    { id: "~anthropic/claude-haiku-latest", label: "Claude Haiku Latest ($1/$5 per 1M — fast & cheap)" },
    { id: "~anthropic/claude-sonnet-latest", label: "Claude Sonnet Latest ($2/$10 per 1M — always newest)" },
    { id: "~anthropic/claude-opus-latest", label: "Claude Opus Latest ($5/$25 per 1M — always newest)" },
    // ─── GLM (Zhipu AI / Z.ai) ───
    { id: "z-ai/glm-5.2", label: "GLM-5.2 ($0.97/$3.04 per 1M — 1M ctx)" },
    { id: "z-ai/glm-5.3", label: "GLM-5.3 ($1.40/$4.40 per 1M — newest GLM, 1M ctx)" },
    { id: "z-ai/glm-4.6", label: "GLM-4.6 ($0.50/$2.00 per 1M — 204K ctx)" },
    { id: "~z-ai/glm-latest", label: "GLM Latest ($1.40/$4.40 per 1M — always newest)" },
    // ─── OpenAI (via OpenRouter) ───
    { id: "openai/gpt-5.5", label: "GPT-5.5 ($5/$30 per 1M — latest, 1M ctx)" },
    { id: "openai/gpt-5.5-pro", label: "GPT-5.5 Pro ($30/$180 per 1M — most powerful)" },
    { id: "openai/gpt-5.6-luna-pro", label: "GPT-5.6 Luna Pro ($0.20/$1.20 per 1M — affordable)" },
    { id: "openai/gpt-5.6-luna", label: "GPT-5.6 Luna ($0.20/$1.20 per 1M — cheap)" },
    { id: "openai/gpt-5.6-terra-pro", label: "GPT-5.6 Terra Pro ($2/$12 per 1M — strong)" },
    { id: "openai/gpt-5.6-sol-pro", label: "GPT-5.6 Sol Pro ($2/$10 per 1M — balanced)" },
    { id: "openai/gpt-5-nano", label: "GPT-5 Nano ($0.05/$0.40 per 1M — cheapest OpenAI)" },
    { id: "openai/gpt-4o", label: "GPT-4o ($2.50/$10 per 1M — proven, 128K ctx)" },
    { id: "openai/gpt-4o-mini", label: "GPT-4o Mini ($0.15/$0.60 per 1M — very cheap)" },
    { id: "openai/gpt-4.1", label: "GPT-4.1 ($2/$8 per 1M — 1M ctx)" },
    { id: "openai/gpt-4.1-mini", label: "GPT-4.1 Mini ($0.40/$1.60 per 1M — affordable)" },
    { id: "openai/o3", label: "o3 ($2/$8 per 1M — deep reasoning)" },
    { id: "openai/o3-mini", label: "o3 Mini ($1.10/$4.40 per 1M — fast reasoning)" },
    { id: "openai/o4-mini", label: "o4 Mini ($1.10/$4.40 per 1M — reasoning + tools)" },
    // ─── Google Gemini ───
    { id: "google/gemini-3.5-flash", label: "Gemini 3.5 Flash ($1.50/$9 per 1M — 1M ctx)" },
    { id: "google/gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite ($0.30/$2.50 per 1M — cheap)" },
    { id: "google/gemini-3.6-flash", label: "Gemini 3.6 Flash ($0.75/$3.75 per 1M — 1M ctx)" },
    { id: "google/gemini-3.7-flash", label: "Gemini 3.7 Flash ($0.38/$1.88 per 1M — newest)" },
    { id: "google/gemini-3-pro-image", label: "Gemini 3 Pro Image ($2/$12 per 1M — with image gen)" },
    { id: "~google/gemini-flash-latest", label: "Gemini Flash Latest ($0.38/$1.88 — always newest)" },
    { id: "~google/gemini-pro-latest", label: "Gemini Pro Latest ($2/$12 — always newest)" },
    // ─── DeepSeek ───
    { id: "deepseek/deepseek-v4-pro", label: "DeepSeek V4 Pro ($0.41/$0.83 per 1M — 1M ctx)" },
    { id: "deepseek/deepseek-v4-flash", label: "DeepSeek V4 Flash ($0.06/$0.12 per 1M — very cheap)" },
    { id: "deepseek/deepseek-v4-pro-0813", label: "DeepSeek V4 Pro 0813 ($1.19/$3.56 per 1M)" },
    { id: "deepseek/deepseek-chat", label: "DeepSeek V3 Chat ($0.26/$1.03 per 1M — affordable)" },
    { id: "deepseek/deepseek-r1", label: "DeepSeek R1 ($0.70/$2.50 per 1M — reasoning)" },
    // ─── Meta Llama ───
    { id: "meta-llama/llama-3.3-70b-instruct", label: "Llama 3.3 70B ($0.10/$0.32 per 1M — very cheap)" },
    { id: "meta-llama/llama-3.1-8b-instruct", label: "Llama 3.1 8B ($0.05/$0.08 per 1M — cheapest)" },
    { id: "meta-llama/llama-3.2-3b-instruct", label: "Llama 3.2 3B ($0.05/$0.33 per 1M — tiny)" },
    { id: "meta-llama/llama-3.2-1b-instruct", label: "Llama 3.2 1B ($0.03/$0.20 per 1M — ultra cheap)" },
    // ─── Mistral ───
    { id: "mistralai/mistral-large", label: "Mistral Large ($2/$6 per 1M — top Mistral)" },
    { id: "mistralai/mistral-medium-3-5", label: "Mistral Medium 3.5 ($1.50/$7.50 per 1M)" },
    { id: "mistralai/mistral-small-24b-instruct-2501", label: "Mistral Small 24B ($0.05/$0.08 per 1M — cheap)" },
    { id: "mistralai/mistral-nemo", label: "Mistral Nemo ($0.02/$0.03 per 1M — cheapest)" },
    // ─── Qwen (Alibaba) ───
    { id: "qwen/qwen3.8-max", label: "Qwen 3.8 Max ($2/$6 per 1M — top Qwen, 1M ctx)" },
    { id: "qwen/qwen3.8-27b", label: "Qwen 3.8 27B ($0.45/$3.20 per 1M)" },
    { id: "qwen/qwen3.7-max", label: "Qwen 3.7 Max ($1.48/$4.42 per 1M)" },
    { id: "qwen/qwen3.7-flash", label: "Qwen 3.7 Flash ($0.03/$0.13 per 1M — very cheap)" },
    { id: "qwen/qwen3.6-flash", label: "Qwen 3.6 Flash ($0.19/$1.12 per 1M)" },
    { id: "qwen/qwen3.6-27b", label: "Qwen 3.6 27B ($0.60/$3.60 per 1M)" },
    { id: "qwen/qwen-2.5-72b-instruct", label: "Qwen 2.5 72B ($0.36/$0.40 per 1M — multilingual)" },
    // ─── xAI Grok ───
    { id: "x-ai/grok-4.6", label: "Grok 4.6 ($2/$6 per 1M — latest, 500K ctx)" },
    { id: "x-ai/grok-4.5", label: "Grok 4.5 ($2/$6 per 1M — 500K ctx)" },
    { id: "x-ai/grok-4.3", label: "Grok 4.3 ($1.25/$2.50 per 1M — 1M ctx)" },
    { id: "~x-ai/grok-latest", label: "Grok Latest ($2/$6 per 1M — always newest)" },
    // ─── Other notable ───
    { id: "microsoft/phi-4", label: "Phi-4 ($0.07/$0.14 per 1M — small but capable)" },
    { id: "amazon/nova-pro-v1", label: "Amazon Nova Pro ($0.80/$3.20 per 1M — 300K ctx)" },
    { id: "amazon/nova-lite-v1", label: "Amazon Nova Lite ($0.06/$0.24 per 1M — cheap)" },
    { id: "amazon/nova-micro-v1", label: "Amazon Nova Micro ($0.04/$0.14 per 1M — cheapest)" },
    { id: "perplexity/sonar-pro", label: "Perplexity Sonar Pro ($3/$15 per 1M — with web search)" },
    { id: "perplexity/sonar", label: "Perplexity Sonar ($1/$1 per 1M — with web search)" },
    { id: "openrouter/auto", label: "OpenRouter Auto (auto-selects best model for your request)" },
];
export const aiProviderService = {
    /**
     * Every AI call uses the super user's saved provider.
     * Falls back to the caller only when no super user exists yet.
     */
    async isSuperUser(userId) {
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
        return user?.role === "super";
    },
    /**
     * The model an AI call should use. Only the super user may pick a model per
     * request; everyone else always gets the fixed model set in Settings.
     */
    async resolveModel(userId, requested, fixedModel) {
        if (requested && userId && await this.isSuperUser(userId))
            return requested;
        return fixedModel;
    },
    /**
     * Set the fixed model for the active (or given) provider. Super user only.
     */
    async setFixedModel(userId, model, provider) {
        const ownerId = await this.sharedProviderUserId(userId);
        const setting = await prisma.userAiSetting.findUnique({ where: { userId: ownerId } });
        if (!setting)
            throw new Error("Save an API key first, then choose the model.");
        const target = provider || setting.activeProvider;
        await prisma.userAiSetting.update({
            where: { userId: ownerId },
            data: target === "openai" ? { openaiDefaultModel: model } : { openrouterDefaultModel: model },
        });
        logger.info({ userId, provider: target, model }, "Fixed AI model updated");
    },
    async sharedProviderUserId(userId) {
        const main = await prisma.user.findFirst({
            where: { role: "super" },
            orderBy: { createdAt: "asc" },
            select: { id: true },
        });
        return main?.id ?? userId;
    },
    /**
     * Get the shared AI provider settings (with decrypted API key).
     * Falls back to server-level env vars if no setting exists.
     */
    async getUserProvider(userId) {
        const ownerId = await this.sharedProviderUserId(userId);
        const setting = await prisma.userAiSetting.findUnique({
            where: { userId: ownerId },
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
        // Use the active provider's key
        const activeProvider = setting.activeProvider;
        const apiKey = activeProvider === "openai"
            ? (setting.openaiApiKey ? decrypt(setting.openaiApiKey) : "")
            : (setting.openrouterApiKey ? decrypt(setting.openrouterApiKey) : "");
        if (!apiKey) {
            // Active provider has no key — try the other one
            if (activeProvider === "openai" && setting.openrouterApiKey) {
                return {
                    provider: "openrouter",
                    apiKey: decrypt(setting.openrouterApiKey),
                    defaultModel: setting.openrouterDefaultModel || PROVIDER_DEFAULTS["openrouter"].model,
                };
            }
            if (activeProvider === "openrouter" && setting.openaiApiKey) {
                return {
                    provider: "openai",
                    apiKey: decrypt(setting.openaiApiKey),
                    defaultModel: setting.openaiDefaultModel || PROVIDER_DEFAULTS["openai"].model,
                };
            }
            return null;
        }
        return {
            provider: activeProvider,
            apiKey,
            defaultModel: activeProvider === "openai"
                ? (setting.openaiDefaultModel || PROVIDER_DEFAULTS["openai"].model)
                : (setting.openrouterDefaultModel || PROVIDER_DEFAULTS["openrouter"].model),
        };
    },
    /**
     * Get the user's provider info WITHOUT the raw API key (for frontend display).
     * Returns BOTH providers' status so frontend can show both.
     */
    async getUserProviderSafe(userId) {
        const setting = await prisma.userAiSetting.findUnique({
            where: { userId },
        });
        if (!setting) {
            // Return empty state with server fallback info
            return {
                activeProvider: "openai",
                openai: {
                    hasApiKey: !!env.OPENAI_API_KEY,
                    apiKeyPreview: env.OPENAI_API_KEY
                        ? env.OPENAI_API_KEY.slice(0, 7) + "..." + env.OPENAI_API_KEY.slice(-4)
                        : "",
                    defaultModel: env.OPENAI_MODEL || "gpt-4o",
                },
                openrouter: {
                    hasApiKey: false,
                    apiKeyPreview: "",
                    defaultModel: "anthropic/claude-3.5-sonnet",
                },
            };
        }
        const openaiKey = setting.openaiApiKey ? decrypt(setting.openaiApiKey) : "";
        const openrouterKey = setting.openrouterApiKey ? decrypt(setting.openrouterApiKey) : "";
        return {
            activeProvider: setting.activeProvider,
            openai: {
                hasApiKey: !!openaiKey,
                apiKeyPreview: openaiKey ? openaiKey.slice(0, 7) + "..." + openaiKey.slice(-4) : "",
                defaultModel: setting.openaiDefaultModel || "gpt-4o",
            },
            openrouter: {
                hasApiKey: !!openrouterKey,
                apiKeyPreview: openrouterKey ? openrouterKey.slice(0, 7) + "..." + openrouterKey.slice(-4) : "",
                defaultModel: setting.openrouterDefaultModel || "anthropic/claude-3.5-sonnet",
            },
        };
    },
    /**
     * Save API key for a specific provider (does NOT switch active provider).
     * Both keys can be saved simultaneously.
     */
    async saveProviderKey(userId, data) {
        const defaults = PROVIDER_DEFAULTS[data.provider];
        const model = data.defaultModel || defaults.model;
        const encryptedKey = encrypt(data.apiKey);
        const existing = await prisma.userAiSetting.findUnique({ where: { userId } });
        if (data.provider === "openai") {
            await prisma.userAiSetting.upsert({
                where: { userId },
                update: {
                    openaiApiKey: encryptedKey,
                    openaiDefaultModel: model,
                },
                create: {
                    userId,
                    activeProvider: "openai",
                    openaiApiKey: encryptedKey,
                    openaiDefaultModel: model,
                },
            });
        }
        else {
            await prisma.userAiSetting.upsert({
                where: { userId },
                update: {
                    openrouterApiKey: encryptedKey,
                    openrouterDefaultModel: model,
                },
                create: {
                    userId,
                    activeProvider: "openrouter",
                    openrouterApiKey: encryptedKey,
                    openrouterDefaultModel: model,
                },
            });
        }
        logger.info({ userId, provider: data.provider }, "AI provider key saved");
    },
    /**
     * Switch the active provider (does NOT delete the other key).
     */
    async switchProvider(userId, provider) {
        // Verify the target provider has a key
        const setting = await prisma.userAiSetting.findUnique({ where: { userId } });
        if (!setting) {
            throw new Error("No AI provider settings found. Save an API key first.");
        }
        if (provider === "openai" && !setting.openaiApiKey) {
            throw new Error("OpenAI API key not saved. Please save your OpenAI key first.");
        }
        if (provider === "openrouter" && !setting.openrouterApiKey) {
            throw new Error("OpenRouter API key not saved. Please save your OpenRouter key first.");
        }
        await prisma.userAiSetting.update({
            where: { userId },
            data: { activeProvider: provider },
        });
        logger.info({ userId, provider }, "Active AI provider switched");
    },
    /**
     * Delete a specific provider's key (does NOT delete the other).
     */
    async deleteProviderKey(userId, provider) {
        if (provider === "openai") {
            await prisma.userAiSetting.updateMany({
                where: { userId },
                data: { openaiApiKey: null, openaiDefaultModel: null },
            });
        }
        else {
            await prisma.userAiSetting.updateMany({
                where: { userId },
                data: { openrouterApiKey: null, openrouterDefaultModel: null },
            });
        }
        logger.info({ userId, provider }, "AI provider key deleted");
    },
    /**
     * Delete ALL provider settings (both keys).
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
        const openaiTestModel = "gpt-5-nano"; // $0.05/$0.40 per 1M — cheapest OpenAI model, test costs ~$0.0001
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
                        body: JSON.stringify(buildChatRequestBody({
                            model: testModel,
                            messages: [
                                { role: "system", content: "You are a test assistant. Reply with exactly: API connection successful" },
                                { role: "user", content: "Say hello and confirm you are working." },
                            ],
                            maxTokens: 50,
                            stream: false,
                        })),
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
     * Merges the curated list with any new models discovered by the
     * cron sync job — so newly released models appear in the dropdowns
     * automatically without waiting for a curated list update.
     */
    async listModels(userId) {
        const config = await this.getUserProvider(userId);
        if (!config) {
            throw new Error("No AI provider configured. Go to Settings to add your API key.");
        }
        // Regular users can't choose a model; they only see the fixed one.
        if (!(await this.isSuperUser(userId))) {
            return [{ id: config.defaultModel, label: config.defaultModel }];
        }
        const curated = config.provider === "openrouter"
            ? CURATED_OPENROUTER_MODELS
            : CURATED_OPENAI_MODELS;
        // Get all discovered models for this provider from the database.
        // Filter out non-chat models (audio, image, realtime, transcribe, etc.)
        // — those can't be used for chat completions in the dropdowns.
        const discovered = await prisma.aiModel.findMany({
            where: {
                provider: config.provider,
                NOT: {
                    OR: [
                        { modelId: { contains: "realtime" } },
                        { modelId: { contains: "audio" } },
                        { modelId: { contains: "transcribe" } },
                        { modelId: { contains: "whisper" } },
                        { modelId: { contains: "tts" } },
                        { modelId: { contains: "image" } },
                        { modelId: { contains: "dall-e" } },
                        { modelId: { contains: "embedding" } },
                        { modelId: { contains: "search-preview" } },
                        { modelId: { contains: "search-api" } },
                        { modelId: { contains: "codex" } },
                        { modelId: { contains: "instruct" } },
                        { modelId: { contains: "diarize" } },
                        { modelId: { contains: "translate" } },
                        { modelId: { contains: "live" } },
                        { modelId: { contains: "deep-research" } },
                    ],
                },
            },
            orderBy: { discoveredAt: "desc" },
        });
        const curatedIds = new Set(curated.map(m => m.id));
        // Split discovered into: already-in-curated (skip) vs truly new
        const newDiscovered = discovered.filter(m => !curatedIds.has(m.modelId));
        // Sort new discovered models so newest/highest version appears first
        const discoveredWithScore = newDiscovered.map(m => ({
            model: m,
            score: getModelVersionScore(m.modelId),
        }));
        discoveredWithScore.sort((a, b) => b.score - a.score);
        const merged = [...curated];
        for (const { model: m } of discoveredWithScore) {
            const priceInfo = m.inputCostPer1M !== null && m.outputCostPer1M !== null
                ? ` ($${m.inputCostPer1M.toFixed(2)}/$${m.outputCostPer1M.toFixed(2)} per 1M)`
                : m.isFree ? " (FREE)" : "";
            const ctxInfo = m.contextLength ? `, ${Math.round(m.contextLength / 1000)}K ctx` : "";
            const name = m.modelName && m.modelName !== m.modelId ? `${m.modelName} — ` : "";
            merged.push({
                id: m.modelId,
                label: `${name}${m.modelId}${priceInfo}${ctxInfo}`,
            });
        }
        // The fixed model goes first so the super user's picker defaults to it.
        const fixedIndex = merged.findIndex((m) => m.id === config.defaultModel);
        const fixed = fixedIndex >= 0 ? merged.splice(fixedIndex, 1)[0] : { id: config.defaultModel };
        return [{ ...fixed, label: `${fixed.label || fixed.id} (fixed for all users)` }, ...merged];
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
    /* ════════════════════════════════════════════════════════════════════════
     *  Model Sync — fetch models from OpenAI / OpenRouter APIs and save new
     *  ones to the AiModel table. Called by the cron job every hour and by
     *  the manual refresh button.
     * ════════════════════════════════════════════════════════════════════════ */
    /**
     * Fetch all models from OpenAI's /v1/models endpoint.
     * Uses the server-level OPENAI_API_KEY (cron runs without a user context).
     */
    async fetchOpenaiModels() {
        if (!env.OPENAI_API_KEY)
            return [];
        const res = await fetch("https://api.openai.com/v1/models", {
            headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
            signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) {
            logger.error({ status: res.status }, "OpenAI models fetch failed");
            return [];
        }
        const data = (await res.json());
        // OpenAI's /models endpoint doesn't return pricing, so we leave costs null.
        // We only keep chat models (skip embedding, tts, whisper, dall-e, etc.)
        const chatModelPatterns = /^(gpt-|o[134]-|chatgpt-)/i;
        return (data.data ?? [])
            .filter(m => chatModelPatterns.test(m.id))
            .map(m => ({
            modelId: m.id,
            modelName: m.id,
            contextLength: null,
            inputCostPer1M: null,
            outputCostPer1M: null,
            isFree: false,
        }));
    },
    /**
     * Fetch all models from OpenRouter's /v1/models endpoint.
     * OpenRouter returns pricing and context length in the response.
     * No API key required for the models list endpoint.
     */
    async fetchOpenrouterModels() {
        const res = await fetch("https://openrouter.ai/api/v1/models", {
            headers: {
                "HTTP-Referer": env.APP_URL,
                "X-Title": env.APP_NAME,
            },
            signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) {
            logger.error({ status: res.status }, "OpenRouter models fetch failed");
            return [];
        }
        const data = (await res.json());
        return (data.data ?? []).map(m => {
            const promptCost = m.pricing?.prompt ? parseFloat(m.pricing.prompt) : null;
            const completionCost = m.pricing?.completion ? parseFloat(m.pricing.completion) : null;
            // OpenRouter returns costs per token — convert to per 1M tokens
            const inputPer1M = promptCost !== null ? promptCost * 1_000_000 : null;
            const outputPer1M = completionCost !== null ? completionCost * 1_000_000 : null;
            const isFree = (inputPer1M === 0 && outputPer1M === 0) || m.id.includes(":free");
            return {
                modelId: m.id,
                modelName: m.name ?? m.id,
                contextLength: m.context_length ?? null,
                inputCostPer1M: inputPer1M,
                outputCostPer1M: outputPer1M,
                isFree,
            };
        });
    },
    /**
     * Sync models from both providers into the AiModel table.
     * Only inserts NEW models that don't already exist. Updates lastSeenAt
     * for existing models. Returns a summary of what was inserted.
     */
    async syncModels() {
        const [openaiModels, openrouterModels] = await Promise.all([
            this.fetchOpenaiModels(),
            this.fetchOpenrouterModels(),
        ]);
        const newModels = [];
        // ─── Process OpenAI models ───
        let openaiNew = 0;
        for (const m of openaiModels) {
            const existing = await prisma.aiModel.findUnique({
                where: { provider_modelId: { provider: "openai", modelId: m.modelId } },
            });
            if (existing) {
                // Update lastSeenAt
                await prisma.aiModel.update({
                    where: { id: existing.id },
                    data: { lastSeenAt: new Date() },
                });
            }
            else {
                const created = await prisma.aiModel.create({
                    data: {
                        provider: "openai",
                        modelId: m.modelId,
                        modelName: m.modelName,
                        contextLength: m.contextLength,
                        inputCostPer1M: m.inputCostPer1M,
                        outputCostPer1M: m.outputCostPer1M,
                        isFree: m.isFree,
                    },
                });
                openaiNew++;
                newModels.push({
                    provider: "openai",
                    modelId: created.modelId,
                    modelName: created.modelName,
                    inputCostPer1M: created.inputCostPer1M,
                    outputCostPer1M: created.outputCostPer1M,
                    isFree: created.isFree,
                    discoveredAt: created.discoveredAt,
                });
            }
        }
        // ─── Process OpenRouter models ───
        let openrouterNew = 0;
        for (const m of openrouterModels) {
            const existing = await prisma.aiModel.findUnique({
                where: { provider_modelId: { provider: "openrouter", modelId: m.modelId } },
            });
            if (existing) {
                await prisma.aiModel.update({
                    where: { id: existing.id },
                    data: {
                        lastSeenAt: new Date(),
                        // Update pricing if it changed
                        inputCostPer1M: m.inputCostPer1M,
                        outputCostPer1M: m.outputCostPer1M,
                        isFree: m.isFree,
                    },
                });
            }
            else {
                const created = await prisma.aiModel.create({
                    data: {
                        provider: "openrouter",
                        modelId: m.modelId,
                        modelName: m.modelName,
                        contextLength: m.contextLength,
                        inputCostPer1M: m.inputCostPer1M,
                        outputCostPer1M: m.outputCostPer1M,
                        isFree: m.isFree,
                    },
                });
                openrouterNew++;
                newModels.push({
                    provider: "openrouter",
                    modelId: created.modelId,
                    modelName: created.modelName,
                    inputCostPer1M: created.inputCostPer1M,
                    outputCostPer1M: created.outputCostPer1M,
                    isFree: created.isFree,
                    discoveredAt: created.discoveredAt,
                });
            }
        }
        logger.info({ openai: { total: openaiModels.length, new: openaiNew }, openrouter: { total: openrouterModels.length, new: openrouterNew } }, "Model sync completed");
        return {
            openai: { total: openaiModels.length, new: openaiNew },
            openrouter: { total: openrouterModels.length, new: openrouterNew },
            newModels,
        };
    },
    /**
     * List all discovered models from the database, newest first.
     */
    async listDiscoveredModels(filters) {
        const where = {};
        if (filters?.provider)
            where.provider = filters.provider;
        const models = await prisma.aiModel.findMany({
            where,
            orderBy: { discoveredAt: "desc" },
            take: filters?.limit ?? 200,
        });
        return models;
    },
    /**
     * Get models discovered in the last 7 days (for the "new models" view).
     */
    async getRecentModels(days = 7) {
        const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
        return prisma.aiModel.findMany({
            where: { discoveredAt: { gte: cutoff } },
            orderBy: { discoveredAt: "desc" },
            take: 100,
        });
    },
    /**
     * Get the user's OpenAI API key specifically (regardless of which provider is active).
     * Used by features that only work with OpenAI (e.g. image generation).
     * Falls back to the server-level OPENAI_API_KEY if the user has no OpenAI key saved.
     * Returns null if neither is available.
     */
    async getOpenAiApiKey(userId) {
        const ownerId = await this.sharedProviderUserId(userId);
        const setting = await prisma.userAiSetting.findUnique({
            where: { userId: ownerId },
        });
        if (setting?.openaiApiKey) {
            try {
                return decrypt(setting.openaiApiKey);
            }
            catch {
                // fall through to server key
            }
        }
        return env.OPENAI_API_KEY || null;
    },
};
//# sourceMappingURL=ai-provider.service.js.map