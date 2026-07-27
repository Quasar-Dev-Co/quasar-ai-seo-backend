export interface UserRecord {
    id: string;
    email: string;
    name: string;
    company: string | null;
    createdAt: string;
    updatedAt: string;
}
export interface AuthResponse {
    user: UserRecord;
    token: string;
    expiresIn: string;
}
export interface JwtPayload {
    sub: string;
    email: string;
    iat?: number;
    exp?: number;
}
