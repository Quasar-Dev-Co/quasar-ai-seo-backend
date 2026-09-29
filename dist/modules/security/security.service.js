import { logger } from "../../config/logger.js";
import { securityRepository, generateBackupCodes, } from "./security.repository.js";
function describeDevice(userAgent) {
    const type = /iPad|Tablet/i.test(userAgent)
        ? "tablet"
        : /Mobile|Android|iPhone/i.test(userAgent)
            ? "mobile"
            : "desktop";
    const browser = /Edg\//.test(userAgent)
        ? "Edge"
        : /Chrome\//.test(userAgent)
            ? "Chrome"
            : /Safari\//.test(userAgent) && !/Chrome/.test(userAgent)
                ? "Safari"
                : /Firefox\//.test(userAgent)
                    ? "Firefox"
                    : "Browser";
    const os = /Windows/.test(userAgent)
        ? "Windows"
        : /Mac OS/.test(userAgent)
            ? "macOS"
            : /Android/.test(userAgent)
                ? "Android"
                : /iPhone|iPad/.test(userAgent)
                    ? "iOS"
                    : /Linux/.test(userAgent)
                        ? "Linux"
                        : "Unknown OS";
    return { deviceName: `${browser} on ${os}`, deviceType: type };
}
export const securityService = {
    async recordLogin(userId, input) {
        const userAgent = input.userAgent?.slice(0, 500) || "unknown";
        const described = describeDevice(userAgent);
        await securityRepository.touchDevice({
            userId,
            deviceName: described.deviceName,
            deviceType: described.deviceType,
            location: "Unknown",
            ip: input.ip?.slice(0, 64) || "0.0.0.0",
            userAgent,
        });
    },
    async getTwoFAStatus(userId) {
        const settings = await securityRepository.getTwoFA(userId);
        return {
            enabled: settings?.enabled ?? false,
            method: settings?.method ?? null,
            enabledAt: settings?.enabledAt?.toISOString() ?? null,
        };
    },
    async enableTwoFA(userId) {
        const backupCodes = generateBackupCodes();
        const secretHash = "totp_secret_" + userId;
        await securityRepository.enableTwoFA(userId, secretHash, backupCodes);
        logger.info({ userId }, "2FA enabled");
        return {
            enabled: true,
            method: "authenticator",
            backupCodes,
            enabledAt: new Date().toISOString(),
        };
    },
    async disableTwoFA(userId) {
        await securityRepository.disableTwoFA(userId);
        logger.info({ userId }, "2FA disabled");
        return { enabled: false };
    },
    async getDevices(userId) {
        const sessions = await securityRepository.getDevices(userId);
        return sessions.map((s) => ({
            id: s.id,
            name: s.deviceName,
            type: s.deviceType,
            location: s.location,
            ip: s.ip,
            lastActive: s.lastActive.toISOString(),
            current: s.isCurrent,
        }));
    },
    async revokeDevice(userId, sessionId) {
        const deleted = await securityRepository.revokeDevice(userId, sessionId);
        if (!deleted) {
            throw new Error("Device session not found.");
        }
        logger.info({ userId, sessionId }, "Device session revoked");
    },
    async revokeAllOtherDevices(userId) {
        await securityRepository.revokeAllOtherDevices(userId);
        logger.info({ userId }, "All other device sessions revoked");
    },
};
//# sourceMappingURL=security.service.js.map