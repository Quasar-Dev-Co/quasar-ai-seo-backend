import type { ChangePasswordPayload, LoginPayload, SignupPayload, ForgotPasswordPayload, ResetPasswordPayload, UpdateProfilePayload } from "./auth.schema.js";
import type { AuthResponse, JwtPayload, UserRecord } from "../../types/auth.js";
export declare class AuthError extends Error {
    statusCode: number;
    constructor(message: string, statusCode?: number);
}
export declare const authService: {
    signup(payload: SignupPayload): Promise<AuthResponse>;
    login(payload: LoginPayload): Promise<AuthResponse>;
    updateProfile(userId: string, payload: UpdateProfilePayload): Promise<AuthResponse>;
    changePassword(userId: string, payload: ChangePasswordPayload): Promise<{
        success: boolean;
    }>;
    getUserById(id: string): Promise<UserRecord | null>;
    verifyToken(token: string): JwtPayload;
    forgotPassword(payload: ForgotPasswordPayload): Promise<{
        sent: boolean;
        devResetLink?: string;
    }>;
    resetPassword(payload: ResetPasswordPayload): Promise<{
        success: boolean;
    }>;
};
