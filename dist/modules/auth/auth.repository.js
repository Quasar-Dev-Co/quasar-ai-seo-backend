import { prisma } from "../../lib/prisma.js";
function mapUser(user) {
    return {
        id: user.id,
        email: user.email,
        name: user.name,
        company: user.company,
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