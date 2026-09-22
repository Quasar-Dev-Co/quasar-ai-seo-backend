import type { NextFunction, Request, Response } from "express";

import { authRepository } from "./auth.repository.js";
import { authService } from "./auth.service.js";
import type { JwtPayload } from "../../types/auth.js";

declare module "express-serve-static-core" {
  interface Request {
    user?: JwtPayload;
  }
}

function extractToken(request: Request): string | null {
  const header = request.headers.authorization;
  if (!header) return null;

  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) return null;

  return token;
}

export async function requireAuth(request: Request, response: Response, next: NextFunction) {
  const token = extractToken(request);
  if (!token) {
    response.status(401).json({ message: "Authentication required. Provide a Bearer token." });
    return;
  }

  try {
    const payload = authService.verifyToken(token);
    request.user = payload;
    next();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Authentication failed.";
    response.status(401).json({ message });
  }
}

export async function requireSuperUser(request: Request, response: Response, next: NextFunction) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const user = await authRepository.findById(request.user.sub);
  if (!user || user.role !== "super") {
    response.status(403).json({ message: "Only the super user can change this." });
    return;
  }

  next();
}

export function optionalAuth(request: Request, _response: Response, next: NextFunction) {
  const token = extractToken(request);
  if (token) {
    try {
      const payload = authService.verifyToken(token);
      request.user = payload;
    } catch {
      // Token is invalid but we don't block the request for optional auth
    }
  }
  next();
}
