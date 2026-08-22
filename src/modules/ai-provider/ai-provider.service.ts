import crypto from "node:crypto";

import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { logger } from "../../config/logger.js";

const ENCRYPTION_KEY = env.JWT_SECRET.padEnd(32, "0").slice(0, 32);
const IV_LENGTH = 16;

function encrypt(text: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv("aes-256-cbc", Buffer.from(ENCRYPTION_KEY), iv);
  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  return iv.toString("hex") + ":" + encrypted;
}

function decrypt(encrypted: string): string {
  const parts = encrypted.split(":");
  if (parts.length !== 2) return "";
  const iv = Buffer.from(parts[0], "hex");
  const encryptedText = Buffer.from(parts[1], "hex");
  const decipher = crypto.createDecipheriv("aes-256-cbc", Buffer.from(ENCRYPTION_KEY), iv);
  let decrypted = decipher.update(encryptedText);
  decrypted = Buffer.concat([decrypted, decipher.final()]);
  return decrypted.toString("utf8");
}

export interface AiProviderConfig {
  provider: "openai" | "openrouter";
  apiKey: string;
  defaultModel: string;
}

const PROVIDER_DEFAULTS: Record<string, { model: string; url: string; label: string }> = {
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

export const aiProviderService = {
  /**
   * Get the user's saved AI provider settings (with decrypted API key).
   * Falls back to server-level env vars if no per-user setting exists.
   */
  async getUserProvider(userId: string): Promise<AiProviderConfig | null> {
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
      provider: setting.provider as "openai" | "openrouter",
      apiKey: decrypt(setting.apiKey),
      defaultModel: setting.defaultModel,
    };
  },

  /**
   * Get the user's provider info WITHOUT the raw API key (for frontend display).
   */
  async getUserProviderSafe(userId: string): Promise<{
    provider: string;
    defaultModel: string;
    hasApiKey: boolean;
    apiKeyPreview: string;
  } | null> {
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
  async saveUserProvider(userId: string, data: {
    provider: "openai" | "openrouter";
    apiKey: string;
    defaultModel?: string;
  }): Promise<void> {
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
  async deleteUserProvider(userId: string): Promise<void> {
    await prisma.userAiSetting.deleteMany({
      where: { userId },
    });
  },

  /**
   * Test the API key by making a simple request to the provider.
   */
  async testProvider(provider: "openai" | "openrouter", apiKey: string): Promise<{
    success: boolean;
    message: string;
    modelCount?: number;
  }> {
    const config = PROVIDER_DEFAULTS[provider];

    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
      };

      if (provider === "openrouter") {
        headers["HTTP-Referer"] = env.APP_URL;
        headers["X-Title"] = env.APP_NAME;
      }

      const response = await fetch(`${config.url}/models`, {
        headers,
        signal: AbortSignal.timeout(15000),
      });

      if (!response.ok) {
        const text = await response.text();
        return {
          success: false,
          message: `API returned ${response.status}: ${text.slice(0, 200)}`,
        };
      }

      const data = (await response.json()) as { data?: Array<{ id: string }> };
      const modelCount = data.data?.length || 0;

      return {
        success: true,
        message: `Connected successfully. ${modelCount} models available.`,
        modelCount,
      };
    } catch (error) {
      return {
        success: false,
        message: error instanceof Error ? error.message : "Connection failed",
      };
    }
  },

  /**
   * List available models from the user's configured provider.
   */
  async listModels(userId: string): Promise<Array<{ id: string; label?: string }>> {
    const config = await this.getUserProvider(userId);
    if (!config) {
      throw new Error("No AI provider configured. Go to Settings to add your API key.");
    }

    const providerConfig = PROVIDER_DEFAULTS[config.provider];
    const headers: Record<string, string> = {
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

    const data = (await response.json()) as { data: Array<{ id: string; name?: string }> };
    return data.data.map((m) => ({
      id: m.id,
      label: m.name || m.id,
    }));
  },

  /**
   * Get the API URL for a provider.
   */
  getProviderUrl(provider: "openai" | "openrouter"): string {
    return PROVIDER_DEFAULTS[provider].url;
  },

  /**
   * Get the default model for a provider.
   */
  getProviderDefaultModel(provider: "openai" | "openrouter"): string {
    return PROVIDER_DEFAULTS[provider].model;
  },
};
