import sharp from "sharp";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
// One OpenAI image call shared by the background image worker and the manual
// "generate images" route.
const IMAGE_TIMEOUT_MS = 240_000;
export class ImageGenerationError extends Error {
    status;
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}
/**
 * The edits endpoint only takes PNG/JPEG/WebP, and brand logos are often SVG or
 * ICO. Rasterise any logo to a modest PNG so it is always accepted.
 */
export async function logoAsPng(logo) {
    try {
        return await sharp(logo, { failOn: "none", density: 300 })
            .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
            .png()
            .toBuffer();
    }
    catch (error) {
        logger.warn({ error: error instanceof Error ? error.message : error }, "Brand logo could not be converted; generating without it");
        return null;
    }
}
async function callOpenAi(url, apiKey, body) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${apiKey}`,
                ...(typeof body === "string" ? { "Content-Type": "application/json" } : {}),
            },
            body,
            signal: controller.signal,
        });
        if (!response.ok) {
            const text = await response.text().catch(() => "");
            let message = text.slice(0, 300);
            try {
                message = JSON.parse(text).error?.message || message;
            }
            catch { /* keep raw text */ }
            throw new ImageGenerationError(`OpenAI image error ${response.status}: ${message}`, response.status);
        }
        const data = await response.json();
        const item = data.data?.[0];
        if (item?.b64_json)
            return Buffer.from(item.b64_json, "base64");
        if (item?.url) {
            const img = await fetch(item.url);
            if (!img.ok)
                throw new ImageGenerationError(`Could not download the generated image (${img.status}).`);
            return Buffer.from(await img.arrayBuffer());
        }
        throw new ImageGenerationError("OpenAI returned no image.");
    }
    catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
            throw new ImageGenerationError(`OpenAI took longer than ${IMAGE_TIMEOUT_MS / 60_000} minutes to create the image.`);
        }
        throw error;
    }
    finally {
        clearTimeout(timeout);
    }
}
// OpenAI rejects prompts over 32,000 characters. Image prompts should be short
// anyway: long ones (e.g. a scraped brand description) only add noise.
const MAX_PROMPT_CHARS = 4000;
const KEEP_TAIL_CHARS = 900;
/** Shortens an over-long prompt, keeping its start and the style rules at the end. */
export function clampPrompt(prompt, max = MAX_PROMPT_CHARS) {
    if (prompt.length <= max)
        return prompt;
    const tail = prompt.slice(-KEEP_TAIL_CHARS);
    return `${prompt.slice(0, max - KEEP_TAIL_CHARS - 1).trimEnd()} ${tail.trimStart()}`;
}
/**
 * Generates one image. With a logo it uses the edits endpoint (logo as
 * reference); if OpenAI rejects that request it retries once without the logo
 * so a bad logo never blocks the post's images.
 */
export async function generateOpenAiImage(opts) {
    const { apiKey, size, logoPng } = opts;
    const prompt = clampPrompt(opts.prompt);
    if (logoPng) {
        const form = new FormData();
        form.append("model", env.OPENAI_IMAGE_MODEL);
        form.append("prompt", prompt);
        form.append("size", size);
        form.append("quality", env.OPENAI_IMAGE_QUALITY);
        form.append("n", "1");
        form.append("image", new Blob([new Uint8Array(logoPng)], { type: "image/png" }), "logo.png");
        try {
            return await callOpenAi("https://api.openai.com/v1/images/edits", apiKey, form);
        }
        catch (error) {
            const status = error instanceof ImageGenerationError ? error.status : undefined;
            // Auth and rate-limit errors would fail the same way without the logo.
            if (status === 401 || status === 403 || status === 429)
                throw error;
            logger.warn({ error: error instanceof Error ? error.message : error }, "Image edit with logo failed; retrying without the logo");
        }
    }
    return callOpenAi("https://api.openai.com/v1/images/generations", apiKey, JSON.stringify({ model: env.OPENAI_IMAGE_MODEL, prompt, size, quality: env.OPENAI_IMAGE_QUALITY, n: 1 }));
}
/** Runs `fn` over `items` with at most `limit` in flight, keeping order. */
export async function mapWithLimit(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const i = next++;
            out[i] = await fn(items[i]);
        }
    });
    await Promise.all(workers);
    return out;
}
//# sourceMappingURL=openai-image.js.map