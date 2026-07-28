import { Router } from "express";
import { generateContentController, connectSiteController, disconnectSiteController, getSitesController, getSiteController, publishPostController, getPostsController, syncPostsController, listPostSkillsController, uploadPostSkillController, deletePostSkillController, syncSiteDataController, getSiteDataController, generateWindsurfController, getGenerationJobController, listGenerationJobsController, listModelsController, } from "./wordpress.controller.js";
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
wordpressRouter.post("/sites/:siteId/sync", requireAuth, syncPostsController);
// Site data sync
wordpressRouter.post("/sites/:siteId/sync-data", requireAuth, syncSiteDataController);
wordpressRouter.get("/sites/:siteId/data", requireAuth, getSiteDataController);
// Skills (for post generation)
wordpressRouter.get("/skills", requireAuth, listPostSkillsController);
wordpressRouter.post("/skills/upload", requireAuth, uploadPostSkillController);
wordpressRouter.delete("/skills/:skillId", requireAuth, deletePostSkillController);
// AI generation via WindsurfAPI
wordpressRouter.post("/generate-windsurf", requireAuth, generateWindsurfController);
wordpressRouter.get("/generation-jobs", requireAuth, listGenerationJobsController);
wordpressRouter.get("/generation-jobs/:jobId", requireAuth, getGenerationJobController);
// AI models
wordpressRouter.get("/models", requireAuth, listModelsController);
//# sourceMappingURL=wordpress.routes.js.map