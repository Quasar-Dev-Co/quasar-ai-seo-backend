/**
 * Builds a complete HTML document for the keyword research PDF
 * from structured JSON data. This runs on the backend — no AI token limits.
 * All 200+ keywords are guaranteed to be included.
 */
interface KeywordRow {
    keyword: string;
    volume?: string | number;
    kd?: string | number;
    difficulty?: string | number;
    cpc?: string | number;
    intent?: string;
    priority?: string;
    cluster?: string;
}
interface Cluster {
    name?: string;
    theme?: string;
    keywords?: string[];
    count?: number;
    strategy?: string;
}
interface Competitor {
    name?: string;
    domain?: string;
    traffic?: string | number;
    topKeywords?: string[];
    overlap?: string | number;
}
interface GapRow {
    competitor?: string;
    keyword?: string;
    volume?: string | number;
    gap?: string;
    opportunity?: string;
}
interface QuickWin {
    keyword?: string;
    volume?: string | number;
    kd?: string | number;
    difficulty?: string | number;
    intent?: string;
    action?: string;
}
interface SerpFeature {
    keyword?: string;
    feature?: string;
    owner?: string;
    difficulty?: string;
    opportunity?: string;
}
interface SeasonalKeyword {
    keyword?: string;
    trend?: string;
    peakMonth?: string;
    volume?: string | number;
    opportunity?: string;
}
interface Phase {
    title?: string;
    description?: string;
    goal?: string;
    targets?: string[];
}
interface KeywordReportData {
    company?: string;
    industry?: string;
    domain?: string;
    location?: string;
    date?: string;
    reportId?: string;
    totalKeywords?: number;
    quickWinsCount?: number;
    competitorsCount?: number;
    clustersCount?: number;
    summary?: {
        totalKeywords?: number;
        primaryKeywords?: number;
        longTailKeywords?: number;
        localKeywords?: number;
        seasonalKeywords?: number;
    };
    grades?: {
        intentCoverage?: string;
        difficultySpread?: string;
        opportunityScore?: string;
        clusterStrength?: string;
    };
    topQuickWins?: string[];
    biggestOpportunities?: string[];
    topKeywords?: KeywordRow[];
    allKeywords?: KeywordRow[];
    clusters?: Cluster[];
    contentGaps?: GapRow[];
    competitors?: Competitor[];
    quickWins?: QuickWin[];
    serpFeatures?: SerpFeature[];
    seasonalKeywords?: SeasonalKeyword[];
    phases?: Phase[];
}
export declare function buildKeywordPdfHtml(data: KeywordReportData): string;
export {};
