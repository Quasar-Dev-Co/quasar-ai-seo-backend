export declare const GOOGLE_SCOPES: string[];
export interface GoogleConnectionRecord {
    id: string;
    userId: string;
    email: string;
    scope: string;
    connectedAt: string;
    updatedAt: string;
}
export interface GoogleStatusResponse {
    connected: boolean;
    email: string | null;
    services: {
        searchConsole: boolean;
        analytics: boolean;
        sheets: boolean;
    };
    scopes: string[];
    connectedAt: string | null;
}
