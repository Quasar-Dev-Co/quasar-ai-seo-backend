import { logger } from "../../config/logger.js";
import { taskRepository } from "./task.repository.js";
export class TaskServiceError extends Error {
    statusCode;
    constructor(message, statusCode = 400) {
        super(message);
        this.name = "TaskServiceError";
        this.statusCode = statusCode;
    }
}
const validPriorities = ["low", "medium", "high", "urgent"];
const validStatuses = ["todo", "in_progress", "review", "done"];
export const taskService = {
    async getAllTasks(userId) {
        return taskRepository.findAllByUser(userId);
    },
    async getTask(userId, taskId) {
        const task = await taskRepository.findById(userId, taskId);
        if (!task) {
            throw new TaskServiceError("Task not found.", 404);
        }
        return task;
    },
    async createTask(userId, data) {
        if (!data.title || data.title.trim().length === 0) {
            throw new TaskServiceError("Title is required.", 400);
        }
        const priority = (validPriorities.includes(data.priority)
            ? data.priority
            : "medium");
        const status = (validStatuses.includes(data.status)
            ? data.status
            : "todo");
        const input = {
            userId,
            title: data.title.trim(),
            description: data.description ?? "",
            assignee: data.assignee ?? "",
            priority,
            status,
            workType: data.workType ?? "Technical SEO",
            websiteUrl: data.websiteUrl ?? "",
            dueDate: data.dueDate ?? "",
            tags: data.tags ?? [],
        };
        logger.info({ userId, title: input.title }, "Task created");
        return taskRepository.create(input);
    },
    async updateTask(userId, taskId, data) {
        const existing = await taskRepository.findById(userId, taskId);
        if (!existing) {
            throw new TaskServiceError("Task not found.", 404);
        }
        if (data.priority && !validPriorities.includes(data.priority)) {
            throw new TaskServiceError("Invalid priority.", 400);
        }
        if (data.status && !validStatuses.includes(data.status)) {
            throw new TaskServiceError("Invalid status.", 400);
        }
        const updateData = {};
        if (data.title !== undefined)
            updateData.title = data.title;
        if (data.description !== undefined)
            updateData.description = data.description;
        if (data.assignee !== undefined)
            updateData.assignee = data.assignee;
        if (data.priority !== undefined)
            updateData.priority = data.priority;
        if (data.status !== undefined) {
            updateData.status = data.status;
            updateData.progress = data.status === "done" ? 100 : existing.progress;
        }
        if (data.workType !== undefined)
            updateData.workType = data.workType;
        if (data.websiteUrl !== undefined)
            updateData.websiteUrl = data.websiteUrl;
        if (data.dueDate !== undefined)
            updateData.dueDate = data.dueDate;
        if (data.progress !== undefined)
            updateData.progress = data.progress;
        if (data.tags !== undefined)
            updateData.tags = data.tags;
        return taskRepository.update(userId, taskId, updateData);
    },
    async deleteTask(userId, taskId) {
        const deleted = await taskRepository.delete(userId, taskId);
        if (!deleted) {
            throw new TaskServiceError("Task not found.", 404);
        }
        return { success: true };
    },
    async addComment(userId, taskId, author, message) {
        if (!message || message.trim().length === 0) {
            throw new TaskServiceError("Comment message is required.", 400);
        }
        const comment = await taskRepository.addComment(userId, taskId, author, message.trim());
        if (!comment) {
            throw new TaskServiceError("Task not found.", 404);
        }
        return comment;
    },
};
//# sourceMappingURL=task.service.js.map