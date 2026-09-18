import type { Request, Response } from "express";
export declare function signupController(request: Request, response: Response): Promise<void>;
export declare function loginController(request: Request, response: Response): Promise<void>;
export declare function forgotPasswordController(request: Request, response: Response): Promise<void>;
export declare function resetPasswordController(request: Request, response: Response): Promise<void>;
export declare function meController(request: Request, response: Response): Promise<void>;
export declare function handleAuthError(error: unknown, response: Response): boolean;
