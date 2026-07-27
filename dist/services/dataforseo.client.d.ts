export interface DataForSEOKeyword {
    keyword: string;
    searchVolume: number;
    competition: number | null;
    cpc: number | null;
    position: number | null;
    url: string | null;
}
export interface DataForSEOCompetitor {
    domain: string;
    visibility: number | null;
    estimatedTraffic: bigint | null;
    keywordsCount: number | null;
    relevance: number | null;
}
export declare const dataForSEOClient: {
    fetchKeywordsForSite(target: string, locationCode: number, languageCode: string, limit?: number): Promise<DataForSEOKeyword[]>;
    fetchCompetitors(target: string, locationCode: number, languageCode: string, limit?: number): Promise<DataForSEOCompetitor[]>;
};
