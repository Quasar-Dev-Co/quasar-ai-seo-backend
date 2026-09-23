import { prisma } from "../../lib/prisma.js";
import type { UserRecord } from "../../types/auth.js";

function mapUser(user: {
  id: string;
  email: string;
  name: string;
  company: string | null;
  role: "user" | "super";
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
}): UserRecord {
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
  async findByEmail(email: string) {
    return prisma.user.findUnique({ where: { email } });
  },

  async findById(id: string) {
    return prisma.user.findUnique({ where: { id } });
  },

  async listAccounts() {
    return prisma.user.findMany({
      select: { id: true, name: true, email: true, role: true },
      orderBy: { name: "asc" },
    });
  },

  async findByResetToken(resetToken: string) {
    return prisma.user.findFirst({ where: { resetToken } });
  },

  async setResetToken(userId: string, resetToken: string, resetTokenExpires: Date) {
    await prisma.user.update({
      where: { id: userId },
      data: { resetToken, resetTokenExpires },
    });
  },

  async clearResetToken(userId: string) {
    await prisma.user.update({
      where: { id: userId },
      data: { resetToken: null, resetTokenExpires: null },
    });
  },

  async updatePasswordAndClearToken(userId: string, passwordHash: string) {
    await prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        resetToken: null,
        resetTokenExpires: null,
      },
    });
  },

  async findByEmailInsensitive(email: string) {
    return prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    });
  },

  async updateProfile(
    userId: string,
    data: { name: string; email: string; company: string | null },
  ): Promise<UserRecord> {
    const user = await prisma.user.update({
      where: { id: userId },
      data,
    });
    return mapUser(user);
  },

  async updatePassword(userId: string, passwordHash: string) {
    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
  },

  async create(data: {
    email: string;
    name: string;
    company?: string;
    passwordHash: string;
  }): Promise<UserRecord> {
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
