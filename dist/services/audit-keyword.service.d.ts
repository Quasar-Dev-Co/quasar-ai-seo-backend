export interface KeywordEnrichmentResult {
    keywords: Array<{
        keyword: string;
        searchVolume: number;
        competition: number | null;
        cpc: number | null;
        position: number | null;
        url: string | null;
    }>;
    competitors: Array<{
        domain: string;
        visibility: number | null;
        estimatedTraffic: bigint | null;
        keywordsCount: number | null;
        relevance: number | null;
    }>;
}
export declare const auditKeywordService: {
    describeStage(): {
        name: string;
        description: string;
        outputs: string[];
    };
    enrich(target: string, market: string, language: string): Promise<KeywordEnrichmentResult>;
};
