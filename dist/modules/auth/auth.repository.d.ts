import type { UserRecord } from "../../types/auth.js";
export declare const authRepository: {
    findByEmail(email: string): Promise<{
        name: string;
        id: string;
        email: string;
        company: string | null;
        passwordHash: string;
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
        resetToken: string | null;
        resetTokenExpires: Date | null;
        createdAt: Date;
        updatedAt: Date;
    } | null>;
    findByResetToken(resetToken: string): Promise<{
        name: string;
        id: string;
        email: string;
        company: string | null;
        passwordHash: string;
        resetToken: string | null;
        resetTokenExpires: Date | null;
        createdAt: Date;
        updatedAt: Date;
    } | null>;
    setResetToken(userId: string, resetToken: string, resetTokenExpires: Date): Promise<void>;
    clearResetToken(userId: string): Promise<void>;
    updatePasswordAndClearToken(userId: string, passwordHash: string): Promise<void>;
    create(data: {
        email: string;
        name: string;
        company?: string;
        passwordHash: string;
    }): Promise<UserRecord>;
};
