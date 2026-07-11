import { Router } from "express";

import { createAuditController, getAuditController, listAuditsController } from "./audit.controller.js";

export const auditRouter = Router();

auditRouter.get("/", listAuditsController);
auditRouter.post("/", createAuditController);
auditRouter.get("/:id", getAuditController);
