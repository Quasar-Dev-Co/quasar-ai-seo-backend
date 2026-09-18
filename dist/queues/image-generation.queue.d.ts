import { Queue, Worker } from "bullmq";
export declare const imageGenerationQueue: Queue<any, any, string, any, any, string>;
interface ImageGenerationJobData {
    jobId: string;
    imagePrompts: Array<{
        placement: string;
        prompt: string;
    }>;
    brandingId?: string;
    userId?: string;
}
export declare function startImageGenerationWorker(): Worker<ImageGenerationJobData, any, string>;
export {};
