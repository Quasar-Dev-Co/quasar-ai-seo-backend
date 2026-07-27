import type { AnalysisResult } from "./audit-analysis.service.js";
import type { CrawledPageRecord, KeywordRankingRecord, SerpCompetitorRecord } from "../types/audit.js";
export interface ReportData {
    summary: string;
    recommendations: string;
    reportJson: Record<string, unknown>;
    scores: {
        overallScore: number;
        technicalScore: number;
        contentScore: number;
        authorityScore: number;
        uxScore: number;
    };
}
export declare const auditReportService: {
    describeStage(): {
        name: string;
        description: string;
        outputs: string[];
    };
    generate(auditJobId: string, targetUrl: string, market: string, niche: string | undefined, crawl: CrawledPageRecord, keywords: KeywordRankingRecord[], competitors: SerpCompetitorRecord[], analysis: AnalysisResult): Promise<ReportData>;
    saveToJsonFile(auditJobId: string, targetUrl: string, data: ReportData): string;
    saveToPdfFile(auditJobId: string, targetUrl: string, market: string, niche: string | undefined, data: ReportData): string;
};
