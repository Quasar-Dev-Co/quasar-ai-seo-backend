import { Queue, Worker } from "bullmq";
import { prisma } from "../lib/prisma.js";
import { logger } from "../config/logger.js";
import { env } from "../config/env.js";
import { insertImagesIntoBody } from "../lib/insert-blog-images.js";
import { runWithUsageContext } from "../lib/ai-usage.js";
import { assertImageSetup, generateBlogImages, resolveOpenAiKey } from "../lib/blog-images.js";

const connection = { url: env.REDIS_URL };

export const imageGenerationQueue = new Queue("image-generation", {
  connection,
  defaultJobOptions: {
    removeOnComplete: 100,
    removeOnFail: 200,
    attempts: 2,
    backoff: {
      type: "exponential",
      delay: 5000,
    },
  },
});

interface ImageGenerationJobData {
  jobId: string;
  imagePrompts: Array<{ placement: string; prompt: string }>;
  brandingId?: string;
  userId?: string;
}

export function startImageGenerationWorker() {
  const worker = new Worker<ImageGenerationJobData>(
    "image-generation",
    (job) => runWithUsageContext({ userId: job.data.userId, feature: "Post images" }, async () => {
      const { jobId, imagePrompts, brandingId, userId } = job.data;
      logger.info({ jobId, promptCount: imagePrompts.length }, "Processing image generation job");

      const generationJob = await prisma.generationJob.findUnique({ where: { id: jobId } });
      if (!generationJob || !generationJob.result) {
        logger.error({ jobId }, "Generation job not found or has no result");
        return;
      }

      const result = generationJob.result as {
        body: string;
        title: string;
        metaDescription: string;
        slug: string;
        headings: string[];
        imagePrompts: Array<{ placement: string; prompt: string }>;
        wordCount: number;
        readingTime: number;
      };

      // Always leave a final status on the job so the post page stops waiting,
      // whether images were made or not.
      const finish = async (images: Array<{ placement: string; url: string }>, errors: string[]) => {
        const latest = await prisma.generationJob.findUnique({ where: { id: jobId } });
        const current = (latest?.result as typeof result | null) ?? result;
        const imageStatus = images.length === 0 ? "failed" : errors.length > 0 ? "partial" : "done";
        const imageError = errors.length > 0 ? [...new Set(errors)].slice(0, 3).join(" ") : null;
        await prisma.generationJob.update({
          where: { id: jobId },
          data: {
            result: {
              ...current,
              body: images.length > 0 ? insertImagesIntoBody(current.body, images) : current.body,
              imageStatus,
              imageError,
            } as unknown as import("@prisma/client").Prisma.JsonObject,
          },
        });
        logger.info({ jobId, imageCount: images.length, imageStatus, imageError }, "Image generation job finished");
      };

      const openaiApiKey = await resolveOpenAiKey(userId);
      try {
        assertImageSetup(openaiApiKey);
      } catch (setupError) {
        await finish([], [setupError instanceof Error ? setupError.message : "Image setup is incomplete."]);
        return;
      }

      const { images, errors } = await generateBlogImages({
        userId,
        apiKey: openaiApiKey,
        brandingId,
        title: result.title,
        headings: result.headings,
        imagePrompts,
        jobId,
      });
      await finish(images, errors);
    }),
    {
      connection,
      concurrency: 1,
    }
  );

  worker.on("completed", (job) => {
    logger.info({ jobId: job.data.jobId }, "Image generation worker: job completed");
  });

  worker.on("failed", (job, err) => {
    logger.error({ jobId: job?.data.jobId, error: err.message }, "Image generation worker: job failed");
    // Once retries are used up, record the failure so the post page stops waiting.
    if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
    void (async () => {
      const gen = await prisma.generationJob.findUnique({ where: { id: job.data.jobId } });
      if (!gen?.result) return;
      await prisma.generationJob.update({
        where: { id: job.data.jobId },
        data: { result: { ...(gen.result as object), imageStatus: "failed", imageError: `Image generation crashed: ${err.message}` } as unknown as import("@prisma/client").Prisma.JsonObject },
      });
    })().catch(() => undefined);
  });

  logger.info("Image generation worker started");
  return worker;
}
