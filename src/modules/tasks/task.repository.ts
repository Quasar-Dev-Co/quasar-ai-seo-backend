import { prisma } from "../../lib/prisma.js";
import type { TaskPriority, TaskStatus } from "@prisma/client";

export interface TaskCreateInput {
  userId: string;
  title: string;
  description: string;
  assignee: string;
  priority: TaskPriority;
  status: TaskStatus;
  workType: string;
  websiteUrl: string;
  dueDate: string;
  tags: string[];
}

export interface TaskUpdateInput {
  title?: string;
  description?: string;
  assignee?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  workType?: string;
  websiteUrl?: string;
  dueDate?: string;
  progress?: number;
  tags?: string[];
}

function mapTask(t: any) {
  return {
    id: t.id,
    userId: t.userId,
    title: t.title,
    description: t.description,
    assignee: t.assignee,
    priority: t.priority,
    status: t.status,
    workType: t.workType,
    websiteUrl: t.websiteUrl,
    dueDate: t.dueDate,
    progress: t.progress,
    tags: t.tags,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    comments: (t.comments ?? []).map((c: any) => ({
      id: c.id,
      taskId: c.taskId,
      author: c.author,
      message: c.message,
      createdAt: c.createdAt.toISOString(),
    })),
  };
}

export const taskRepository = {
  async findAllByUser(userId: string) {
    const tasks = await prisma.seoTask.findMany({
      where: { userId },
      include: { comments: { orderBy: { createdAt: "asc" } } },
      orderBy: { createdAt: "desc" },
    });
    return tasks.map(mapTask);
  },

  async findById(userId: string, taskId: string) {
    const task = await prisma.seoTask.findFirst({
      where: { id: taskId, userId },
      include: { comments: { orderBy: { createdAt: "asc" } } },
    });
    return task ? mapTask(task) : null;
  },

  async create(data: TaskCreateInput) {
    const task = await prisma.seoTask.create({
      data: {
        userId: data.userId,
        title: data.title,
        description: data.description,
        assignee: data.assignee,
        priority: data.priority,
        status: data.status,
        workType: data.workType,
        websiteUrl: data.websiteUrl,
        dueDate: data.dueDate,
        tags: data.tags,
      },
      include: { comments: true },
    });
    return mapTask(task);
  },

  async update(userId: string, taskId: string, data: TaskUpdateInput) {
    const task = await prisma.seoTask.updateMany({
      where: { id: taskId, userId },
      data,
    });
    if (task.count === 0) return null;
    return this.findById(userId, taskId);
  },

  async delete(userId: string, taskId: string) {
    const result = await prisma.seoTask.deleteMany({
      where: { id: taskId, userId },
    });
    return result.count > 0;
  },

  async addComment(userId: string, taskId: string, author: string, message: string) {
    const task = await prisma.seoTask.findFirst({
      where: { id: taskId, userId },
      select: { id: true },
    });
    if (!task) return null;

    const comment = await prisma.taskComment.create({
      data: { taskId, author, message },
    });
    return {
      id: comment.id,
      taskId: comment.taskId,
      author: comment.author,
      message: comment.message,
      createdAt: comment.createdAt.toISOString(),
    };
  },
};
