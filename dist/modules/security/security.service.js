import { logger } from "../../config/logger.js";
import { securityRepository, generateBackupCodes, } from "./security.repository.js";
export const securityService = {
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