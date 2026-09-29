import type { NextFunction, Request, Response } from "express";
import type { JwtPayload } from "../../types/auth.js";
declare module "express-serve-static-core" {
    interface Request {
        user?: JwtPayload;
    }
}
export declare function requireAuth(request: Request, response: Response, next: NextFunction): Promise<void>;
export declare function requireSuperUser(request: Request, response: Response, next: NextFunction): Promise<void>;
export declare function optionalAuth(request: Request, _response: Response, next: NextFunction): void;
