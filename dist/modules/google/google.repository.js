import { prisma } from "../../lib/prisma.js";
function mapConnection(conn) {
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
    async getConnection(userId) {
        return prisma.googleConnection.findUnique({ where: { userId } });
    },
    async upsertConnection(data) {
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
    async deleteConnection(userId) {
        try {
            await prisma.googleConnection.delete({ where: { userId } });
            return true;
        }
        catch {
            return false;
        }
    },
    async createSheetRecord(data) {
        return prisma.googleSheetRecord.create({ data });
    },
    async getSheetRecords(userId) {
        return prisma.googleSheetRecord.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
        });
    },
    async deleteSheetRecord(userId, spreadsheetId) {
        try {
            await prisma.googleSheetRecord.deleteMany({
                where: { userId, spreadsheetId },
            });
            return true;
        }
        catch {
            return false;
        }
    },
};
//# sourceMappingURL=google.repository.js.map