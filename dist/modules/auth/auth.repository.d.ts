import type { UserRecord } from "../../types/auth.js";
export declare const authRepository: {
    findByEmail(email: string): Promise<{
        name: string;
        id: string;
        email: string;
        company: string | null;
        passwordHash: string;
        role: import("@prisma/client").$Enums.UserRole;
        resetToken: string | null;
        resetTokenExpires: Date | null;
        createdAt: Date;
        updatedAt: Date;
    } | null>;
    findById(id: string): Promise<{
        name: string;
        id: string;
        email: string;
        company: string | null;
        passwordHash: string;
        role: import("@prisma/client").$Enums.UserRole;
        resetToken: string | null;
        resetTokenExpires: Date | null;
        createdAt: Date;
        updatedAt: Date;
    } | null>;
    listAccounts(): Promise<{
        name: string;
        id: string;
        email: string;
        role: import("@prisma/client").$Enums.UserRole;
    }[]>;
    findByResetToken(resetToken: string): Promise<{
        name: string;
        id: string;
        email: string;
        company: string | null;
        passwordHash: string;
        role: import("@prisma/client").$Enums.UserRole;
        resetToken: string | null;
        resetTokenExpires: Date | null;
        createdAt: Date;
        updatedAt: Date;
    } | null>;
    setResetToken(userId: string, resetToken: string, resetTokenExpires: Date): Promise<void>;
    clearResetToken(userId: string): Promise<void>;
    updatePasswordAndClearToken(userId: string, passwordHash: string): Promise<void>;
    findByEmailInsensitive(email: string): Promise<{
        name: string;
        id: string;
        email: string;
        company: string | null;
        passwordHash: string;
        role: import("@prisma/client").$Enums.UserRole;
        resetToken: string | null;
        resetTokenExpires: Date | null;
        createdAt: Date;
        updatedAt: Date;
    } | null>;
    updateProfile(userId: string, data: {
        name: string;
        email: string;
        company: string | null;
    }): Promise<UserRecord>;
    updatePassword(userId: string, passwordHash: string): Promise<void>;
    create(data: {
        email: string;
        name: string;
        company?: string;
        passwordHash: string;
    }): Promise<UserRecord>;
};
