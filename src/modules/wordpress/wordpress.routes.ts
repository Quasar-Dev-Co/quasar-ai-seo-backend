import { Router } from "express";

import {
  generateContentController,
  connectSiteController,
  disconnectSiteController,
  getSitesController,
  getSiteController,
  publishPostController,
  getPostsController,
  syncPostsController,
  deletePostController,
  listPostSkillsController,
  uploadPostSkillController,
  deletePostSkillController,
  syncSiteDataController,
  getSiteDataController,
  getTaxonomyController,
  generateAiContentController,
  getGenerationJobController,
  deleteGenerationJobController,
  deleteAllGenerationJobsController,
  listGenerationJobsController,
  updateJobResultController,
  listModelsController,
  generateImagesController,
  serveImageController,
  listContentFilesController,
  suggestTopicsController,
  deleteContentFileController,
} from "./wordpress.controller.js";
import { requireAuth } from "../auth/auth.middleware.js";

export const wordpressRouter = Router();

// Legacy OpenAI generation
wordpressRouter.post("/generate", requireAuth, generateContentController);

// WordPress site management
wordpressRouter.post("/connect", requireAuth, connectSiteController);
wordpressRouter.post("/disconnect", requireAuth, disconnectSiteController);
wordpressRouter.get("/sites", requireAuth, getSitesController);
wordpressRouter.get("/sites/:siteId", requireAuth, getSiteController);

// Posts
wordpressRouter.post("/sites/:siteId/posts", requireAuth, publishPostController);
wordpressRouter.get("/sites/:siteId/posts", requireAuth, getPostsController);
wordpressRouter.delete("/sites/:siteId/posts/:postId", requireAuth, deletePostController);
wordpressRouter.post("/sites/:siteId/sync", requireAuth, syncPostsController);

// Site data sync
wordpressRouter.post("/sites/:siteId/sync-data", requireAuth, syncSiteDataController);
wordpressRouter.get("/sites/:siteId/data", requireAuth, getSiteDataController);
wordpressRouter.get("/sites/:siteId/taxonomy", requireAuth, getTaxonomyController);

// Skills (for post generation)
wordpressRouter.get("/skills", requireAuth, listPostSkillsController);
wordpressRouter.post("/skills/upload", requireAuth, uploadPostSkillController);
wordpressRouter.delete("/skills/:skillId", requireAuth, deletePostSkillController);

// AI generation via user's configured provider (OpenAI/OpenRouter)
wordpressRouter.post("/generate-content", requireAuth, generateAiContentController);
wordpressRouter.get("/generation-jobs", requireAuth, listGenerationJobsController);
wordpressRouter.delete("/generation-jobs/all", requireAuth, deleteAllGenerationJobsController);
wordpressRouter.get("/generation-jobs/:jobId", requireAuth, getGenerationJobController);
wordpressRouter.delete("/generation-jobs/:jobId", requireAuth, deleteGenerationJobController);
wordpressRouter.patch("/generation-jobs/:jobId/result", requireAuth, updateJobResultController);

// AI models
wordpressRouter.get("/models", requireAuth, listModelsController);

// Content files (saved pillar/cluster pages from Quasar MCP)
wordpressRouter.get("/content-files", requireAuth, listContentFilesController);
wordpressRouter.post("/content-files/:fileId/suggest-topics", requireAuth, suggestTopicsController);
wordpressRouter.delete("/content-files/:fileId", requireAuth, deleteContentFileController);

// Image generation via OpenAI gpt-image-2
wordpressRouter.post("/generate-images", requireAuth, generateImagesController);

// Serve S3 images (public, no auth — for img tags)
wordpressRouter.get("/images/:filename", serveImageController);
