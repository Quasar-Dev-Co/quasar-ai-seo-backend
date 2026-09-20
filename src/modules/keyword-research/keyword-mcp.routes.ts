import { Router, Request, Response } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { keywordMcpService } from "./keyword-mcp.service.js";
import { aiProviderService } from "../ai-provider/ai-provider.service.js";
import fs from "fs";

export const keywordMcpRouter = Router();

// List available models for the user's configured provider
keywordMcpRouter.get("/models", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const models = await aiProviderService.listModels(request.user.sub);
    response.json({ models });
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Failed to list models" });
  }
});

// Get or create session
keywordMcpRouter.get("/session", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const session = await keywordMcpService.getOrCreateSession(request.user.sub);
    response.json({ session });
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Failed to get session" });
  }
});

// List all sessions
keywordMcpRouter.get("/sessions", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const sessions = await keywordMcpService.listSessions(request.user.sub);
    response.json({ sessions });
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Failed to list sessions" });
  }
});

// Create new session
keywordMcpRouter.post("/session", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const { websiteName, websiteUrl, websiteLogoUrl, additionalInstructions, mcpConnectionId } = request.body || {};
    const session = await keywordMcpService.createNewSession(request.user.sub, {
      websiteName,
      websiteUrl,
      websiteLogoUrl,
      additionalInstructions,
      mcpConnectionId,
    });
    response.json({ session });
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Failed to create session" });
  }
});

// Update session metadata (website info, additional instructions, mcp server)
const handleSessionUpdate = async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const { websiteName, websiteUrl, websiteLogoUrl, additionalInstructions, mcpConnectionId } = request.body || {};
    const session = await keywordMcpService.updateSession(request.user.sub, String(request.params.sessionId), {
      websiteName,
      websiteUrl,
      websiteLogoUrl,
      additionalInstructions,
      mcpConnectionId,
    });
    response.json({ session });
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Failed to update session" });
  }
};

keywordMcpRouter.patch("/session/:sessionId", requireAuth, handleSessionUpdate);
keywordMcpRouter.post("/session/:sessionId/settings", requireAuth, handleSessionUpdate);
keywordMcpRouter.post("/session/:sessionId", requireAuth, handleSessionUpdate);

// Get specific session
keywordMcpRouter.get("/session/:sessionId", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const session = await keywordMcpService.getSession(request.user.sub, String(request.params.sessionId));
    if (!session) { response.status(404).json({ message: "Session not found" }); return; }
    response.json({ session });
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Failed to get session" });
  }
});

// Send message to agent
keywordMcpRouter.post("/chat", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const {
    sessionId, message, model, mode,
    websiteName, websiteUrl, websiteLogoUrl, additionalInstructions, mcpConnectionId,
  } = request.body as {
    sessionId?: string; message?: string; model?: string; mode?: string;
    websiteName?: string; websiteUrl?: string; websiteLogoUrl?: string;
    additionalInstructions?: string; mcpConnectionId?: string;
  };
  if (!message || typeof message !== "string") {
    response.status(400).json({ message: "Message is required" });
    return;
  }
  try {
    // Get or create session
    let sid = sessionId;
    if (!sid) {
      const session = await keywordMcpService.getOrCreateSession(request.user.sub);
      sid = session.id;
    }
    const result = await keywordMcpService.sendMessage(request.user.sub, sid!, message, model, mode, {
      websiteName,
      websiteUrl,
      websiteLogoUrl,
      additionalInstructions,
      mcpConnectionId,
    });
    response.json(result);
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Failed to send message" });
  }
});

// Clear session
keywordMcpRouter.delete("/session/:sessionId", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    await keywordMcpService.clearSession(request.user.sub, String(request.params.sessionId));
    response.json({ success: true });
  } catch {
    response.status(500).json({ message: "Failed to clear session" });
  }
});

// Download generated file
keywordMcpRouter.get("/files/:fileId", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const fileId = String(request.params.fileId);
    const file = await keywordMcpService.getGeneratedFile(request.user.sub, fileId);
    if (!file) { response.status(404).json({ message: "File not found" }); return; }
    if (!fs.existsSync(file.filePath)) { response.status(404).json({ message: "File no longer exists" }); return; }
    response.setHeader("Content-Type", file.mimeType);
    response.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
    fs.createReadStream(file.filePath).pipe(response);
  } catch {
    response.status(500).json({ message: "Failed to download file" });
  }
});

// Save a pending post brief (used by MCP send_to_post_create)
keywordMcpRouter.post("/pending-post-briefs", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { contentFileId, prompt, title, keyword } = request.body as { contentFileId?: string; prompt?: string; title?: string; keyword?: string };
  if (!prompt || typeof prompt !== "string") {
    response.status(400).json({ message: "prompt is required" });
    return;
  }
  try {
    const brief = await keywordMcpService.savePendingPostBrief(request.user.sub, { contentFileId, prompt, title, keyword });
    response.json({ brief });
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Failed to save brief" });
  }
});

// Get a pending post brief
keywordMcpRouter.get("/pending-post-briefs/:briefId", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const brief = await keywordMcpService.getPendingPostBrief(request.user.sub, String(request.params.briefId));
    if (!brief) { response.status(404).json({ message: "Brief not found or expired" }); return; }
    response.json({ brief });
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Failed to get brief" });
  }
});
