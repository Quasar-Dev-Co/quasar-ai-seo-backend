import type { LoginPayload, SignupPayload } from "./auth.schema.js";
import type { AuthResponse, JwtPayload, UserRecord } from "../../types/auth.js";
export declare class AuthError extends Error {
    statusCode: number;
    constructor(message: string, statusCode?: number);
}
export declare const authService: {
    signup(payload: SignupPayload): Promise<AuthResponse>;
    login(payload: LoginPayload): Promise<AuthResponse>;
    getUserById(id: string): Promise<UserRecord | null>;
    verifyToken(token: string): JwtPayload;
};
