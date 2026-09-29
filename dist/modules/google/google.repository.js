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
async function getSharedUserId() {
    const superUser = await prisma.user.findFirst({
        where: { role: "super" },
        orderBy: { createdAt: "asc" },
        select: { id: true },
    });
    return superUser?.id ?? null;
}
export const googleRepository = {
    async getConnection(_userId) {
        const sharedId = await getSharedUserId();
        if (!sharedId)
            return null;
        return prisma.googleConnection.findUnique({ where: { userId: sharedId } });
    },
    async getSharedConnection() {
        const sharedId = await getSharedUserId();
        if (!sharedId)
            return null;
        return prisma.googleConnection.findUnique({ where: { userId: sharedId } });
    },
    async getSharedUserId() {
        return getSharedUserId();
    },
    async upsertConnection(data) {
        const sharedId = (await getSharedUserId()) ?? data.userId;
        const conn = await prisma.googleConnection.upsert({
            where: { userId: sharedId },
            create: {
                ...data,
                userId: sharedId,
            },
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
    async deleteAllConnections() {
        const result = await prisma.googleConnection.deleteMany({});
        return result.count > 0;
    },
    async createSheetRecord(data) {
        const sharedId = (await getSharedUserId()) ?? data.userId;
        return prisma.googleSheetRecord.create({ data: { ...data, userId: sharedId } });
    },
    async getSheetRecords(_userId) {
        const sharedId = await getSharedUserId();
        if (!sharedId)
            return [];
        return prisma.googleSheetRecord.findMany({
            where: { userId: sharedId },
            orderBy: { createdAt: "desc" },
        });
    },
    async deleteSheetRecord(_userId, spreadsheetId) {
        const sharedId = await getSharedUserId();
        if (!sharedId)
            return false;
        try {
            await prisma.googleSheetRecord.deleteMany({
                where: { userId: sharedId, spreadsheetId },
            });
            return true;
        }
        catch {
            return false;
        }
    },
};
//# sourceMappingURL=google.repository.js.map