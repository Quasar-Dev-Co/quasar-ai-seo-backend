import { Router } from "express";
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
cronRouter.get("/sync-models", async (request, response) => {
    // ─── Auth: check secret ───
    const authHeader = request.headers.authorization;
    const querySecret = request.query.secret;
    const providedSecret = authHeader?.replace("Bearer ", "") || querySecret;
    // Use CRON_SECRET if set, otherwise fall back to JWT_SECRET
    const expectedSecret = (env.CRON_SECRET || env.JWT_SECRET).trim();
    if (!providedSecret || providedSecret.trim() !== expectedSecret) {
        response.status(401).json({ message: "Unauthorized: invalid cron secret." });
        return;
    }
    try {
        logger.info("Cron: starting model sync");
        const result = await aiProviderService.syncModels();
        logger.info({ openai: result.openai, openrouter: result.openrouter, newCount: result.newModels.length }, "Cron: model sync completed");
        response.json({
            success: true,
            ...result,
        });
    }
    catch (error) {
        logger.error({ error }, "Cron: model sync failed");
        response.status(500).json({
            success: false,
            message: error instanceof Error ? error.message : "Sync failed.",
        });
    }
});
//# sourceMappingURL=cron.routes.js.map