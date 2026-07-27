import { type TaskUpdateInput } from "./task.repository.js";
export declare class TaskServiceError extends Error {
    statusCode: number;
    constructor(message: string, statusCode?: number);
}
export declare const taskService: {
    getAllTasks(userId: string): Promise<{
        id: any;
        userId: any;
        title: any;
        description: any;
        assignee: any;
        priority: any;
        status: any;
        workType: any;
        websiteUrl: any;
        dueDate: any;
        progress: any;
        tags: any;
        createdAt: any;
        updatedAt: any;
        comments: any;
    }[]>;
    getTask(userId: string, taskId: string): Promise<{
        id: any;
        userId: any;
        title: any;
        description: any;
        assignee: any;
        priority: any;
        status: any;
        workType: any;
        websiteUrl: any;
        dueDate: any;
        progress: any;
        tags: any;
        createdAt: any;
        updatedAt: any;
        comments: any;
    }>;
    createTask(userId: string, data: {
        title: string;
        description?: string;
        assignee?: string;
        priority?: string;
        status?: string;
        workType?: string;
        websiteUrl?: string;
        dueDate?: string;
        tags?: string[];
    }): Promise<{
        id: any;
        userId: any;
        title: any;
        description: any;
        assignee: any;
        priority: any;
        status: any;
        workType: any;
        websiteUrl: any;
        dueDate: any;
        progress: any;
        tags: any;
        createdAt: any;
        updatedAt: any;
        comments: any;
    }>;
    updateTask(userId: string, taskId: string, data: TaskUpdateInput): Promise<{
        id: any;
        userId: any;
        title: any;
        description: any;
        assignee: any;
        priority: any;
        status: any;
        workType: any;
        websiteUrl: any;
        dueDate: any;
        progress: any;
        tags: any;
        createdAt: any;
        updatedAt: any;
        comments: any;
    } | null>;
    deleteTask(userId: string, taskId: string): Promise<{
        success: boolean;
    }>;
    addComment(userId: string, taskId: string, author: string, message: string): Promise<{
        id: string;
        taskId: string;
        author: string;
        message: string;
        createdAt: string;
    }>;
};
