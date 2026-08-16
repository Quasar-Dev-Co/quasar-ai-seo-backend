import type { Request, Response } from "express";
type MulterFile = {
    originalname: string;
    buffer: Buffer;
    mimetype: string;
};
type MulterRequest = Request & {
    file?: MulterFile;
};
export declare function getBrandingsController(request: Request, response: Response): Promise<void>;
export declare function getBrandingController(request: Request, response: Response): Promise<void>;
export declare function createBrandingController(request: Request, response: Response): Promise<void>;
export declare function updateBrandingController(request: Request, response: Response): Promise<void>;
export declare function deleteBrandingController(request: Request, response: Response): Promise<void>;
export declare function uploadLogoController(request: MulterRequest, response: Response): Promise<void>;
export declare function extractBrandInfoController(request: Request, response: Response): Promise<void>;
export declare function serveLogoController(request: Request, response: Response): Promise<void>;
export {};
