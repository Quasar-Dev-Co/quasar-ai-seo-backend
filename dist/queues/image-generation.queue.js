import { Queue, Worker } from "bullmq";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { prisma } from "../lib/prisma.js";
import { logger } from "../config/logger.js";
import { env } from "../config/env.js";
import { aiProviderService } from "../modules/ai-provider/ai-provider.service.js";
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
function insertImagesIntoBody(body, images) {
    let updatedBody = body;
    for (const img of images) {
        const fullUrl = img.url;
        const imgTag = `<figure class="wp-block-image"><img src="${fullUrl}" alt="" class="wp-image-generated" /></figure>`;
        if (img.placement === "featured") {
            const firstH1 = updatedBody.indexOf("</h1>");
            const firstH2 = updatedBody.indexOf("</h2>");
            let insertPos = -1;
            if (firstH1 !== -1)
                insertPos = firstH1 + 5;
            else if (firstH2 !== -1)
                insertPos = firstH2 + 5;
            else {
                const firstP = updatedBody.indexOf("</p>");
                if (firstP !== -1)
                    insertPos = firstP + 4;
            }
            if (insertPos !== -1) {
                updatedBody = updatedBody.slice(0, insertPos) + "\n" + imgTag + updatedBody.slice(insertPos);
            }
            else {
                updatedBody = imgTag + "\n" + updatedBody;
            }
        }
        else if (img.placement === "after-intro") {
            const firstP = updatedBody.indexOf("</p>");
            if (firstP !== -1) {
                updatedBody = updatedBody.slice(0, firstP + 4) + "\n" + imgTag + updatedBody.slice(firstP + 4);
            }
        }
        else {
            const sectionMatch = img.placement.match(/after-section-(\d+)/);
            if (sectionMatch) {
                const sectionNum = parseInt(sectionMatch[1], 10);
                let h2Count = 0;
                let insertPos = -1;
                let searchStart = 0;
                while (true) {
                    const h2Start = updatedBody.indexOf("<h2", searchStart);
                    if (h2Start === -1)
                        break;
                    const h2End = updatedBody.indexOf("</h2>", h2Start);
                    if (h2End === -1)
                        break;
                    h2Count++;
                    if (h2Count === sectionNum) {
                        insertPos = h2End + 5;
                        break;
                    }
                    searchStart = h2End + 5;
                }
                if (insertPos === -1) {
                    insertPos = updatedBody.length;
                }
                updatedBody = updatedBody.slice(0, insertPos) + "\n" + imgTag + updatedBody.slice(insertPos);
            }
        }
    }
    return updatedBody;
}
export function startImageGenerationWorker() {
    const worker = new Worker("image-generation", async (job) => {
        const { jobId, imagePrompts, brandingId, userId } = job.data;
        logger.info({ jobId, promptCount: imagePrompts.length }, "Processing image generation job");
        const generationJob = await prisma.generationJob.findUnique({ where: { id: jobId } });
        if (!generationJob || !generationJob.result) {
            logger.error({ jobId }, "Generation job not found or has no result");
            return;
        }
        const result = generationJob.result;
        // ─── Resolve the OpenAI API key ───
        // Priority: user's saved OpenAI key from Settings → server-level env key
        let openaiApiKey = null;
        if (userId) {
            try {
                openaiApiKey = await aiProviderService.getOpenAiApiKey(userId);
                if (openaiApiKey) {
                    logger.info({ jobId, userId }, "Using user's saved OpenAI key for image generation");
                }
            }
            catch (err) {
                logger.warn({ jobId, userId, error: err }, "Failed to fetch user's OpenAI key — falling back to server key");
                openaiApiKey = env.OPENAI_API_KEY || null;
            }
        }
        else {
            openaiApiKey = env.OPENAI_API_KEY || null;
        }
        if (!openaiApiKey) {
            logger.error({ jobId }, "No OpenAI API key available for image generation — neither user key nor server key configured");
            await prisma.generationJob.update({
                where: { id: jobId },
                data: {
                    status: "failed",
                    errorMessage: "No OpenAI API key configured. Save your OpenAI key in Settings → AI Provider.",
                    completedAt: new Date(),
                },
            });
            return;
        }
        if (!env.AWS_S3_BUCKET || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
            logger.error({ jobId }, "AWS S3 not configured for image storage");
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
        // Fetch brand info for image styling
        let brandContext = "";
        let logoBuffer = null;
        let logoExt = "png";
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
                        parts.push("Description: " + brand.description);
                    if (parts.length > 0) {
                        brandContext = "\n\nBrand context: " + parts.join(", ") + ". Use the brand color " + brand.defaultColor + " as the dominant color in the image. Match the brand industry visual style. The provided logo image is the brand logo — incorporate it naturally into the generated image (e.g. as a watermark, on a product, on signage, or integrated into the design).";
                    }
                    // Fetch logo from S3 if available
                    if (brand.logoUrl) {
                        try {
                            const logoFilename = brand.logoUrl.split("/").pop() || "";
                            if (logoFilename) {
                                const logoS3Key = `${env.AWS_S3_LOGOS_PREFIX}${logoFilename}`;
                                const logoResp = await s3Client.send(new GetObjectCommand({
                                    Bucket: bucket,
                                    Key: logoS3Key,
                                }));
                                if (logoResp.Body) {
                                    const logoBytes = await logoResp.Body.transformToByteArray();
                                    logoBuffer = Buffer.from(logoBytes);
                                    logoExt = logoFilename.split(".").pop()?.toLowerCase() || "png";
                                    logger.info({ brandingId, logoS3Key, size: logoBuffer.length }, "Brand logo fetched from S3 for image generation");
                                }
                            }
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
        const generatedImages = [];
        for (const imgPrompt of imagePrompts) {
            const size = "1536x1024";
            const headingText = getHeadingTextForPlacement(imgPrompt.placement, result.title, result.headings);
            const fullPrompt = `${imgPrompt.prompt}${brandContext} — 16:9 aspect ratio, wide landscape format.${buildTextOverlaySuffix(headingText)}`;
            try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 120000);
                let response;
                if (logoBuffer) {
                    // Use edits endpoint with logo as reference image
                    const formData = new FormData();
                    formData.append("model", env.OPENAI_IMAGE_MODEL);
                    formData.append("prompt", fullPrompt);
                    formData.append("size", size);
                    formData.append("quality", env.OPENAI_IMAGE_QUALITY);
                    formData.append("n", "1");
                    const logoBlob = new Blob([new Uint8Array(logoBuffer)], { type: `image/${logoExt}` });
                    formData.append("image", logoBlob, `logo.${logoExt}`);
                    response = await fetch("https://api.openai.com/v1/images/edits", {
                        method: "POST",
                        headers: {
                            Authorization: `Bearer ${openaiApiKey}`,
                        },
                        body: formData,
                        signal: controller.signal,
                    });
                }
                else {
                    // No logo — use generations endpoint
                    response = await fetch("https://api.openai.com/v1/images/generations", {
                        method: "POST",
                        headers: {
                            Authorization: `Bearer ${openaiApiKey}`,
                            "Content-Type": "application/json",
                        },
                        body: JSON.stringify({
                            model: env.OPENAI_IMAGE_MODEL,
                            prompt: fullPrompt,
                            size,
                            quality: env.OPENAI_IMAGE_QUALITY,
                            n: 1,
                        }),
                        signal: controller.signal,
                    });
                }
                clearTimeout(timeout);
                if (!response.ok) {
                    const errText = await response.text();
                    logger.error({ errText, status: response.status, placement: imgPrompt.placement }, "OpenAI image generation failed");
                    continue;
                }
                const data = await response.json();
                const imageItem = data.data?.[0];
                if (!imageItem)
                    continue;
                const timestamp = Date.now();
                const filename = `${timestamp}-${imgPrompt.placement.replace(/[^a-z0-9]/gi, "-")}.png`;
                const s3Key = `${s3Prefix}${filename}`;
                let buffer;
                if (imageItem.b64_json) {
                    buffer = Buffer.from(imageItem.b64_json, "base64");
                }
                else if (imageItem.url) {
                    const imgResp = await fetch(imageItem.url);
                    buffer = Buffer.from(await imgResp.arrayBuffer());
                }
                else {
                    continue;
                }
                await s3Client.send(new PutObjectCommand({
                    Bucket: bucket,
                    Key: s3Key,
                    Body: buffer,
                    ContentType: "image/png",
                }));
                const proxyUrl = `${env.APP_URL}/api/wordpress/images/${filename}`;
                generatedImages.push({ placement: imgPrompt.placement, url: proxyUrl });
                logger.info({ jobId, placement: imgPrompt.placement, s3Key }, "Image generated and uploaded to S3");
            }
            catch (error) {
                logger.error({ error, placement: imgPrompt.placement, jobId }, "Image generation error for placement");
            }
        }
        if (generatedImages.length === 0) {
            logger.warn({ jobId }, "No images were generated");
            return;
        }
        const updatedBody = insertImagesIntoBody(result.body, generatedImages);
        const updatedResult = { ...result, body: updatedBody };
        await prisma.generationJob.update({
            where: { id: jobId },
            data: { result: updatedResult },
        });
        logger.info({ jobId, imageCount: generatedImages.length }, "Image generation job completed — body updated with images");
    }, {
        connection,
        concurrency: 1,
    });
    worker.on("completed", (job) => {
        logger.info({ jobId: job.data.jobId }, "Image generation worker: job completed");
    });
    worker.on("failed", (job, err) => {
        logger.error({ jobId: job?.data.jobId, error: err.message }, "Image generation worker: job failed");
    });
    logger.info("Image generation worker started");
    return worker;
}
//# sourceMappingURL=image-generation.queue.js.map