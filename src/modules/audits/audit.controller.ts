import type { Request, Response } from "express";

import { auditService } from "./audit.service.js";
import { createAuditSchema } from "./audit.schema.js";

export async function createAuditController(request: Request, response: Response) {
  const payload = createAuditSchema.parse(request.body);
  const result = await auditService.createAudit(payload);

  response.status(202).json(result);
}

export async function listAuditsController(_request: Request, response: Response) {
  const items = await auditService.listAudits();

  response.json({
    items,
  });
}

export async function getAuditController(request: Request, response: Response) {
  const auditId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
  const audit = await auditService.getAudit(auditId);

  if (!audit) {
    response.status(404).json({ message: "Audit job not found." });
    return;
  }

  response.json({ audit });
}

export async function deleteAuditController(request: Request, response: Response) {
  const auditId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
  const audit = await auditService.getAudit(auditId);

  if (!audit) {
    response.status(404).json({ message: "Audit job not found." });
    return;
  }

  await auditService.deleteAudit(auditId);

  response.json({ success: true });
}
