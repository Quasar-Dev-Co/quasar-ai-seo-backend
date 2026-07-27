import { Router } from "express";
import { createAuditController, deleteAuditController, getAuditController, listAuditsController } from "./audit.controller.js";
export const auditRouter = Router();
auditRouter.get("/", listAuditsController);
auditRouter.post("/", createAuditController);
auditRouter.get("/:id", getAuditController);
auditRouter.delete("/:id", deleteAuditController);
//# sourceMappingURL=audit.routes.js.map