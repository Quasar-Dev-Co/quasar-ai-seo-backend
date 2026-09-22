import { randomBytes } from "node:crypto";

import { prisma } from "../../lib/prisma.js";

export const securityRepository = {
  async getTwoFA(userId: string) {
    return prisma.twoFASettings.findUnique({ where: { userId } });
  },

  async enableTwoFA(userId: string, secretHash: string, backupCodes: string[]) {
    return prisma.twoFASettings.upsert({
      where: { userId },
      create: {
        userId,
        enabled: true,
        method: "authenticator",
        secretHash,
        backupCodes,
        enabledAt: new Date(),
      },
      update: {
        enabled: true,
        method: "authenticator",
        secretHash,
        backupCodes,
        enabledAt: new Date(),
      },
    });
  },

  async disableTwoFA(userId: string) {
    try {
      await prisma.twoFASettings.delete({ where: { userId } });
      return true;
    } catch {
      return false;
    }
  },

  async getDevices(userId: string) {
    return prisma.deviceSession.findMany({
      where: { userId },
      orderBy: { lastActive: "desc" },
    });
  },

  async touchDevice(data: {
    userId: string;
    deviceName: string;
    deviceType: string;
    location: string;
    ip: string;
    userAgent?: string;
  }) {
    const existing = data.userAgent
      ? await prisma.deviceSession.findFirst({
          where: { userId: data.userId, userAgent: data.userAgent, ip: data.ip },
        })
      : null;

    await prisma.deviceSession.updateMany({
      where: { userId: data.userId, isCurrent: true },
      data: { isCurrent: false },
    });

    if (existing) {
      return prisma.deviceSession.update({
        where: { id: existing.id },
        data: {
          isCurrent: true,
          lastActive: new Date(),
          deviceName: data.deviceName,
          deviceType: data.deviceType,
        },
      });
    }

    return prisma.deviceSession.create({
      data: {
        userId: data.userId,
        deviceName: data.deviceName,
        deviceType: data.deviceType,
        location: data.location,
        ip: data.ip,
        userAgent: data.userAgent,
        isCurrent: true,
      },
    });
  },

  async addDevice(data: {
    userId: string;
    deviceName: string;
    deviceType: string;
    location: string;
    ip: string;
    userAgent?: string;
  }) {
    // Mark all existing as non-current
    await prisma.deviceSession.updateMany({
      where: { userId: data.userId, isCurrent: true },
      data: { isCurrent: false },
    });

    return prisma.deviceSession.create({
      data: {
        userId: data.userId,
        deviceName: data.deviceName,
        deviceType: data.deviceType,
        location: data.location,
        ip: data.ip,
        userAgent: data.userAgent,
        isCurrent: true,
      },
    });
  },

  async revokeDevice(userId: string, sessionId: string) {
    try {
      await prisma.deviceSession.delete({
        where: { id: sessionId, userId },
      });
      return true;
    } catch {
      return false;
    }
  },

  async revokeAllOtherDevices(userId: string) {
    await prisma.deviceSession.deleteMany({
      where: { userId, isCurrent: false },
    });
  },
};

export function generateBackupCodes(): string[] {
  return Array.from({ length: 8 }, () =>
    randomBytes(4).toString("hex").toUpperCase(),
  );
}
