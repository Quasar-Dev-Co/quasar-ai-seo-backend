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
  OPENAI_MODEL: z.string().default("gpt-4o"),
  OPENAI_SUMMARY_MODEL: z.string().default("gpt-4o-mini"),
  OPENAI_IMAGE_MODEL: z.string().default("gpt-image-2"),
  OPENAI_IMAGE_QUALITY: z.enum(["low", "medium", "high"]).default("medium"),
  DATAFORSEO_LOGIN: z.string().optional(),
  DATAFORSEO_PASSWORD: z.string().optional(),
  DATAFORSEO_BASE_URL: z.string().url().default("https://api.dataforseo.com"),
  /** Free key for Google PageSpeed Insights: website speed in the client portal. */
  GOOGLE_PAGESPEED_API_KEY: z.string().optional(),
  CRAWLER_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  CRAWLER_USER_AGENT: z.string().default("QuasarAISEO Audit Bot/1.0"),
  CRAWLER_MAX_PAGES: z.coerce.number().int().positive().default(500),
  CRAWLER_MAX_DEPTH: z.coerce.number().int().positive().default(5),
  JWT_SECRET: z.string().min(16).default("dev-secret-change-in-production"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  BCRYPT_ROUNDS: z.coerce.number().int().positive().default(12),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().url().default("http://localhost:8080/api/google/callback"),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(900000),
  AI_MAX_ITERATIONS: z.coerce.number().int().positive().default(50),
  AI_MAX_TOKENS: z.coerce.number().int().positive().default(16384),
  STORAGE_DIR: z.string().default("./storage"),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  AWS_REGION: z.string().default("us-east-1"),
  AWS_S3_BUCKET: z.string().optional(),
  // Our own S3-compatible storage on the VPS (e.g. http://127.0.0.1:3900). Empty = AWS S3.
  S3_ENDPOINT: z.string().optional(),
  S3_FORCE_PATH_STYLE: z.string().default("true").transform((value) => value !== "false"),
  AWS_S3_IMAGES_PREFIX: z.string().default("generated-images/"),
  AWS_S3_LOGOS_PREFIX: z.string().default("branding-logos/"),
  SERPAPI_KEY: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  // Email (SMTP) for password reset and transactional emails
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  // Only "true", "1" or "yes" mean a direct TLS connection (port 465). z.coerce.boolean() turned the text "false" into true.
  SMTP_SECURE: z.preprocess(
    (value) => (typeof value === "string" ? ["true", "1", "yes"].includes(value.trim().toLowerCase()) : value),
    z.boolean().default(false),
  ),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  SMTP_FROM_EMAIL: z.string().optional(),
  SMTP_FROM_NAME: z.string().optional(),
});

export const env = envSchema.parse(process.env);
