import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireSuperUser } from "../auth/auth.middleware.js";
import { aiProviderService } from "./ai-provider.service.js";
export const aiProviderRouter = Router();
aiProviderRouter.use(requireAuth);
const saveKeySchema = z.object({
    provider: z.enum(["openai", "openrouter"]),
    apiKey: z.string().min(1, "API key is required"),
    defaultModel: z.string().optional(),
});
const switchSchema = z.object({
    provider: z.enum(["openai", "openrouter"]),
});
// GET /api/ai-provider — get current user's provider settings (safe, no raw keys)
// Returns BOTH providers' status + which one is active
aiProviderRouter.get("/", requireSuperUser, async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const settings = await aiProviderService.getUserProviderSafe(request.user.sub);
        response.json({ settings });
    }
    catch (error) {
        response.status(500).json({
            message: error instanceof Error ? error.message : "Failed to fetch AI provider settings.",
        });
    }
});
// POST /api/ai-provider/save-key — save API key for a specific provider
// Both OpenAI and OpenRouter keys can be saved at the same time
aiProviderRouter.post("/save-key", requireSuperUser, async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const data = saveKeySchema.parse(request.body);
        await aiProviderService.saveProviderKey(request.user.sub, data);
        response.json({
            success: true,
            message: `${data.provider === "openai" ? "OpenAI" : "OpenRouter"} API key saved successfully.`,
        });
    }
    catch (error) {
        if (error instanceof z.ZodError) {
            response.status(400).json({ message: "Validation failed.", issues: error.flatten() });
            return;
        }
        response.status(500).json({
            message: error instanceof Error ? error.message : "Failed to save API key.",
        });
    }
});
// POST /api/ai-provider/switch — switch active provider (keeps both keys)
aiProviderRouter.post("/switch", requireSuperUser, async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const { provider } = switchSchema.parse(request.body);
        await aiProviderService.switchProvider(request.user.sub, provider);
        response.json({
            success: true,
            message: `Switched to ${provider === "openai" ? "OpenAI" : "OpenRouter"}.`,
        });
    }
    catch (error) {
        if (error instanceof z.ZodError) {
            response.status(400).json({ message: "Validation failed.", issues: error.flatten() });
            return;
        }
        response.status(400).json({
            message: error instanceof Error ? error.message : "Failed to switch provider.",
        });
    }
});
// DELETE /api/ai-provider/key/:provider — remove a specific provider's key
aiProviderRouter.delete("/key/:provider", requireSuperUser, async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const provider = request.params.provider;
        if (provider !== "openai" && provider !== "openrouter") {
            response.status(400).json({ message: "Invalid provider." });
            return;
        }
        await aiProviderService.deleteProviderKey(request.user.sub, provider);
        response.json({
            success: true,
            message: `${provider === "openai" ? "OpenAI" : "OpenRouter"} API key removed.`,
        });
    }
    catch {
        response.status(500).json({ message: "Failed to remove API key." });
    }
});
// DELETE /api/ai-provider — remove ALL provider settings
aiProviderRouter.delete("/", requireSuperUser, async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        await aiProviderService.deleteUserProvider(request.user.sub);
        response.json({ success: true, message: "All AI provider settings removed." });
    }
    catch {
        response.status(500).json({ message: "Failed to remove AI provider settings." });
    }
});
// POST /api/ai-provider/test — test an API key without saving
aiProviderRouter.post("/test", requireSuperUser, async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const { provider, apiKey } = saveKeySchema.pick({ provider: true, apiKey: true }).parse(request.body);
        const result = await aiProviderService.testProvider(provider, apiKey);
        response.json(result);
    }
    catch (error) {
        if (error instanceof z.ZodError) {
            response.status(400).json({ message: "Validation failed.", issues: error.flatten() });
            return;
        }
        response.status(500).json({ message: "Test failed." });
    }
});
// POST /api/ai-provider/fixed-model — the model every non-super user runs on
const fixedModelSchema = z.object({
    model: z.string().min(1, "Choose a model."),
    provider: z.enum(["openai", "openrouter"]).optional(),
});
aiProviderRouter.post("/fixed-model", requireSuperUser, async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const { model, provider } = fixedModelSchema.parse(request.body);
        await aiProviderService.setFixedModel(request.user.sub, model, provider);
        response.json({ success: true, message: `Everyone will now use ${model}.` });
    }
    catch (error) {
        response.status(400).json({
            message: error instanceof Error ? error.message : "Failed to set the model.",
        });
    }
});
// GET /api/ai-provider/models — list models from the user's active provider
aiProviderRouter.get("/models", async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const models = await aiProviderService.listModels(request.user.sub);
        response.json({ models });
    }
    catch (error) {
        response.status(500).json({
            message: error instanceof Error ? error.message : "Failed to fetch models.",
        });
    }
});
// GET /api/ai-provider/discovered-models — list all models discovered by the sync job
aiProviderRouter.get("/discovered-models", async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const provider = request.query.provider;
        const onlyNew = request.query.onlyNew === "true";
        const days = request.query.days ? parseInt(request.query.days, 10) : undefined;
        if (onlyNew && days) {
            const models = await aiProviderService.getRecentModels(days);
            response.json({ models });
        }
        else {
            const models = await aiProviderService.listDiscoveredModels({
                provider,
                limit: 200,
            });
            response.json({ models });
        }
    }
    catch (error) {
        response.status(500).json({
            message: error instanceof Error ? error.message : "Failed to fetch discovered models.",
        });
    }
});
// POST /api/ai-provider/sync-models — manually trigger a model sync (refresh button)
aiProviderRouter.post("/sync-models", requireSuperUser, async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const result = await aiProviderService.syncModels();
        response.json(result);
    }
    catch (error) {
        response.status(500).json({
            message: error instanceof Error ? error.message : "Model sync failed.",
        });
    }
});
//# sourceMappingURL=ai-provider.routes.js.map