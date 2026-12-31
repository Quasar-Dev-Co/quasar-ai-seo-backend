import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

import cors from "cors";
import express from "express";
import helmet from "helmet";
import { ZodError } from "zod";

import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { AuthError } from "./modules/auth/auth.service.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { agentRouter } from "./modules/agent/agent.routes.js";
import { googleRouter } from "./modules/google/google.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { securityRouter } from "./modules/security/security.routes.js";
import { taskRouter } from "./modules/tasks/task.routes.js";
import { wordpressRouter } from "./modules/wordpress/wordpress.routes.js";
import { brandingRouter } from "./modules/branding/branding.routes.js";
import { aiProviderRouter } from "./modules/ai-provider/ai-provider.routes.js";
import { keywordResearchRouter } from "./modules/keyword-research/keyword-research.routes.js";
import { keywordMcpRouter } from "./modules/keyword-research/keyword-mcp.routes.js";
import { mcpConnectionsRouter } from "./modules/mcp-connections/mcp-connections.routes.js";
import { webBuilderRouter } from "./modules/web-builder/web-builder.routes.js";
import { cronRouter } from "./modules/cron/cron.routes.js";
import { workspaceRouter } from "./modules/workspace/workspace.routes.js";
import { costsRouter } from "./modules/costs/costs.routes.js";
import { insightsRouter } from "./modules/insights/insights.routes.js";
import { adminMcpRouter, mcpServerRouter } from "./modules/admin-mcp/admin-mcp.routes.js";
import { externalMcpRouter } from "./modules/external-mcp/external-mcp.routes.js";
import { oauthPublicRouter } from "./modules/external-mcp/oauth.js";
import { clientApprovalsRouter } from "./modules/portal/portal.approvals.js";
import { enquiriesRouter } from "./modules/portal/portal.enquiries.js";
import { clientMessagesRouter } from "./modules/portal/portal.inbox.js";
import { greetingsRouter } from "./modules/portal/portal.greetings.js";
import { clientLinksRouter } from "./modules/portal/portal.links.js";
import { portalRouter } from "./modules/portal/portal.routes.js";
import { featureForPath, runWithUsageContext } from "./lib/ai-usage.js";

const require = createRequire(import.meta.url);
const pinoHttp = require("pino-http") as typeof import("pino-http").default;

const allowedOrigins = [
  env.FRONTEND_URL,
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "https://seo.teamcmp.cloud",
  "https://seo.quasarasoft.com",
  "https://api.seo.quasarasoft.com",
].filter(Boolean);

export function createApp() {
  const app = express();

  app.use(helmet({
    crossOriginResourcePolicy: false,
    crossOriginEmbedderPolicy: false,
  }));

  // MCP server for outside AI apps. It is mounted before the site's CORS rule
  // because it is authenticated by an access key, not cookies, so any origin
  // may call it; and before the request logger because apps that only take a
  // URL put the key in ?key=, which must not be logged.
  app.use("/mcp", cors({ exposedHeaders: ["WWW-Authenticate"] }), express.json({ limit: "1mb" }), mcpServerRouter);
  // Sign-in for those apps (OAuth): /.well-known/… and /oauth/…, open to any origin like /mcp.
  app.use(oauthPublicRouter);

  // Client portal: its own website, logins and tables (see src/modules/portal).
  app.use("/api/portal", portalRouter);

  app.use(
    cors({
      origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error("Not allowed by CORS"));
        }
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "50mb" }));

  // Serve generated images statically
  const imagesDir = path.resolve(env.STORAGE_DIR, "generated-images");
  if (!fs.existsSync(imagesDir)) {
    fs.mkdirSync(imagesDir, { recursive: true });
  }
  app.use("/uploads", express.static(imagesDir, { maxAge: "7d" }));

  app.use(
    pinoHttp({
      logger,
    }),
  );

  // Tag every request so API costs it causes are attributed to its user and feature.
  app.use((request, _response, next) => {
    runWithUsageContext({ req: request, feature: featureForPath(request.path) }, next);
  });

  app.get("/", (_request, response) => {
    response.json({
      name: env.APP_NAME,
      status: "ready",
      docs: {
        health: "/health",
        auth: "/api/auth",
        agent: "/api/agent",
        ai_provider: "/api/ai-provider",
        keyword_research: "/api/keyword-research",
      },
    });
  });

  app.use("/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/agent", agentRouter);
  app.use("/api/google", googleRouter);
  app.use("/api/security", securityRouter);
  app.use("/api/tasks", taskRouter);
  app.use("/api/wordpress", wordpressRouter);
  app.use("/api/branding", brandingRouter);
  app.use("/api/ai-provider", aiProviderRouter);
  app.use("/api/keyword-research", keywordResearchRouter);
  app.use("/api/keyword-mcp", keywordMcpRouter);
  app.use("/api/mcp-connections", mcpConnectionsRouter);
  app.use("/api/web-builder", webBuilderRouter);
  app.use("/api/cron", cronRouter);
  app.use("/api/workspace", workspaceRouter);
  app.use("/api/costs", costsRouter);
  app.use("/api/insights", insightsRouter);
  app.use("/api/admin-mcp", adminMcpRouter);
  app.use("/api/external-mcp", externalMcpRouter);
  app.use("/api/client-links/greetings", greetingsRouter);
  app.use("/api/client-links", clientLinksRouter);
  app.use("/api/enquiries", enquiriesRouter);
  app.use("/api/client-messages", clientMessagesRouter);
  app.use("/api/client-approvals", clientApprovalsRouter);

  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    if (error instanceof AuthError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }

    if (error instanceof ZodError) {
      const firstIssue = error.issues[0];
      const message = firstIssue?.message ?? "Validation failed.";
      response.status(400).json({
        message,
        issues: error.flatten(),
      });
      return;
    }

    logger.error({ error }, "Unhandled application error");

    response.status(500).json({
      message: "Internal server error.",
    });
  });

  return app;
}
