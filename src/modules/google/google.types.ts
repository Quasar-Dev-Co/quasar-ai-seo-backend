export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/webmasters.readonly",
  "https://www.googleapis.com/auth/analytics.readonly",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.file",
  "openid",
  "email",
  "profile",
];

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

export class GoogleServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "GoogleServiceError";
    this.statusCode = statusCode;
  }
}
