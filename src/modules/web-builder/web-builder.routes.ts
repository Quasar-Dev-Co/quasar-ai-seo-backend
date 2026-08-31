import { Router, Request, Response } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { webBuilderService } from "./web-builder.service.js";

export const webBuilderRouter = Router();

// Build landing page — multi-agent code generation
webBuilderRouter.post("/build", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { designSpec, brandInfo, websiteUrl, model } = request.body as {
    designSpec?: string;
    brandInfo?: string;
    websiteUrl?: string;
    model?: string;
  };
  if (!designSpec || typeof designSpec !== "string") {
    response.status(400).json({ message: "designSpec is required" });
    return;
  }
  try {
    const result = await webBuilderService.buildLandingPage(
      request.user.sub,
      designSpec,
      brandInfo || "",
      websiteUrl || "",
      model,
    );
    response.json(result);
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Build failed" });
  }
});

// Publish generated HTML to WordPress as a page
webBuilderRouter.post("/publish", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { html, pageTitle, status } = request.body as {
    html?: string;
    pageTitle?: string;
    status?: "draft" | "publish";
  };
  if (!html || typeof html !== "string") {
    response.status(400).json({ message: "html is required" });
    return;
  }
  try {
    const result = await webBuilderService.publishToWordPress(
      request.user.sub,
      html,
      pageTitle || "Landing Page",
      status || "draft",
    );
    response.json(result);
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Publish failed" });
  }
});

// Update an existing WordPress page
webBuilderRouter.post("/update-page", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { pageId, html, pageTitle, status } = request.body as {
    pageId?: number;
    html?: string;
    pageTitle?: string;
    status?: "draft" | "publish";
  };
  if (!pageId || !html) {
    response.status(400).json({ message: "pageId and html are required" });
    return;
  }
  try {
    const result = await webBuilderService.updateWordPressPage(
      request.user.sub,
      pageId,
      html,
      pageTitle || "Landing Page",
      status || "publish",
    );
    response.json(result);
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Update failed" });
  }
});

// List WordPress pages
webBuilderRouter.get("/pages", requireAuth, async (request: Request, response: Response) => {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const result = await webBuilderService.listPages(request.user.sub);
    response.json(result);
  } catch (err) {
    response.status(500).json({ message: err instanceof Error ? err.message : "Failed to list pages" });
  }
});
