import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth/auth.middleware.js";
import { aiProviderService } from "./ai-provider.service.js";
export const aiProviderRouter = Router();
aiProviderRouter.use(requireAuth);
const saveSchema = z.object({
    provider: z.enum(["openai", "openrouter"]),
    apiKey: z.string().min(1, "API key is required"),
    defaultModel: z.string().optional(),
});
// GET /api/ai-provider — get current user's provider settings (safe, no raw key)
aiProviderRouter.get("/", async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const settings = await aiProviderService.getUserProviderSafe(request.user.sub);
        response.json({ settings });
    }
    catch (error) {
        response.status(500).json({ message: "Failed to fetch AI provider settings." });
    }
});
// POST /api/ai-provider — save/update provider settings
aiProviderRouter.post("/", async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const data = saveSchema.parse(request.body);
        await aiProviderService.saveUserProvider(request.user.sub, data);
        response.json({ success: true, message: "AI provider settings saved." });
    }
    catch (error) {
        if (error instanceof z.ZodError) {
            response.status(400).json({ message: "Validation failed.", issues: error.flatten() });
            return;
        }
        response.status(500).json({ message: "Failed to save AI provider settings." });
    }
});
// DELETE /api/ai-provider — remove provider settings
aiProviderRouter.delete("/", async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        await aiProviderService.deleteUserProvider(request.user.sub);
        response.json({ success: true, message: "AI provider settings removed." });
    }
    catch {
        response.status(500).json({ message: "Failed to remove AI provider settings." });
    }
});
// POST /api/ai-provider/test — test an API key without saving
aiProviderRouter.post("/test", async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const { provider, apiKey } = saveSchema.pick({ provider: true, apiKey: true }).parse(request.body);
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
// GET /api/ai-provider/models — list models from the user's configured provider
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
//# sourceMappingURL=ai-provider.routes.js.map