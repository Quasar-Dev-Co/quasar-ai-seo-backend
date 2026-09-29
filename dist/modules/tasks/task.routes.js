import { Router } from "express";
import { getTasksController, getTaskController, createTaskController, updateTaskController, deleteTaskController, addCommentController, } from "./task.controller.js";
import { requireAuth, requireSuperUser } from "../auth/auth.middleware.js";
export const taskRouter = Router();
taskRouter.get("/", requireAuth, getTasksController);
taskRouter.get("/:id", requireAuth, getTaskController);
taskRouter.post("/", requireAuth, requireSuperUser, createTaskController);
taskRouter.patch("/:id", requireAuth, requireSuperUser, updateTaskController);
taskRouter.delete("/:id", requireAuth, requireSuperUser, deleteTaskController);
taskRouter.post("/:id/comments", requireAuth, requireSuperUser, addCommentController);
//# sourceMappingURL=task.routes.js.map