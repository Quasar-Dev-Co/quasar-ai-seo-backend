export interface CrawledPageData {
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
}
export declare const auditCrawlerService: {
    describeStage(): {
        name: string;
        description: string;
        outputs: string[];
    };
    crawlHomepage(targetUrl: string): Promise<CrawledPageData>;
};
