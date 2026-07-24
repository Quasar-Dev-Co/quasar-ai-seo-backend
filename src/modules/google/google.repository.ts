import { prisma } from "../../lib/prisma.js";
import type { GoogleConnectionRecord } from "./google.types.js";

function mapConnection(conn: {
  id: string;
  userId: string;
  email: string;
  scope: string;
  connectedAt: Date;
  updatedAt: Date;
}): GoogleConnectionRecord {
  return {
    id: conn.id,
    userId: conn.userId,
    email: conn.email,
    scope: conn.scope,
    connectedAt: conn.connectedAt.toISOString(),
    updatedAt: conn.updatedAt.toISOString(),
  };
}

export const googleRepository = {
  async getConnection(userId: string) {
    return prisma.googleConnection.findUnique({ where: { userId } });
  },

  async upsertConnection(data: {
    userId: string;
    email: string;
    accessToken: string;
    refreshToken: string;
    tokenExpiry: Date;
    scope: string;
  }) {
    const conn = await prisma.googleConnection.upsert({
      where: { userId: data.userId },
      create: data,
      update: {
        email: data.email,
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        tokenExpiry: data.tokenExpiry,
        scope: data.scope,
      },
    });
    return mapConnection(conn);
  },

  async deleteConnection(userId: string) {
    try {
      await prisma.googleConnection.delete({ where: { userId } });
      return true;
    } catch {
      return false;
    }
  },

  async createSheetRecord(data: {
    userId: string;
    spreadsheetId: string;
    title: string;
    spreadsheetUrl: string;
    sheetTabName: string;
    locale: string;
    timeZone: string;
  }) {
    return prisma.googleSheetRecord.create({ data });
  },

  async getSheetRecords(userId: string) {
    return prisma.googleSheetRecord.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
  },

  async deleteSheetRecord(userId: string, spreadsheetId: string) {
    try {
      await prisma.googleSheetRecord.deleteMany({
        where: { userId, spreadsheetId },
      });
      return true;
    } catch {
      return false;
    }
  },
};
