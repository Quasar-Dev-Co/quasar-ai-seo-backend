import { Queue, Worker } from "bullmq";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { prisma } from "../lib/prisma.js";
import { logger } from "../config/logger.js";
import { env } from "../config/env.js";
import { aiProviderService } from "../modules/ai-provider/ai-provider.service.js";
import { compressBlogImage } from "../lib/compress-blog-image.js";
import { insertImagesIntoBody } from "../lib/insert-blog-images.js";
import { runWithUsageContext } from "../lib/ai-usage.js";
import { generateOpenAiImage, logoAsPng, mapWithLimit } from "../lib/openai-image.js";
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
// Appended to every AI image-generation prompt so blog images read as clean photography/
// illustration rather than text-heavy marketing posters (gpt-image models otherwise happily
// render whatever headline/label text a prompt implies).
const IMAGE_STYLE_SUFFIX = " Style: professional photographic or editorial illustration, realistic, high detail, natural lighting. Do NOT render any text, words, letters, numbers, captions, headlines, labels, or typography anywhere in the image — pure visual imagery only, not a poster or infographic design.";
// When we know exactly which heading an image belongs to (featured -> main title,
// after-section-N -> that section's H2), we ask the model to render ONLY that single
// heading as a clean overlay, and nothing else — no extra labels, captions, or text.
function buildTextOverlaySuffix(headingText) {
    if (!headingText)
        return IMAGE_STYLE_SUFFIX;
    const safeText = headingText.replace(/["\n\r]/g, " ").trim();
    return ` Style: professional photographic or editorial illustration, realistic, high detail, natural lighting, with clean negative space for a headline. Render EXACTLY one short text overlay on the image — the headline "${safeText}" — in a bold, modern, legible font, placed naturally in the negative space. Do NOT render any other text, words, letters, numbers, captions, labels, or typography anywhere else in the image — only that single headline, nothing more.`;
}
function getHeadingTextForPlacement(placement, title, headings) {
    if (placement === "featured")
        return title || null;
    const sectionMatch = placement.match(/after-section-(\d+)/);
    if (sectionMatch) {
        const idx = parseInt(sectionMatch[1], 10) - 1;
        return headings?.[idx] || null;
    }
    return null;
}
export function startImageGenerationWorker() {
    const worker = new Worker("image-generation", (job) => runWithUsageContext({ userId: job.data.userId, feature: "Post images" }, async () => {
        const { jobId, imagePrompts, brandingId, userId } = job.data;
        logger.info({ jobId, promptCount: imagePrompts.length }, "Processing image generation job");
        const generationJob = await prisma.generationJob.findUnique({ where: { id: jobId } });
        if (!generationJob || !generationJob.result) {
            logger.error({ jobId }, "Generation job not found or has no result");
            return;
        }
        const result = generationJob.result;
        // Always leave a final status on the job so the post page stops waiting,
        // whether images were made or not.
        const finish = async (images, errors) => {
            const latest = await prisma.generationJob.findUnique({ where: { id: jobId } });
            const current = latest?.result ?? result;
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
                    },
                },
            });
            logger.info({ jobId, imageCount: images.length, imageStatus, imageError }, "Image generation job finished");
        };
        const openaiApiKey = userId
            ? await aiProviderService.getOpenAiApiKey(userId).catch(() => env.OPENAI_API_KEY || null)
            : env.OPENAI_API_KEY || null;
        if (!openaiApiKey) {
            await finish([], ["No OpenAI API key is saved. Add it in Settings → AI Provider (images always use OpenAI)."]);
            return;
        }
        if (!env.AWS_S3_BUCKET || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
            await finish([], ["Image storage (AWS S3) is not configured on the server."]);
            return;
        }
        const s3Client = new S3Client({
            region: env.AWS_REGION,
            credentials: {
                accessKeyId: env.AWS_ACCESS_KEY_ID,
                secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
            },
        });
        const s3Prefix = env.AWS_S3_IMAGES_PREFIX || "generated-images/";
        const bucket = env.AWS_S3_BUCKET;
        // Brand info for image styling; the logo (any format) is rasterised to PNG.
        let brandContext = "";
        let logoPng = null;
        if (brandingId) {
            try {
                const brand = await prisma.branding.findUnique({ where: { id: brandingId } });
                if (brand) {
                    const parts = [];
                    if (brand.companyName)
                        parts.push("Brand: " + brand.companyName);
                    if (brand.defaultColor)
                        parts.push("Primary brand color: " + brand.defaultColor);
                    if (brand.industry)
                        parts.push("Industry: " + brand.industry);
                    if (brand.tagline)
                        parts.push("Tagline: " + brand.tagline);
                    if (brand.description)
                        parts.push("Description: " + brand.description.replace(/\s+/g, " ").trim().slice(0, 300));
                    if (parts.length > 0) {
                        brandContext = "\n\nBrand context: " + parts.join(", ") + ". Use the brand color " + brand.defaultColor + " as the dominant color in the image. Match the brand industry visual style. The provided logo image is the brand logo — incorporate it naturally into the generated image (e.g. as a watermark, on a product, on signage, or integrated into the design).";
                    }
                    const logoFilename = brand.logoUrl?.split("/").pop() || "";
                    if (logoFilename) {
                        try {
                            const logoResp = await s3Client.send(new GetObjectCommand({ Bucket: bucket, Key: `${env.AWS_S3_LOGOS_PREFIX}${logoFilename}` }));
                            if (logoResp.Body)
                                logoPng = await logoAsPng(Buffer.from(await logoResp.Body.transformToByteArray()));
                        }
                        catch (logoErr) {
                            logger.warn({ brandingId, logoUrl: brand.logoUrl, error: logoErr }, "Failed to fetch brand logo from S3");
                        }
                    }
                }
            }
            catch (e) {
                logger.warn({ brandingId, error: e }, "Failed to fetch branding for image generation");
            }
        }
        // The model sometimes repeats a placement; generating both would waste a paid
        // image and only one of them can be placed.
        const seenPlacements = new Set();
        const uniquePrompts = imagePrompts.filter((p) => {
            if (!p?.placement || !p.prompt || seenPlacements.has(p.placement))
                return false;
            seenPlacements.add(p.placement);
            return true;
        });
        const errors = [];
        // Two at a time: much faster than one-by-one without tripping image rate limits.
        const outcomes = await mapWithLimit(uniquePrompts, 2, async (imgPrompt) => {
            const headingText = getHeadingTextForPlacement(imgPrompt.placement, result.title, result.headings);
            const fullPrompt = `${imgPrompt.prompt}${brandContext} — 16:9 aspect ratio, wide landscape format.${buildTextOverlaySuffix(headingText)}`;
            try {
                const raw = await generateOpenAiImage({ apiKey: openaiApiKey, prompt: fullPrompt, size: "1536x1024", logoPng });
                const compressed = await compressBlogImage(raw);
                const filename = `${Date.now()}-${imgPrompt.placement.replace(/[^a-z0-9]/gi, "-")}.${compressed.extension}`;
                const s3Key = `${s3Prefix}${filename}`;
                await s3Client.send(new PutObjectCommand({
                    Bucket: bucket,
                    Key: s3Key,
                    Body: compressed.buffer,
                    ContentType: compressed.contentType,
                    CacheControl: "public, max-age=31536000",
                }));
                logger.info({ jobId, placement: imgPrompt.placement, s3Key, originalBytes: raw.length, compressedBytes: compressed.buffer.length }, "Image generated, compressed, and uploaded to S3");
                return { placement: imgPrompt.placement, url: `${env.APP_URL}/api/wordpress/images/${filename}` };
            }
            catch (error) {
                const message = error instanceof Error ? error.message : "Image generation failed.";
                logger.error({ error: message, placement: imgPrompt.placement, jobId }, "Image generation error for placement");
                errors.push(message);
                return null;
            }
        });
        await finish(outcomes.filter((o) => o !== null), errors);
    }), {
        connection,
        concurrency: 1,
    });
    worker.on("completed", (job) => {
        logger.info({ jobId: job.data.jobId }, "Image generation worker: job completed");
    });
    worker.on("failed", (job, err) => {
        logger.error({ jobId: job?.data.jobId, error: err.message }, "Image generation worker: job failed");
        // Once retries are used up, record the failure so the post page stops waiting.
        if (!job || job.attemptsMade < (job.opts.attempts ?? 1))
            return;
        void (async () => {
            const gen = await prisma.generationJob.findUnique({ where: { id: job.data.jobId } });
            if (!gen?.result)
                return;
            await prisma.generationJob.update({
                where: { id: job.data.jobId },
                data: { result: { ...gen.result, imageStatus: "failed", imageError: `Image generation crashed: ${err.message}` } },
            });
        })().catch(() => undefined);
    });
    logger.info("Image generation worker started");
    return worker;
}
//# sourceMappingURL=image-generation.queue.js.map