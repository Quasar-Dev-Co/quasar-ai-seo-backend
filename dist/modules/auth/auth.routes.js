import { Router } from "express";
import { loginController, meController, signupController } from "./auth.controller.js";
import { requireAuth } from "./auth.middleware.js";
export const authRouter = Router();
authRouter.post("/signup", signupController);
authRouter.post("/login", loginController);
authRouter.get("/me", requireAuth, meController);
//# sourceMappingURL=auth.routes.js.map