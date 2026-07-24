import { auditAnalysisService } from "../../services/audit-analysis.service.js";
import type { AnalysisResult } from "../../services/audit-analysis.service.js";
import { auditCrawlerService } from "../../services/audit-crawler.service.js";
import { auditKeywordService } from "../../services/audit-keyword.service.js";
import { auditReportService } from "../../services/audit-report.service.js";
import { logger } from "../../config/logger.js";
import type { CreateAuditPayload } from "./audit.schema.js";
import { auditRepository } from "./audit.repository.js";
import type { CrawledPageRecord, KeywordRankingRecord, SerpCompetitorRecord } from "../../types/audit.js";

export const auditService = {
  async createAudit(payload: CreateAuditPayload) {
    const record = await auditRepository.create(payload);

    // Fire-and-forget: trigger crawl stage immediately
    this.runCrawlStage(record.id, record.url, record.market, record.language, record.niche).catch((error) => {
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

  async runCrawlStage(auditJobId: string, targetUrl: string, market: string, language: string, niche?: string) {
    logger.info({ auditJobId, targetUrl }, "Starting crawl stage");

    await auditRepository.updateStatus(auditJobId, "crawling");

    try {
      const crawlResult = await auditCrawlerService.crawlHomepage(targetUrl);

      await auditRepository.saveCrawledPage(auditJobId, crawlResult);

      logger.info({ auditJobId }, "Crawl stage completed, starting enrichment stage");

      await this.runEnrichmentStage(auditJobId, targetUrl, market, language, niche);
    } catch (error) {
      logger.error({ error, auditJobId }, "Crawl stage error, marking audit as failed");
      await auditRepository.updateStatus(auditJobId, "failed");
      throw error;
    }
  },

  async runEnrichmentStage(auditJobId: string, targetUrl: string, market: string, language: string, niche?: string) {
    logger.info({ auditJobId, targetUrl, market, language }, "Starting enrichment stage");

    await auditRepository.updateStatus(auditJobId, "enriching");

    try {
      const enrichment = await auditKeywordService.enrich(targetUrl, market, language);

      await auditRepository.saveKeywordRankings(auditJobId, enrichment.keywords);
      await auditRepository.saveSerpCompetitors(auditJobId, enrichment.competitors);

      logger.info({ auditJobId, keywordCount: enrichment.keywords.length, competitorCount: enrichment.competitors.length }, "Enrichment stage completed, starting analysis stage");

      await this.runAnalysisStage(auditJobId, targetUrl, market, language, niche);
    } catch (error) {
      logger.error({ error: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack : undefined, auditJobId }, "Enrichment stage error, marking audit as failed");
      await auditRepository.updateStatus(auditJobId, "failed");
      throw error;
    }
  },

  async runAnalysisStage(auditJobId: string, targetUrl: string, market: string, language: string, niche: string | undefined) {
    logger.info({ auditJobId }, "Starting analysis stage");

    await auditRepository.updateStatus(auditJobId, "analyzing");

    try {
      const audit = await auditRepository.findById(auditJobId);
      if (!audit) throw new Error("Audit job not found");

      const crawl = audit.crawledPages?.[0];
      if (!crawl) throw new Error("No crawl data found for analysis");

      const analysis = auditAnalysisService.analyze(
        crawl,
        audit.keywordRankings ?? [],
        audit.serpCompetitors ?? [],
      );

      logger.info({ auditJobId, overallScore: analysis.scores.overallScore }, "Analysis completed, starting report stage");

      await this.runReportStage(auditJobId, targetUrl, market, niche, crawl, audit.keywordRankings ?? [], audit.serpCompetitors ?? [], analysis);
    } catch (error) {
      logger.error({ error: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack : undefined, auditJobId }, "Analysis stage error, marking audit as failed");
      await auditRepository.updateStatus(auditJobId, "failed");
      throw error;
    }
  },

  async runReportStage(
    auditJobId: string,
    targetUrl: string,
    market: string,
    niche: string | undefined,
    crawl: CrawledPageRecord,
    keywords: KeywordRankingRecord[],
    competitors: SerpCompetitorRecord[],
    analysis: AnalysisResult,
  ) {
    logger.info({ auditJobId }, "Starting report stage");

    await auditRepository.updateStatus(auditJobId, "reporting");

    try {
      const report = await auditReportService.generate(
        auditJobId,
        targetUrl,
        market,
        niche,
        crawl,
        keywords,
        competitors,
        analysis,
      );

      await auditRepository.saveReport(auditJobId, {
        overallScore: report.scores.overallScore,
        technicalScore: report.scores.technicalScore,
        contentScore: report.scores.contentScore,
        authorityScore: report.scores.authorityScore,
        uxScore: report.scores.uxScore,
        summary: report.summary,
        recommendations: report.recommendations,
        reportJson: report.reportJson,
        filePath: (report as { filePath?: string }).filePath ?? null,
      });

      logger.info({ auditJobId }, "Report stage completed, marking audit as completed");

      await auditRepository.updateStatus(auditJobId, "completed");
    } catch (error) {
      logger.error({ error: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack : undefined, auditJobId }, "Report stage error, marking audit as failed");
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
  async deleteAudit(id: string) {
    return auditRepository.delete(id);
  },
};
