import { prisma } from "../../lib/prisma.js";
function mapUser(user) {
    return {
        id: user.id,
        email: user.email,
        name: user.name,
        company: user.company,
        role: user.role,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
    };
}
export const authRepository = {
    async findByEmail(email) {
        return prisma.user.findUnique({ where: { email } });
    },
    async findById(id) {
        return prisma.user.findUnique({ where: { id } });
    },
    async listAccounts() {
        return prisma.user.findMany({
            select: { id: true, name: true, email: true, role: true },
            orderBy: { name: "asc" },
        });
    },
    async findByResetToken(resetToken) {
        return prisma.user.findFirst({ where: { resetToken } });
    },
    async setResetToken(userId, resetToken, resetTokenExpires) {
        await prisma.user.update({
            where: { id: userId },
            data: { resetToken, resetTokenExpires },
        });
    },
    async clearResetToken(userId) {
        await prisma.user.update({
            where: { id: userId },
            data: { resetToken: null, resetTokenExpires: null },
        });
    },
    async updatePasswordAndClearToken(userId, passwordHash) {
        await prisma.user.update({
            where: { id: userId },
            data: {
                passwordHash,
                resetToken: null,
                resetTokenExpires: null,
            },
        });
    },
    async findByEmailInsensitive(email) {
        return prisma.user.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
        });
    },
    async updateProfile(userId, data) {
        const user = await prisma.user.update({
            where: { id: userId },
            data,
        });
        return mapUser(user);
    },
    async updatePassword(userId, passwordHash) {
        await prisma.user.update({
            where: { id: userId },
            data: { passwordHash },
        });
    },
    async create(data) {
        const user = await prisma.user.create({
            data: {
                email: data.email,
                name: data.name,
                company: data.company ?? null,
                passwordHash: data.passwordHash,
            },
        });
        return mapUser(user);
    },
};
//# sourceMappingURL=auth.repository.js.map