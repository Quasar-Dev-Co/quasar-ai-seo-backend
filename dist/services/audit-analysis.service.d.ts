import type { CrawledPageRecord, KeywordRankingRecord, SerpCompetitorRecord } from "../types/audit.js";
export interface AnalysisScores {
    overallScore: number;
    technicalScore: number;
    contentScore: number;
    authorityScore: number;
    uxScore: number;
}
export interface AnalysisIssue {
    severity: "critical" | "warning" | "info";
    category: string;
    message: string;
}
export interface AnalysisResult {
    scores: AnalysisScores;
    issues: AnalysisIssue[];
    priorities: Array<{
        priority: number;
        action: string;
        impact: string;
    }>;
}
export declare const auditAnalysisService: {
    describeStage(): {
        name: string;
        description: string;
        outputs: string[];
    };
    analyze(crawl: CrawledPageRecord, keywords: KeywordRankingRecord[], competitors: SerpCompetitorRecord[]): AnalysisResult;
};
