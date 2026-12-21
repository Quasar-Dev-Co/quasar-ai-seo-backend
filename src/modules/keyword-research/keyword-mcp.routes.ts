import { Router, Request, Response } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { keywordMcpService } from "./keyword-mcp.service.js";
import { listChanges, revertChange } from "./mcp-history.js";
import { aiProviderService } from "../ai-provider/ai-provider.service.js";
import fs from "fs";
import multer from "multer";
import {
  MAX_ATTACHMENT_BYTES,
  attachmentPromptText,
  loadOwnedAttachment,
  publicAttachmentUrl,
  readChatAttachment,
  restoreChatAttachment,
  restoreSessionAttachments,
  saveChatAttachment,
  type ChatAttachment,
} from "../../lib/mcp-chat-attachments.js";
import { openFile } from "../../lib/storage.js";

export const keywordMcpRouter = Router();

// Chat files arrive as multipart form data (much smaller on the wire than base64
// JSON, which pushed sheets and PDFs over proxy body limits).
const attachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 8 },
});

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
    const { websiteName, websiteUrl, websiteLogoUrl, additionalInstructions, mcpConnectionId, skillIds } = request.body || {};
    const session = await keywordMcpService.createNewSession(request.user.sub, {
      websiteName,
      websiteUrl,
      websiteLogoUrl,
      additionalInstructions,
      mcpConnectionId,
      skillIds,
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
    const { websiteName, websiteUrl, websiteLogoUrl, additionalInstructions, mcpConnectionId, skillIds } = request.body || {};
    const session = await keywordMcpService.updateSession(request.user.sub, String(request.params.sessionId), {
      websiteName,
      websiteUrl,
      websiteLogoUrl,
      additionalInstructions,
      mcpConnectionId,
      skillIds: Array.isArray(skillIds) ? skillIds : undefined,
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
    attachments,
  } = request.body as {
    sessionId?: string; message?: string; model?: string; mode?: string;
    websiteName?: string; websiteUrl?: string; websiteLogoUrl?: string;
    additionalInstructions?: string; mcpConnectionId?: string;
    attachments?: Array<
      | { source: "upload"; id: string }
      | { source: "website"; mediaId: number; url: string; title?: string; alt?: string }
    >;
  };
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  if ((!message || typeof message !== "string" || !message.trim()) && !hasAttachments) {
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
    // Files of older turns may only be in the bucket (e.g. after moving servers).
    await restoreSessionAttachments(request.user.sub, sid!);
    const resolvedAttachments: ChatAttachment[] = [];
    for (const item of (attachments || []).slice(0, 8)) {
      if (item.source === "upload") {
        const owned = loadOwnedAttachment(request.user.sub, sid!, item.id);
        if (!owned) continue;
        const text = attachmentPromptText(item.id);
        resolvedAttachments.push({ ...owned, url: publicAttachmentUrl(owned.id), excerpt: text || owned.excerpt });
      } else if (item.source === "website" && item.url) {
        resolvedAttachments.push({
          id: `media-${item.mediaId || resolvedAttachments.length}`,
          fileName: item.title || "Website image",
          mimeType: "image/*",
          kind: "image",
          size: 0,
          url: item.url,
          mediaId: Number(item.mediaId) || undefined,
          excerpt: item.alt || undefined,
        });
      }
    }
    const result = await keywordMcpService.sendMessage(
      request.user.sub,
      sid!,
      (message || "").trim() || "Use the attached files.",
      model,
      mode,
      {
        websiteName,
        websiteUrl,
        websiteLogoUrl,
        additionalInstructions,
        mcpConnectionId,
      },
      resolvedAttachments,
    );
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

keywordMcpRouter.post("/session/:sessionId/attachments", requireAuth, (request: Request, response: Response, next) => {
  if (!request.is("multipart/form-data")) { next(); return; }
  attachmentUpload.array("files", 8)(request, response, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      const message = err.code === "LIMIT_FILE_SIZE"
        ? `Each file must be ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB or smaller.`
        : err.code === "LIMIT_FILE_COUNT" ? "Attach up to 8 files at a time." : err.message;
      response.status(413).json({ message });
      return;
    }
    if (err) { next(err); return; }
    next();
  });
}, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const sessionId = String(request.params.sessionId);

  // Multer decodes names as latin1; restore UTF-8 so non-English names survive.
  const multipartFiles = ((request.files as Express.Multer.File[] | undefined) || []).map((file) => ({
    fileName: Buffer.from(file.originalname, "latin1").toString("utf8"),
    mimeType: file.mimetype || "application/octet-stream",
    buffer: file.buffer,
  }));
  // Older frontends still send one base64 file as JSON.
  const { filename, mimeType, data } = (request.is("application/json") ? request.body : {}) as { filename?: string; mimeType?: string; data?: string };
  const files = multipartFiles.length > 0
    ? multipartFiles
    : filename && data ? [{ fileName: filename, mimeType: mimeType || "application/octet-stream", buffer: Buffer.from(data, "base64") }] : [];
  if (files.length === 0) {
    response.status(400).json({ message: "No file was received." });
    return;
  }

  try {
    const session = await keywordMcpService.getSession(request.user.sub, sessionId);
    if (!session) { response.status(404).json({ message: "This chat was not saved on the server. Start a new chat and try again." }); return; }
    const attachments: ChatAttachment[] = [];
    const errors: string[] = [];
    for (const file of files) {
      try {
        attachments.push(await saveChatAttachment(request.user.sub, sessionId, file.fileName, file.mimeType, file.buffer));
      } catch (err) {
        errors.push(err instanceof Error ? err.message : `Could not upload ${file.fileName}`);
      }
    }
    if (attachments.length === 0) {
      response.status(400).json({ message: errors.join(" ") || "Upload failed" });
      return;
    }
    response.json({ attachment: attachments[0], attachments, errors });
  } catch (err) {
    response.status(400).json({ message: err instanceof Error ? err.message : "Upload failed" });
  }
});

keywordMcpRouter.get("/session/:sessionId/website-media", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const media = await keywordMcpService.listWebsiteMedia(request.user.sub, String(request.params.sessionId));
    response.json(media);
  } catch (err) {
    response.status(400).json({ message: err instanceof Error ? err.message : "Failed to load website images" });
  }
});

keywordMcpRouter.get("/attachments/:fileId", async (request: Request, response: Response) => {
  await restoreChatAttachment(String(request.params.fileId));
  const stored = readChatAttachment(String(request.params.fileId));
  if (!stored || !fs.existsSync(stored.filePath)) {
    response.status(404).json({ message: "File not found" });
    return;
  }
  response.setHeader("Content-Type", stored.mimeType);
  response.setHeader("Cache-Control", "private, max-age=86400");
  response.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  fs.createReadStream(stored.filePath).pipe(response);
});

// Download generated file
keywordMcpRouter.get("/files/:fileId", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const fileId = String(request.params.fileId);
    const file = await keywordMcpService.getGeneratedFile(request.user.sub, fileId);
    if (!file) { response.status(404).json({ message: "File not found" }); return; }
    const stored = await openFile(file.filePath);
    if (!stored) { response.status(404).json({ message: "File no longer exists" }); return; }
    response.setHeader("Content-Type", file.mimeType);
    response.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
    fs.createReadStream(stored).pipe(response);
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

// ─── Change history: what the chat changed on the website, and undo ───

keywordMcpRouter.get("/changes", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const sessionId = typeof request.query.sessionId === "string" && request.query.sessionId ? request.query.sessionId : undefined;
    const limit = Number(request.query.limit) || 60;
    response.json({ changes: await listChanges(request.user.sub, { sessionId, limit }) });
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Could not load the history." });
  }
});

keywordMcpRouter.post("/changes/:id/revert", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const force = (request.body as { force?: boolean } | undefined)?.force === true;
    const result = await revertChange(request.user.sub, String(request.params.id), force);
    response.status(result.ok || result.needsConfirm ? 200 : 400).json(result);
  } catch (err) {
    response.status(500).json({ ok: false, message: err instanceof Error ? err.message : "Could not undo this change." });
  }
});
