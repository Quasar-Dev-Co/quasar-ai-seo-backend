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
} from "./wordpress.controller.js";
import { requireAuth } from "../auth/auth.middleware.js";

export const wordpressRouter = Router();

wordpressRouter.post("/generate", requireAuth, generateContentController);
wordpressRouter.post("/connect", requireAuth, connectSiteController);
wordpressRouter.post("/disconnect", requireAuth, disconnectSiteController);
wordpressRouter.get("/sites", requireAuth, getSitesController);
wordpressRouter.get("/sites/:siteId", requireAuth, getSiteController);
wordpressRouter.post("/sites/:siteId/posts", requireAuth, publishPostController);
wordpressRouter.get("/sites/:siteId/posts", requireAuth, getPostsController);
wordpressRouter.post("/sites/:siteId/sync", requireAuth, syncPostsController);
