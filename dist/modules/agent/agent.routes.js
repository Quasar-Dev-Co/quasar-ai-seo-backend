import { Router } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { createAgentJobController, deleteSkillController, downloadFileController, getAgentJobController, listAgentJobsController, listModelsController, listSkillsController, uploadSkillController, deleteAgentJobController, retryAgentJobController, deleteAllAgentJobsController, } from "./agent.controller.js";
export const agentRouter = Router();
agentRouter.use(requireAuth);
agentRouter.get("/models", listModelsController);
agentRouter.get("/skills", listSkillsController);
agentRouter.post("/skills/upload", uploadSkillController);
agentRouter.delete("/skills/:id", deleteSkillController);
agentRouter.get("/jobs", listAgentJobsController);
agentRouter.post("/jobs", createAgentJobController);
agentRouter.get("/jobs/:id", getAgentJobController);
agentRouter.delete("/jobs/:id", deleteAgentJobController);
agentRouter.post("/jobs/:id/retry", retryAgentJobController);
agentRouter.delete("/jobs", deleteAllAgentJobsController);
agentRouter.get("/files/:id", downloadFileController);
//# sourceMappingURL=agent.routes.js.map