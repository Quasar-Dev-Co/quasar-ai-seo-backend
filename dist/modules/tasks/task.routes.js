import { Router } from "express";
import { getTasksController, getTaskController, createTaskController, updateTaskController, deleteTaskController, addCommentController, } from "./task.controller.js";
import { requireAuth } from "../auth/auth.middleware.js";
export const taskRouter = Router();
taskRouter.get("/", requireAuth, getTasksController);
taskRouter.get("/:id", requireAuth, getTaskController);
taskRouter.post("/", requireAuth, createTaskController);
taskRouter.patch("/:id", requireAuth, updateTaskController);
taskRouter.delete("/:id", requireAuth, deleteTaskController);
taskRouter.post("/:id/comments", requireAuth, addCommentController);
//# sourceMappingURL=task.routes.js.map