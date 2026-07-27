import { Router } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { createAgentJobController, deleteSkillController, downloadFileController, getAgentJobController, listAgentJobsController, listModelsController, listSkillsController, uploadSkillController, } from "./agent.controller.js";
export const agentRouter = Router();
agentRouter.use(requireAuth);
agentRouter.get("/models", listModelsController);
agentRouter.get("/skills", listSkillsController);
agentRouter.post("/skills/upload", uploadSkillController);
agentRouter.delete("/skills/:id", deleteSkillController);
agentRouter.get("/jobs", listAgentJobsController);
agentRouter.post("/jobs", createAgentJobController);
agentRouter.get("/jobs/:id", getAgentJobController);
agentRouter.get("/files/:id", downloadFileController);
//# sourceMappingURL=agent.routes.js.map