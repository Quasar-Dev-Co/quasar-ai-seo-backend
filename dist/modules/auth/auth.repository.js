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