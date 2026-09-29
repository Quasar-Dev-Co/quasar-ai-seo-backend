import { type GoogleStatusResponse } from "./google.types.js";
export declare class GoogleServiceError extends Error {
    statusCode: number;
    constructor(message: string, statusCode?: number);
}
export declare const googleService: {
    getAuthUrl(userId: string): string;
    handleCallback(code: string, state: string): Promise<string>;
    getStatus(userId: string): Promise<GoogleStatusResponse>;
    disconnect(userId: string): Promise<void>;
    getSearchConsoleSites(userId: string): Promise<{
        siteUrl: string;
        permissionLevel: string;
    }[]>;
    getSearchConsoleAnalytics(userId: string, siteUrl: string, startDate: string, endDate: string, searchType?: string): Promise<{
        query: string;
        clicks: number;
        impressions: number;
        ctr: number;
        position: number;
    }[]>;
    getSearchConsoleDaily(userId: string, siteUrl: string, startDate: string, endDate: string, searchType?: string): Promise<{
        date: string;
        clicks: number;
        impressions: number;
        ctr: number;
        position: number;
    }[]>;
    /**
     * Generic Search Console query by any dimension(s).
     * Supports: query, page, country, device, searchAppearance
     * Also supports searchType filter (web, image, video, news, discover, googleNews)
     * and dimensionFilterGroups for advanced filtering.
     */
    getSearchConsoleByDimension(userId: string, siteUrl: string, startDate: string, endDate: string, options: {
        dimensions: string[];
        searchType?: string;
        filters?: Array<{
            dimension: string;
            operator: string;
            expression: string;
        }>;
        rowLimit?: number;
    }): Promise<{
        keys: string[];
        clicks: number;
        impressions: number;
        ctr: number;
        position: number;
    }[]>;
    /**
     * URL Inspection — check index status of a specific URL.
     */
    inspectUrl(userId: string, siteUrl: string, inspectionUrl: string): Promise<{
        inspectionResultLink?: string;
        indexStatusResult?: {
            verdict?: string;
            coverageState?: string;
            robotsTxtState?: string;
            indexingState?: string;
            lastCrawlTime?: string;
            pageFetchState?: string;
            googleCanonical?: string;
            userCanonical?: string;
            sitemap?: string[];
            referringUrls?: string[];
            crawledAs?: string;
        };
        mobileUsabilityResult?: {
            verdict?: string;
            issues?: Array<{
                issueType: string;
                severity: string;
                message: string;
            }>;
        };
        richResultsResult?: {
            verdict?: string;
            detectedItems?: Array<{
                items: Array<{
                    name: string;
                    issues?: Array<unknown>;
                }>;
            }>;
        };
    } | null>;
    /**
     * List sitemaps for a Search Console property.
     */
    getSitemaps(userId: string, siteUrl: string): Promise<{
        path: string;
        lastSubmitted: string | null;
        lastDownloaded: string | null;
        isPending: boolean;
        isSitemapsIndex: boolean;
        type: string;
        errors: string;
        warnings: string;
        contents: {
            type: string;
            submitted: string;
            indexed: string;
        }[];
    }[]>;
    /**
     * Submit a sitemap to Search Console.
     */
    submitSitemap(userId: string, siteUrl: string, feedpath: string): Promise<{
        success: boolean;
    }>;
    /**
     * Delete a sitemap from Search Console.
     */
    deleteSitemap(userId: string, siteUrl: string, feedpath: string): Promise<{
        success: boolean;
    }>;
    getAnalyticsProperties(userId: string): Promise<{
        propertyId: string;
        displayName: string;
        propertyType: string;
        industryCategory: string | null;
        websiteUrls: string[];
    }[]>;
    getAnalyticsData(userId: string, propertyId: string, startDate: string, endDate: string): Promise<{
        rows: {
            date: string;
            sessions: number;
            users: number;
            pageViews: number;
            avgSessionDuration: number;
            bounceRate: number;
            engagementRate: number;
        }[];
        totals: {
            metric: string;
            value: number;
        }[];
    }>;
    /**
     * GA4 multi-dimension report — query by any dimensions with any metrics.
     * Supports comparison (two date ranges), filtering, and ordering.
     */
    getAnalyticsReport(userId: string, propertyId: string, options: {
        startDate: string;
        endDate: string;
        prevStartDate?: string;
        prevEndDate?: string;
        dimensions: string[];
        metrics: string[];
        dimensionFilter?: {
            fieldName: string;
            stringFilter: {
                value: string;
                matchType?: string;
            };
        };
        orderBys?: Array<{
            metric: {
                metricName: string;
            };
            desc: boolean;
        }>;
        limit?: number;
    }): Promise<{
        rows: {
            dimensionValues: string[];
            metricValues: number[];
        }[];
        totals: {
            metric: string;
            value: number;
        }[];
        metrics: string[];
        dimensions: string[];
    }>;
    /**
     * GA4 Realtime report — current active users.
     */
    getRealtimeReport(userId: string, propertyId: string): Promise<{
        totalActiveUsers: number;
        totalPageViews: number;
        byCountry: {
            country: string;
            activeUsers: number;
            pageViews: number;
        }[];
    }>;
    getSheets(userId: string): Promise<{
        id: string;
        name: string;
        modifiedTime: string;
        spreadsheetUrl: string;
        sheetTabName: string;
    }[]>;
    readSheet(userId: string, spreadsheetId: string, range?: string): Promise<{
        values: string[][];
    }>;
    writeAuditTemplate(userId: string, spreadsheetId: string, sheetTabName: string, tasks: Array<Record<string, string | number | undefined>>): Promise<{
        success: boolean;
    }>;
    importTasksFromSheet(userId: string, spreadsheetId: string, range?: string): Promise<{
        rowIndex: number;
        title: string;
        description: string;
        websiteUrl: string;
        workType: string;
        status: "todo" | "in_progress" | "review" | "done";
        dueDate: string;
        completedDate: string;
        progressNote: string;
        assignee: string;
        tags: string;
    }[]>;
    writeTasksToSheet(userId: string, spreadsheetId: string, tasks: Array<Record<string, string | number>>): Promise<{
        updatedCells: number;
        rowsWritten: number;
    }>;
    createTaskSheet(userId: string, title: string, options?: {
        sheetTabName?: string;
        locale?: string;
        timeZone?: string;
    }): Promise<{
        spreadsheetId: string;
        spreadsheetUrl: string;
    }>;
    deleteSheet(userId: string, spreadsheetId: string): Promise<{
        success: boolean;
    }>;
};
