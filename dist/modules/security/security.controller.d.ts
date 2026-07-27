import type { Request, Response } from "express";
export declare function getTwoFAController(request: Request, response: Response): Promise<void>;
export declare function toggleTwoFAController(request: Request, response: Response): Promise<void>;
export declare function getDevicesController(request: Request, response: Response): Promise<void>;
export declare function revokeDeviceController(request: Request, response: Response): Promise<void>;
