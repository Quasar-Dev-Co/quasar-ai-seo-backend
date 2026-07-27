import type { UserRecord } from "../../types/auth.js";
export declare const authRepository: {
    findByEmail(email: string): Promise<{
        name: string;
        id: string;
        email: string;
        company: string | null;
        passwordHash: string;
        createdAt: Date;
        updatedAt: Date;
    } | null>;
    findById(id: string): Promise<{
        name: string;
        id: string;
        email: string;
        company: string | null;
        passwordHash: string;
        createdAt: Date;
        updatedAt: Date;
    } | null>;
    create(data: {
        email: string;
        name: string;
        company?: string;
        passwordHash: string;
    }): Promise<UserRecord>;
};
