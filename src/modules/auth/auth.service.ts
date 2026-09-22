import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { emailService } from "../email/email.service.js";
import { authRepository } from "./auth.repository.js";
import type { ChangePasswordPayload, LoginPayload, SignupPayload, ForgotPasswordPayload, ResetPasswordPayload, UpdateProfilePayload } from "./auth.schema.js";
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

// --- Simple in-memory rate limiter for login attempts ---
// Tracks failed attempts per email. Locks for LOCKOUT_WINDOW_MS after MAX_ATTEMPTS.
const MAX_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const attemptStore = new Map<string, { count: number; firstAt: number; lockedUntil?: number }>();

function checkRateLimit(email: string) {
  const key = email.toLowerCase();
  const entry = attemptStore.get(key);

  if (entry?.lockedUntil && entry.lockedUntil > Date.now()) {
    const waitSec = Math.ceil((entry.lockedUntil - Date.now()) / 1000);
    const waitMin = Math.max(1, Math.ceil(waitSec / 60));
    throw new AuthError(
      `Too many login attempts. Please try again in ${waitMin} minute${waitMin > 1 ? "s" : ""}.`,
      429,
    );
  }
}

function recordFailedAttempt(email: string) {
  const key = email.toLowerCase();
  const now = Date.now();
  const entry = attemptStore.get(key);

  if (!entry || (entry.lockedUntil && entry.lockedUntil <= now)) {
    attemptStore.set(key, { count: 1, firstAt: now });
    return;
  }

  entry.count += 1;
  if (entry.count >= MAX_ATTEMPTS) {
    entry.lockedUntil = now + LOCKOUT_WINDOW_MS;
    logger.warn({ email }, "Login locked due to too many failed attempts");
  }
}

function clearAttempts(email: string) {
  attemptStore.delete(email.toLowerCase());
}

export const authService = {
  async signup(payload: SignupPayload): Promise<AuthResponse> {
    const existing = await authRepository.findByEmail(payload.email);
    if (existing) {
      throw new AuthError("An account with this email already exists. Sign in instead?", 409);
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
    checkRateLimit(payload.email);

    const user = await authRepository.findByEmail(payload.email);
    if (!user) {
      recordFailedAttempt(payload.email);
      throw new AuthError("No account found with this email address. Create one for free?", 404);
    }

    const valid = await bcrypt.compare(payload.password, user.passwordHash);
    if (!valid) {
      recordFailedAttempt(payload.email);
      throw new AuthError("Incorrect password. Try again or reset it.", 401);
    }

    clearAttempts(payload.email);

    const userRecord: UserRecord = {
      id: user.id,
      email: user.email,
      name: user.name,
      company: user.company,
      role: user.role,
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

  async updateProfile(userId: string, payload: UpdateProfilePayload): Promise<AuthResponse> {
    const current = await authRepository.findById(userId);
    if (!current) {
      throw new AuthError("User not found.", 404);
    }

    const email = payload.email.trim().toLowerCase();
    if (email !== current.email.toLowerCase()) {
      const taken = await authRepository.findByEmailInsensitive(email);
      if (taken && taken.id !== userId) {
        throw new AuthError("An account with this email already exists.", 409);
      }
    }

    const user = await authRepository.updateProfile(userId, {
      name: payload.name.trim(),
      email,
      company: payload.company?.trim() ? payload.company.trim() : null,
    });

    logger.info({ userId }, "Profile updated");

    return {
      user,
      token: signToken(user),
      expiresIn: env.JWT_EXPIRES_IN,
    };
  },

  async changePassword(userId: string, payload: ChangePasswordPayload): Promise<{ success: boolean }> {
    const user = await authRepository.findById(userId);
    if (!user) {
      throw new AuthError("User not found.", 404);
    }

    const valid = await bcrypt.compare(payload.currentPassword, user.passwordHash);
    if (!valid) {
      throw new AuthError("Current password is incorrect.", 401);
    }

    if (payload.currentPassword === payload.newPassword) {
      throw new AuthError("Choose a password that is different from your current one.", 400);
    }

    const passwordHash = await bcrypt.hash(payload.newPassword, env.BCRYPT_ROUNDS);
    await authRepository.updatePassword(userId, passwordHash);
    logger.info({ userId }, "Password changed");

    return { success: true };
  },

  async getUserById(id: string): Promise<UserRecord | null> {
    const user = await authRepository.findById(id);
    if (!user) return null;

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      company: user.company,
      role: user.role,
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

  async forgotPassword(payload: ForgotPasswordPayload): Promise<{ sent: boolean; devResetLink?: string }> {
    const user = await authRepository.findByEmail(payload.email);

    if (!user) {
      throw new AuthError("No account found with this email address. Create one for free?", 404);
    }

    // Generate a secure random token (32 bytes = 64 hex chars)
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

    await authRepository.setResetToken(user.id, tokenHash, expiresAt);

    const resetLink = `${env.FRONTEND_URL}/reset-password?token=${rawToken}`;

    const emailResult = await emailService.sendPasswordResetEmail(user.email, resetLink);

    logger.info({ userId: user.id, email: user.email, sent: emailResult.sent }, "Password reset requested");

    // In dev mode (no SMTP) or if email failed, return the link so it can be tested
    if (!emailResult.sent) {
      return { sent: false, devResetLink: resetLink };
    }

    return { sent: true };
  },

  async resetPassword(payload: ResetPasswordPayload): Promise<{ success: boolean }> {
    const tokenHash = crypto.createHash("sha256").update(payload.token).digest("hex");

    const user = await authRepository.findByResetToken(tokenHash);
    if (!user) {
      throw new AuthError("Invalid or expired reset token. Please request a new one.", 400);
    }

    if (user.resetTokenExpires && user.resetTokenExpires < new Date()) {
      // Clear expired token
      await authRepository.clearResetToken(user.id);
      throw new AuthError("This reset link has expired. Please request a new one.", 400);
    }

    const passwordHash = await bcrypt.hash(payload.password, env.BCRYPT_ROUNDS);
    await authRepository.updatePasswordAndClearToken(user.id, passwordHash);

    logger.info({ userId: user.id, email: user.email }, "Password reset completed");

    return { success: true };
  },
};
