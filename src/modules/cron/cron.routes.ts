import { Router, type Request, type Response } from "express";
import { env } from "../../config/env.js";
import { aiProviderService } from "../ai-provider/ai-provider.service.js";
import { logger } from "../../config/logger.js";

export const cronRouter = Router();

/**
 * GET /api/cron/sync-models
 *
 * Called by Vercel Cron (or any external scheduler) every hour.
 * Protected by a secret token in the Authorization header or ?secret= query param.
 *
 * Fetches the latest models from OpenAI and OpenRouter APIs and saves
 * any new models to the AiModel table.
 */
cronRouter.get("/sync-models", async (request: Request, response: Response) => {
  // ─── Auth: check secret ───
  const authHeader = request.headers.authorization;
  const querySecret = request.query.secret as string | undefined;
  const providedSecret = authHeader?.replace("Bearer ", "") || querySecret;

  // Use JWT_SECRET as the cron secret if no dedicated CRON_SECRET is set
  const expectedSecret = (process.env.CRON_SECRET || env.JWT_SECRET).trim();

  if (!providedSecret || providedSecret.trim() !== expectedSecret) {
    response.status(401).json({ message: "Unauthorized: invalid cron secret." });
    return;
  }

  try {
    logger.info("Cron: starting model sync");
    const result = await aiProviderService.syncModels();
    logger.info(
      { openai: result.openai, openrouter: result.openrouter, newCount: result.newModels.length },
      "Cron: model sync completed",
    );
    response.json({
      success: true,
      ...result,
    });
  } catch (error) {
    logger.error({ error }, "Cron: model sync failed");
    response.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : "Sync failed.",
    });
  }
});
