import { Router } from "express";
import { changePasswordController, forgotPasswordController, listAccountsController, loginController, meController, resetPasswordController, signupController, updateProfileController } from "./auth.controller.js";
import { requireAuth, requireSuperUser } from "./auth.middleware.js";
export const authRouter = Router();
authRouter.post("/signup", signupController);
authRouter.post("/login", loginController);
authRouter.post("/forgot-password", forgotPasswordController);
authRouter.post("/reset-password", resetPasswordController);
authRouter.get("/me", requireAuth, meController);
authRouter.get("/accounts", requireAuth, requireSuperUser, listAccountsController);
authRouter.patch("/profile", requireAuth, updateProfileController);
authRouter.post("/change-password", requireAuth, changePasswordController);
//# sourceMappingURL=auth.routes.js.map