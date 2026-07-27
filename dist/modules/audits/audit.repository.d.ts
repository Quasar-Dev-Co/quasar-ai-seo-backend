import type { AuditJobRecord, AuditReportRecord, CrawledPageRecord, CreateAuditInput } from "../../types/audit.js";
export declare const auditRepository: {
    create(input: CreateAuditInput): Promise<AuditJobRecord>;
    findById(id: string): Promise<AuditJobRecord | null>;
    list(): Promise<AuditJobRecord[]>;
    delete(id: string): Promise<void>;
    updateStatus(id: string, status: AuditJobRecord["status"]): Promise<void>;
    saveCrawledPage(auditJobId: string, data: {
        url: string;
        statusCode: number;
        title: string | null;
        metaDescription: string | null;
        h1: string | null;
        canonicalUrl: string | null;
        htmlLang: string | null;
        wordCount: number;
        internalLinksCount: number;
        externalLinksCount: number;
        indexable: boolean;
        httpsEnabled: boolean;
        loadTimeMs: number;
        isMobileFriendly: boolean | null;
        schemaTypes: string[];
        robotsTxtContent: string | null;
        aiCrawlerAccess: {
            crawler: string;
            owner: string;
            purpose: string;
            status: string;
        }[];
    }): Promise<CrawledPageRecord>;
    saveKeywordRankings(auditJobId: string, keywords: Array<{
        keyword: string;
        searchVolume: number;
        competition: number | null;
        cpc: number | null;
        position: number | null;
        url: string | null;
    }>): Promise<void>;
    saveSerpCompetitors(auditJobId: string, competitors: Array<{
        domain: string;
        visibility: number | null;
        estimatedTraffic: bigint | null;
        keywordsCount: number | null;
        relevance: number | null;
    }>): Promise<void>;
    saveReport(auditJobId: string, data: {
        overallScore: number;
        technicalScore: number;
        contentScore: number;
        authorityScore: number;
        uxScore: number;
        summary: string;
        recommendations: string;
        reportJson: Record<string, unknown>;
        filePath: string | null;
    }): Promise<AuditReportRecord>;
};
