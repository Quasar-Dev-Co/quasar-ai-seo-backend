export type AuditStatus = "queued" | "crawling" | "enriching" | "analyzing" | "reporting" | "completed" | "failed";
export interface CreateAuditInput {
    url: string;
    market: string;
    language: string;
    niche?: string;
    notes?: string;
}
export interface CrawledPageRecord {
    id: string;
    auditJobId: string;
    url: string;
    statusCode: number | null;
    title: string | null;
    metaDescription: string | null;
    h1: string | null;
    canonicalUrl: string | null;
    htmlLang: string | null;
    wordCount: number | null;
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
    createdAt: string;
    updatedAt: string;
}
export interface KeywordRankingRecord {
    id: string;
    auditJobId: string;
    keyword: string;
    searchVolume: number;
    competition: number | null;
    cpc: number | null;
    position: number | null;
    url: string | null;
    createdAt: string;
    updatedAt: string;
}
export interface SerpCompetitorRecord {
    id: string;
    auditJobId: string;
    domain: string;
    visibility: number | null;
    estimatedTraffic: string | null;
    keywordsCount: number | null;
    relevance: number | null;
    createdAt: string;
    updatedAt: string;
}
export interface AuditReportRecord {
    id: string;
    auditJobId: string;
    overallScore: number;
    technicalScore: number;
    contentScore: number;
    authorityScore: number;
    uxScore: number;
    summary: string;
    recommendations: string;
    reportJson: Record<string, unknown>;
    filePath: string | null;
    createdAt: string;
    updatedAt: string;
}
export interface AuditJobRecord extends CreateAuditInput {
    id: string;
    websiteId: string;
    websiteUrl: string;
    websiteHost: string;
    projectId: string;
    projectName: string;
    status: AuditStatus;
    startedAt: string | null;
    completedAt: string | null;
    createdAt: string;
    updatedAt: string;
    crawledPages?: CrawledPageRecord[];
    keywordRankings?: KeywordRankingRecord[];
    serpCompetitors?: SerpCompetitorRecord[];
    report?: AuditReportRecord | null;
}
