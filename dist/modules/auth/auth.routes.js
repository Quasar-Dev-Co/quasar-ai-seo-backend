import { Router } from "express";
import { forgotPasswordController, loginController, meController, resetPasswordController, signupController } from "./auth.controller.js";
import { requireAuth } from "./auth.middleware.js";
export const authRouter = Router();
authRouter.post("/signup", signupController);
authRouter.post("/login", loginController);
authRouter.post("/forgot-password", forgotPasswordController);
authRouter.post("/reset-password", resetPasswordController);
authRouter.get("/me", requireAuth, meController);
//# sourceMappingURL=auth.routes.js.map