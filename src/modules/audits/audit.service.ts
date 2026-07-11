import { auditAnalysisService } from "../../services/audit-analysis.service.js";
import { auditCrawlerService } from "../../services/audit-crawler.service.js";
import { auditKeywordService } from "../../services/audit-keyword.service.js";
import { auditReportService } from "../../services/audit-report.service.js";
import type { CreateAuditPayload } from "./audit.schema.js";
import { auditRepository } from "./audit.repository.js";

export const auditService = {
  async createAudit(payload: CreateAuditPayload) {
    const record = await auditRepository.create(payload);

    return {
      audit: record,
      pipeline: [
        auditCrawlerService.describeStage(),
        auditKeywordService.describeStage(),
        auditAnalysisService.describeStage(),
        auditReportService.describeStage(),
      ],
    };
  },
  async getAudit(id: string) {
    return auditRepository.findById(id);
  },
  async listAudits() {
    return auditRepository.list();
  },
};
