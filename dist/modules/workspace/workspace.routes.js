import { Router } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { getWorkspaceController, updateWorkspaceController } from "./workspace.controller.js";
export const workspaceRouter = Router();
workspaceRouter.get("/", requireAuth, getWorkspaceController);
workspaceRouter.patch("/", requireAuth, updateWorkspaceController);
//# sourceMappingURL=workspace.routes.js.map