import { Router } from "express";
import { getTwoFAController, toggleTwoFAController, getDevicesController, revokeDeviceController, } from "./security.controller.js";
import { requireAuth } from "../auth/auth.middleware.js";
export const securityRouter = Router();
securityRouter.get("/2fa", requireAuth, getTwoFAController);
securityRouter.post("/2fa", requireAuth, toggleTwoFAController);
securityRouter.get("/devices", requireAuth, getDevicesController);
securityRouter.delete("/devices", requireAuth, revokeDeviceController);
//# sourceMappingURL=security.routes.js.map