export declare const securityRepository: {
    getTwoFA(userId: string): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        enabled: boolean;
        method: string | null;
        secretHash: string | null;
        backupCodes: string[];
        enabledAt: Date | null;
    } | null>;
    enableTwoFA(userId: string, secretHash: string, backupCodes: string[]): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        enabled: boolean;
        method: string | null;
        secretHash: string | null;
        backupCodes: string[];
        enabledAt: Date | null;
    }>;
    disableTwoFA(userId: string): Promise<boolean>;
    getDevices(userId: string): Promise<{
        id: string;
        createdAt: Date;
        userId: string;
        deviceName: string;
        deviceType: string;
        location: string;
        ip: string;
        userAgent: string | null;
        lastActive: Date;
        isCurrent: boolean;
    }[]>;
    touchDevice(data: {
        userId: string;
        deviceName: string;
        deviceType: string;
        location: string;
        ip: string;
        userAgent?: string;
    }): Promise<{
        id: string;
        createdAt: Date;
        userId: string;
        deviceName: string;
        deviceType: string;
        location: string;
        ip: string;
        userAgent: string | null;
        lastActive: Date;
        isCurrent: boolean;
    }>;
    addDevice(data: {
        userId: string;
        deviceName: string;
        deviceType: string;
        location: string;
        ip: string;
        userAgent?: string;
    }): Promise<{
        id: string;
        createdAt: Date;
        userId: string;
        deviceName: string;
        deviceType: string;
        location: string;
        ip: string;
        userAgent: string | null;
        lastActive: Date;
        isCurrent: boolean;
    }>;
    revokeDevice(userId: string, sessionId: string): Promise<boolean>;
    revokeAllOtherDevices(userId: string): Promise<void>;
};
export declare function generateBackupCodes(): string[];
