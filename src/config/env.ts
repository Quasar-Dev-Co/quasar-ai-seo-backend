import { config } from "dotenv";
import { z } from "zod";

config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8080),
  APP_NAME: z.string().default("Quasar AI SEO Backend"),
  APP_URL: z.string().url().default("http://localhost:8080"),
  FRONTEND_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1).default("postgresql://postgres:postgres@localhost:5432/quasar_ai_seo"),
  REDIS_URL: z.string().min(1).default("redis://127.0.0.1:6379"),
  OPENAI_API_KEY: z.string().optional(),
  DATAFORSEO_LOGIN: z.string().optional(),
  DATAFORSEO_PASSWORD: z.string().optional(),
  PAGESPEED_API_KEY: z.string().optional(),
});

export const env = envSchema.parse(process.env);
