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
export declare const taskRepository: {
    findAllByUser(userId: string): Promise<{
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
    findById(userId: string, taskId: string): Promise<{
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
    create(data: TaskCreateInput): Promise<{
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
    update(userId: string, taskId: string, data: TaskUpdateInput): Promise<{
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
    delete(userId: string, taskId: string): Promise<boolean>;
    addComment(userId: string, taskId: string, author: string, message: string): Promise<{
        id: string;
        taskId: string;
        author: string;
        message: string;
        createdAt: string;
    } | null>;
};
