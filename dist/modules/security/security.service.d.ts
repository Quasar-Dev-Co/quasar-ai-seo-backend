export declare const securityService: {
    recordLogin(userId: string, input: {
        ip?: string;
        userAgent?: string;
    }): Promise<void>;
    getTwoFAStatus(userId: string): Promise<{
        enabled: boolean;
        method: string | null;
        enabledAt: string | null;
    }>;
    enableTwoFA(userId: string): Promise<{
        enabled: boolean;
        method: string;
        backupCodes: string[];
        enabledAt: string;
    }>;
    disableTwoFA(userId: string): Promise<{
        enabled: boolean;
    }>;
    getDevices(userId: string): Promise<{
        id: string;
        name: string;
        type: string;
        location: string;
        ip: string;
        lastActive: string;
        current: boolean;
    }[]>;
    revokeDevice(userId: string, sessionId: string): Promise<void>;
    revokeAllOtherDevices(userId: string): Promise<void>;
};
