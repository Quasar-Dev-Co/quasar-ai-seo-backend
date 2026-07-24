import { createRequire } from "node:module";

import cors from "cors";
import express from "express";
import helmet from "helmet";
import { ZodError } from "zod";

import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { auditRouter } from "./modules/audits/audit.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { googleRouter } from "./modules/google/google.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { securityRouter } from "./modules/security/security.routes.js";
import { taskRouter } from "./modules/tasks/task.routes.js";

const require = createRequire(import.meta.url);
const pinoHttp = require("pino-http") as typeof import("pino-http").default;

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "2mb" }));
  app.use(
    pinoHttp({
      logger,
    }),
  );

  app.get("/", (_request, response) => {
    response.json({
      name: env.APP_NAME,
      status: "ready",
      docs: {
        health: "/health",
        auth: "/api/auth",
        audits: "/api/audits",
      },
    });
  });

  app.use("/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/audits", auditRouter);
  app.use("/api/google", googleRouter);
  app.use("/api/security", securityRouter);
  app.use("/api/tasks", taskRouter);

  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    if (error instanceof ZodError) {
      response.status(400).json({
        message: "Validation failed.",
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
