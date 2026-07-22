import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { authRepository } from "./auth.repository.js";
import type { LoginPayload, SignupPayload } from "./auth.schema.js";
import type { AuthResponse, JwtPayload, UserRecord } from "../../types/auth.js";

export class AuthError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "AuthError";
    this.statusCode = statusCode;
  }
}

function signToken(user: UserRecord): string {
  const payload: JwtPayload = { sub: user.id, email: user.email };
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"],
  });
}

export const authService = {
  async signup(payload: SignupPayload): Promise<AuthResponse> {
    const existing = await authRepository.findByEmail(payload.email);
    if (existing) {
      throw new AuthError("An account with this email already exists.", 409);
    }

    const passwordHash = await bcrypt.hash(payload.password, env.BCRYPT_ROUNDS);
    const user = await authRepository.create({
      email: payload.email,
      name: payload.name,
      company: payload.company,
      passwordHash,
    });

    logger.info({ userId: user.id, email: user.email }, "User signed up");

    return {
      user,
      token: signToken(user),
      expiresIn: env.JWT_EXPIRES_IN,
    };
  },

  async login(payload: LoginPayload): Promise<AuthResponse> {
    const user = await authRepository.findByEmail(payload.email);
    if (!user) {
      throw new AuthError("Invalid email or password.", 401);
    }

    const valid = await bcrypt.compare(payload.password, user.passwordHash);
    if (!valid) {
      throw new AuthError("Invalid email or password.", 401);
    }

    const userRecord: UserRecord = {
      id: user.id,
      email: user.email,
      name: user.name,
      company: user.company,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };

    logger.info({ userId: user.id, email: user.email }, "User logged in");

    return {
      user: userRecord,
      token: signToken(userRecord),
      expiresIn: env.JWT_EXPIRES_IN,
    };
  },

  async getUserById(id: string): Promise<UserRecord | null> {
    const user = await authRepository.findById(id);
    if (!user) return null;

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      company: user.company,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  },

  verifyToken(token: string): JwtPayload {
    try {
      return jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    } catch {
      throw new AuthError("Invalid or expired token.", 401);
    }
  },
};
