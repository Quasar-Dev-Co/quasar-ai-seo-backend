import { Router } from "express";
import multer from "multer";
import { getBrandingsController, getBrandingController, createBrandingController, updateBrandingController, deleteBrandingController, uploadLogoController, serveLogoController, extractBrandInfoController, } from "./branding.controller.js";
import { requireAuth } from "../auth/auth.middleware.js";
export const brandingRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
brandingRouter.get("/", requireAuth, getBrandingsController);
brandingRouter.get("/:id", requireAuth, getBrandingController);
brandingRouter.post("/", requireAuth, createBrandingController);
brandingRouter.patch("/:id", requireAuth, updateBrandingController);
brandingRouter.delete("/:id", requireAuth, deleteBrandingController);
brandingRouter.post("/extract", requireAuth, extractBrandInfoController);
brandingRouter.post("/upload-logo", requireAuth, upload.single("logo"), uploadLogoController);
brandingRouter.get("/logos/:filename", serveLogoController);
//# sourceMappingURL=branding.routes.js.map