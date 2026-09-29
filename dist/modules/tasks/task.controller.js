import { taskService } from "./task.service.js";
import { TaskServiceError } from "./task.service.js";
export async function getTasksController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const tasks = await taskService.getAllTasks(request.user.sub);
        response.json({ tasks });
    }
    catch (error) {
        if (error instanceof TaskServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function getTaskController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const task = await taskService.getTask(request.user.sub, String(request.params.id));
        response.json({ task });
    }
    catch (error) {
        if (error instanceof TaskServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function createTaskController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const task = await taskService.createTask(request.user.sub, request.body);
        response.status(201).json({ task });
    }
    catch (error) {
        if (error instanceof TaskServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function updateTaskController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const task = await taskService.updateTask(request.user.sub, String(request.params.id), request.body);
        response.json({ task });
    }
    catch (error) {
        if (error instanceof TaskServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function deleteTaskController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const result = await taskService.deleteTask(request.user.sub, String(request.params.id));
        response.json(result);
    }
    catch (error) {
        if (error instanceof TaskServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function addCommentController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { author, message } = request.body;
    if (!author) {
        response.status(400).json({ message: "Author is required." });
        return;
    }
    try {
        const comment = await taskService.addComment(request.user.sub, String(request.params.id), author, message ?? "");
        response.status(201).json({ comment });
    }
    catch (error) {
        if (error instanceof TaskServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
//# sourceMappingURL=task.controller.js.map