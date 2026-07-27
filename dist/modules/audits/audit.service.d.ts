import type { AnalysisResult } from "../../services/audit-analysis.service.js";
import type { CreateAuditPayload } from "./audit.schema.js";
import type { CrawledPageRecord, KeywordRankingRecord, SerpCompetitorRecord } from "../../types/audit.js";
export declare const auditService: {
    createAudit(payload: CreateAuditPayload): Promise<{
        audit: import("../../types/audit.js").AuditJobRecord;
        pipeline: {
            name: string;
            description: string;
            outputs: string[];
        }[];
    }>;
    runCrawlStage(auditJobId: string, targetUrl: string, market: string, language: string, niche?: string): Promise<void>;
    runEnrichmentStage(auditJobId: string, targetUrl: string, market: string, language: string, niche?: string): Promise<void>;
    runAnalysisStage(auditJobId: string, targetUrl: string, market: string, language: string, niche: string | undefined): Promise<void>;
    runReportStage(auditJobId: string, targetUrl: string, market: string, niche: string | undefined, crawl: CrawledPageRecord, keywords: KeywordRankingRecord[], competitors: SerpCompetitorRecord[], analysis: AnalysisResult): Promise<void>;
    getAudit(id: string): Promise<import("../../types/audit.js").AuditJobRecord | null>;
    listAudits(): Promise<import("../../types/audit.js").AuditJobRecord[]>;
    deleteAudit(id: string): Promise<void>;
};
