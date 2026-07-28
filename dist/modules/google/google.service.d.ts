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
    getSearchConsoleAnalytics(userId: string, siteUrl: string, startDate: string, endDate: string): Promise<{
        query: string;
        clicks: number;
        impressions: number;
        ctr: number;
        position: number;
    }[]>;
    getSearchConsoleDaily(userId: string, siteUrl: string, startDate: string, endDate: string): Promise<{
        date: string;
        clicks: number;
        impressions: number;
        ctr: number;
        position: number;
    }[]>;
    getAnalyticsProperties(userId: string): Promise<{
        propertyId: string;
        displayName: string;
        propertyType: string;
        industryCategory: string | null;
    }[]>;
    getAnalyticsData(userId: string, propertyId: string, startDate: string, endDate: string): Promise<{
        rows: {
            date: string;
            sessions: number;
            users: number;
            pageViews: number;
            avgSessionDuration: number;
            bounceRate: number;
        }[];
        totals: {
            metric: string;
            value: number;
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
