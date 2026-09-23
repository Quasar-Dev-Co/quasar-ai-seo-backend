import { logger } from "../../config/logger.js";
import { authRepository } from "../auth/auth.repository.js";
import { taskRepository, type TaskCreateInput, type TaskUpdateInput } from "./task.repository.js";
import type { TaskPriority, TaskStatus } from "@prisma/client";

export class TaskServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "TaskServiceError";
    this.statusCode = statusCode;
  }
}

const validPriorities: TaskPriority[] = ["low", "medium", "high", "urgent"];
const validStatuses: TaskStatus[] = ["todo", "in_progress", "review", "done"];

type Viewer = { id: string; email: string; name: string; role: "user" | "super" };

function assigneeEmail(assignee: string): string {
  const match = assignee.match(/<([^>]+)>/);
  if (match) return match[1].trim().toLowerCase();
  if (assignee.includes("@")) return assignee.trim().toLowerCase();
  return "";
}

function formatAssignee(user: { name: string; email: string }): string {
  const name = user.name.trim();
  const email = user.email.trim();
  return name ? `${name} <${email}>` : email;
}

function isAssignedToUser(assignee: string, user: { email: string; name: string }): boolean {
  if (!assignee.trim()) return false;
  const email = assigneeEmail(assignee);
  if (email) return email === user.email.trim().toLowerCase();
  return assignee.trim().toLowerCase() === user.name.trim().toLowerCase();
}

async function loadViewer(userId: string): Promise<Viewer> {
  const user = await authRepository.findById(userId);
  if (!user) throw new TaskServiceError("Not authenticated.", 401);
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

async function resolveAssignee(input: { assigneeId?: string; assignee?: string }): Promise<string> {
  if (input.assigneeId) {
    const user = await authRepository.findById(input.assigneeId);
    if (!user) throw new TaskServiceError("Assigned user was not found.", 400);
    return formatAssignee(user);
  }

  const raw = (input.assignee ?? "").trim();
  if (!raw) return "";

  const email = assigneeEmail(raw);
  if (email) {
    const user = await authRepository.findByEmailInsensitive(email);
    if (!user) throw new TaskServiceError("Assigned user was not found.", 400);
    return formatAssignee(user);
  }

  const accounts = await authRepository.listAccounts();
  const matches = accounts.filter((account) => account.name.trim().toLowerCase() === raw.toLowerCase());
  if (matches.length === 1) return formatAssignee(matches[0]);
  throw new TaskServiceError("Choose a user from the list.", 400);
}

export const taskService = {
  async getAllTasks(viewerId: string) {
    const viewer = await loadViewer(viewerId);
    const tasks = await taskRepository.findAll();
    if (viewer.role === "super") return tasks;
    return tasks.filter((task) => isAssignedToUser(task.assignee, viewer));
  },

  async getTask(taskId: string, viewerId: string) {
    const viewer = await loadViewer(viewerId);
    const task = await taskRepository.findById(taskId);
    if (!task || (viewer.role !== "super" && !isAssignedToUser(task.assignee, viewer))) {
      throw new TaskServiceError("Task not found.", 404);
    }
    return task;
  },

  async createTask(userId: string, data: {
    title: string;
    description?: string;
    assignee?: string;
    assigneeId?: string;
    priority?: string;
    status?: string;
    workType?: string;
    websiteUrl?: string;
    dueDate?: string;
    tags?: string[];
  }) {
    if (!data.title || data.title.trim().length === 0) {
      throw new TaskServiceError("Title is required.", 400);
    }

    const priority = (validPriorities.includes(data.priority as TaskPriority)
      ? data.priority
      : "medium") as TaskPriority;

    const status = (validStatuses.includes(data.status as TaskStatus)
      ? data.status
      : "todo") as TaskStatus;

    const assignee = await resolveAssignee({ assigneeId: data.assigneeId, assignee: data.assignee });

    const input: TaskCreateInput = {
      userId,
      title: data.title.trim(),
      description: data.description ?? "",
      assignee,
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

  async updateTask(taskId: string, data: TaskUpdateInput & { assigneeId?: string }) {
    const existing = await taskRepository.findById(taskId);
    if (!existing) {
      throw new TaskServiceError("Task not found.", 404);
    }

    if (data.priority && !validPriorities.includes(data.priority)) {
      throw new TaskServiceError("Invalid priority.", 400);
    }

    if (data.status && !validStatuses.includes(data.status)) {
      throw new TaskServiceError("Invalid status.", 400);
    }

    const updateData: TaskUpdateInput = {};
    if (data.title !== undefined) updateData.title = data.title;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.assigneeId !== undefined || data.assignee !== undefined) {
      updateData.assignee = await resolveAssignee({ assigneeId: data.assigneeId, assignee: data.assignee });
    }
    if (data.priority !== undefined) updateData.priority = data.priority;
    if (data.status !== undefined) {
      updateData.status = data.status;
      updateData.progress = data.status === "done" ? 100 : existing.progress;
    }
    if (data.workType !== undefined) updateData.workType = data.workType;
    if (data.websiteUrl !== undefined) updateData.websiteUrl = data.websiteUrl;
    if (data.dueDate !== undefined) updateData.dueDate = data.dueDate;
    if (data.progress !== undefined) updateData.progress = data.progress;
    if (data.tags !== undefined) updateData.tags = data.tags;

    return taskRepository.update(taskId, updateData);
  },

  async deleteTask(taskId: string) {
    const deleted = await taskRepository.delete(taskId);
    if (!deleted) {
      throw new TaskServiceError("Task not found.", 404);
    }
    return { success: true };
  },

  async addComment(taskId: string, author: string, message: string) {
    if (!message || message.trim().length === 0) {
      throw new TaskServiceError("Comment message is required.", 400);
    }
    const comment = await taskRepository.addComment(taskId, author, message.trim());
    if (!comment) {
      throw new TaskServiceError("Task not found.", 404);
    }
    return comment;
  },
};
