import { auditAnalysisService } from "../../services/audit-analysis.service.js";
import { auditCrawlerService } from "../../services/audit-crawler.service.js";
import { auditKeywordService } from "../../services/audit-keyword.service.js";
import { auditReportService } from "../../services/audit-report.service.js";
import { logger } from "../../config/logger.js";
import type { CreateAuditPayload } from "./audit.schema.js";
import { auditRepository } from "./audit.repository.js";

export const auditService = {
  async createAudit(payload: CreateAuditPayload) {
    const record = await auditRepository.create(payload);

    // Fire-and-forget: trigger crawl stage immediately
    this.runCrawlStage(record.id, record.url).catch((error) => {
      logger.error({ error, auditJobId: record.id }, "Crawl stage failed");
    });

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

  async runCrawlStage(auditJobId: string, targetUrl: string) {
    logger.info({ auditJobId, targetUrl }, "Starting crawl stage");

    await auditRepository.updateStatus(auditJobId, "crawling");

    try {
      const crawlResult = await auditCrawlerService.crawlHomepage(targetUrl);

      await auditRepository.saveCrawledPage(auditJobId, crawlResult);

      logger.info({ auditJobId }, "Crawl stage completed, setting status to enriching");

      await auditRepository.updateStatus(auditJobId, "enriching");
    } catch (error) {
      logger.error({ error, auditJobId }, "Crawl stage error, marking audit as failed");
      await auditRepository.updateStatus(auditJobId, "failed");
      throw error;
    }
  },

  async getAudit(id: string) {
    return auditRepository.findById(id);
  },
  async listAudits() {
    return auditRepository.list();
  },
};
