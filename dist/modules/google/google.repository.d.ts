import type { GoogleConnectionRecord } from "./google.types.js";
export declare const googleRepository: {
    getConnection(_userId: string): Promise<{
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
    getSharedConnection(): Promise<{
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
    getSharedUserId(): Promise<string | null>;
    upsertConnection(data: {
        userId: string;
        email: string;
        accessToken: string;
        refreshToken: string;
        tokenExpiry: Date;
        scope: string;
    }): Promise<GoogleConnectionRecord>;
    deleteConnection(userId: string): Promise<boolean>;
    deleteAllConnections(): Promise<boolean>;
    createSheetRecord(data: {
        userId: string;
        spreadsheetId: string;
        title: string;
        spreadsheetUrl: string;
        sheetTabName: string;
        locale: string;
        timeZone: string;
    }): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        title: string;
        spreadsheetId: string;
        spreadsheetUrl: string;
        sheetTabName: string;
        locale: string;
        timeZone: string;
    }>;
    getSheetRecords(_userId: string): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        title: string;
        spreadsheetId: string;
        spreadsheetUrl: string;
        sheetTabName: string;
        locale: string;
        timeZone: string;
    }[]>;
    deleteSheetRecord(_userId: string, spreadsheetId: string): Promise<boolean>;
};
