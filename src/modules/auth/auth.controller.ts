import type { Request, Response } from "express";

import { authService } from "./auth.service.js";
import type { AuthError } from "./auth.service.js";
import { forgotPasswordSchema, loginSchema, resetPasswordSchema, signupSchema } from "./auth.schema.js";

export async function signupController(request: Request, response: Response) {
  const payload = signupSchema.parse(request.body);
  const result = await authService.signup(payload);

  response.status(201).json(result);
}

export async function loginController(request: Request, response: Response) {
  const payload = loginSchema.parse(request.body);
  const result = await authService.login(payload);

  response.json(result);
}

export async function forgotPasswordController(request: Request, response: Response) {
  const payload = forgotPasswordSchema.parse(request.body);
  const result = await authService.forgotPassword(payload);

  response.json({
    message: "If an account exists with this email, a password reset link has been sent.",
    ...result,
  });
}

export async function resetPasswordController(request: Request, response: Response) {
  const payload = resetPasswordSchema.parse(request.body);
  const result = await authService.resetPassword(payload);

  response.json({
    message: "Your password has been reset successfully. You can now sign in.",
    ...result,
  });
}

export async function meController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const user = await authService.getUserById(request.user.sub);
  if (!user) {
    response.status(404).json({ message: "User not found." });
    return;
  }

  response.json({ user });
}

export function handleAuthError(error: unknown, response: Response): boolean {
  if (error instanceof Error && error.name === "AuthError") {
    const authError = error as AuthError;
    response.status(authError.statusCode).json({ message: authError.message });
    return true;
  }
  return false;
}
