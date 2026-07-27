import type { GoogleConnectionRecord } from "./google.types.js";
export declare const googleRepository: {
    getConnection(userId: string): Promise<{
        id: string;
        email: string;
        updatedAt: Date;
        userId: string;
        accessToken: string;
        refreshToken: string;
        tokenExpiry: Date;
        scope: string;
        connectedAt: Date;
    } | null>;
    upsertConnection(data: {
        userId: string;
        email: string;
        accessToken: string;
        refreshToken: string;
        tokenExpiry: Date;
        scope: string;
    }): Promise<GoogleConnectionRecord>;
    deleteConnection(userId: string): Promise<boolean>;
    createSheetRecord(data: {
        userId: string;
        spreadsheetId: string;
        title: string;
        spreadsheetUrl: string;
        sheetTabName: string;
        locale: string;
        timeZone: string;
    }): Promise<{
        title: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        spreadsheetId: string;
        spreadsheetUrl: string;
        sheetTabName: string;
        locale: string;
        timeZone: string;
    }>;
    getSheetRecords(userId: string): Promise<{
        title: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        spreadsheetId: string;
        spreadsheetUrl: string;
        sheetTabName: string;
        locale: string;
        timeZone: string;
    }[]>;
    deleteSheetRecord(userId: string, spreadsheetId: string): Promise<boolean>;
};
