import { logger } from "../../config/logger.js";
import {
  securityRepository,
  generateBackupCodes,
} from "./security.repository.js";

function describeDevice(userAgent: string) {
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
  async recordLogin(userId: string, input: { ip?: string; userAgent?: string }) {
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

  async getTwoFAStatus(userId: string) {
    const settings = await securityRepository.getTwoFA(userId);
    return {
      enabled: settings?.enabled ?? false,
      method: settings?.method ?? null,
      enabledAt: settings?.enabledAt?.toISOString() ?? null,
    };
  },

  async enableTwoFA(userId: string) {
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

  async disableTwoFA(userId: string) {
    await securityRepository.disableTwoFA(userId);
    logger.info({ userId }, "2FA disabled");
    return { enabled: false };
  },

  async getDevices(userId: string) {
    const sessions = await securityRepository.getDevices(userId);
    return sessions.map((s: {
      id: string;
      deviceName: string;
      deviceType: string;
      location: string;
      ip: string;
      lastActive: Date;
      isCurrent: boolean;
    }) => ({
      id: s.id,
      name: s.deviceName,
      type: s.deviceType,
      location: s.location,
      ip: s.ip,
      lastActive: s.lastActive.toISOString(),
      current: s.isCurrent,
    }));
  },

  async revokeDevice(userId: string, sessionId: string) {
    const deleted = await securityRepository.revokeDevice(userId, sessionId);
    if (!deleted) {
      throw new Error("Device session not found.");
    }
    logger.info({ userId, sessionId }, "Device session revoked");
  },

  async revokeAllOtherDevices(userId: string) {
    await securityRepository.revokeAllOtherDevices(userId);
    logger.info({ userId }, "All other device sessions revoked");
  },
};
