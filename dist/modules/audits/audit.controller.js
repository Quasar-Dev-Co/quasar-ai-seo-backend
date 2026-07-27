import { auditService } from "./audit.service.js";
import { createAuditSchema } from "./audit.schema.js";
export async function createAuditController(request, response) {
    const payload = createAuditSchema.parse(request.body);
    const result = await auditService.createAudit(payload);
    response.status(202).json(result);
}
export async function listAuditsController(_request, response) {
    const items = await auditService.listAudits();
    response.json({
        items,
    });
}
export async function getAuditController(request, response) {
    const auditId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
    const audit = await auditService.getAudit(auditId);
    if (!audit) {
        response.status(404).json({ message: "Audit job not found." });
        return;
    }
    response.json({ audit });
}
export async function deleteAuditController(request, response) {
    const auditId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
    const audit = await auditService.getAudit(auditId);
    if (!audit) {
        response.status(404).json({ message: "Audit job not found." });
        return;
    }
    await auditService.deleteAudit(auditId);
    response.json({ success: true });
}
//# sourceMappingURL=audit.controller.js.map