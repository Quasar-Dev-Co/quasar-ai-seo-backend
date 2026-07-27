import type { Request, Response } from "express";
export declare function createAuditController(request: Request, response: Response): Promise<void>;
export declare function listAuditsController(_request: Request, response: Response): Promise<void>;
export declare function getAuditController(request: Request, response: Response): Promise<void>;
export declare function deleteAuditController(request: Request, response: Response): Promise<void>;
