import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";

import { prisma } from "./prisma.js";
import { logger } from "../config/logger.js";
import { env } from "../config/env.js";
import { aiProviderService } from "../modules/ai-provider/ai-provider.service.js";
import { compressBlogImage } from "./compress-blog-image.js";
import { generateOpenAiImage, logoAsPng, mapWithLimit } from "./openai-image.js";

// The one AI-image flow for blog posts and pages: brand context + logo, OpenAI image,
// compress, store in S3. Used by the Post Writer's background worker and by the
// MCP Chat tools, so both make the same kind of images.

export type ImagePrompt = { placement: string; prompt: string };
export type MadeImage = { placement: string; url: string };

/** Setup problems the user can fix (no key, no storage). */
export class BlogImageSetupError extends Error {}

// Appended to every AI image-generation prompt so blog images read as clean photography/
// illustration rather than text-heavy marketing posters (gpt-image models otherwise happily
// render whatever headline/label text a prompt implies).
export const IMAGE_STYLE_SUFFIX =
  " Style: professional photographic or editorial illustration, realistic, high detail, natural lighting. Do NOT render any text, words, letters, numbers, captions, headlines, labels, or typography anywhere in the image — pure visual imagery only, not a poster or infographic design.";

// When we know exactly which heading an image belongs to (featured -> main title,
// after-section-N -> that section's H2), we ask the model to render ONLY that single
// heading as a clean overlay, and nothing else — no extra labels, captions, or text.
export function buildTextOverlaySuffix(headingText: string | null): string {
  if (!headingText) return IMAGE_STYLE_SUFFIX;
  const safeText = headingText.replace(/["\n\r]/g, " ").trim();
  return ` Style: professional photographic or editorial illustration, realistic, high detail, natural lighting, with clean negative space for a headline. Render EXACTLY one short text overlay on the image — the headline "${safeText}" — in a bold, modern, legible font, placed naturally in the negative space. Do NOT render any other text, words, letters, numbers, captions, labels, or typography anywhere else in the image — only that single headline, nothing more.`;
}

export function getHeadingTextForPlacement(placement: string, title: string, headings: string[]): string | null {
  if (placement === "featured") return title || null;
  const sectionMatch = placement.match(/after-section-(\d+)/);
  if (sectionMatch) {
    const idx = parseInt(sectionMatch[1], 10) - 1;
    return headings?.[idx] || null;
  }
  return null;
}

export async function resolveOpenAiKey(userId?: string): Promise<string | null> {
  if (userId) return aiProviderService.getOpenAiApiKey(userId).catch(() => env.OPENAI_API_KEY || null);
  return env.OPENAI_API_KEY || null;
}

export function assertImageSetup(apiKey: string | null): asserts apiKey is string {
  if (!apiKey) throw new BlogImageSetupError("No OpenAI API key is saved. Add it in Settings → AI Provider (images always use OpenAI).");
  if (!env.AWS_S3_BUCKET || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
    throw new BlogImageSetupError("Image storage (AWS S3) is not configured on the server.");
  }
}

/** Makes every requested image (two at a time) and returns the ones that worked, plus what failed. */
export async function generateBlogImages(opts: {
  userId?: string;
  apiKey: string;
  brandingId?: string | null;
  title: string;
  headings: string[];
  imagePrompts: ImagePrompt[];
  jobId?: string;
}): Promise<{ images: MadeImage[]; errors: string[] }> {
  const { apiKey, brandingId, title, headings, imagePrompts, jobId } = opts;
  const s3Client = new S3Client({
    region: env.AWS_REGION,
    credentials: { accessKeyId: env.AWS_ACCESS_KEY_ID!, secretAccessKey: env.AWS_SECRET_ACCESS_KEY! },
  });
  const s3Prefix = env.AWS_S3_IMAGES_PREFIX || "generated-images/";
  const bucket = env.AWS_S3_BUCKET!;

  // Brand info for image styling; the logo (any format) is rasterised to PNG.
  let brandContext = "";
  let logoPng: Buffer | null = null;
  if (brandingId) {
    try {
      const brand = await prisma.branding.findUnique({ where: { id: brandingId } });
      if (brand) {
        const parts: string[] = [];
        if (brand.companyName) parts.push("Brand: " + brand.companyName);
        if (brand.defaultColor) parts.push("Primary brand color: " + brand.defaultColor);
        if (brand.industry) parts.push("Industry: " + brand.industry);
        if (brand.tagline) parts.push("Tagline: " + brand.tagline);
        if (brand.description) parts.push("Description: " + brand.description.replace(/\s+/g, " ").trim().slice(0, 300));
        if (parts.length > 0) {
          brandContext = "\n\nBrand context: " + parts.join(", ") + ". Use the brand color " + brand.defaultColor + " as the dominant color in the image. Match the brand industry visual style. The provided logo image is the brand logo — incorporate it naturally into the generated image (e.g. as a watermark, on a product, on signage, or integrated into the design).";
        }
        const logoFilename = brand.logoUrl?.split("/").pop() || "";
        if (logoFilename) {
          try {
            const logoResp = await s3Client.send(new GetObjectCommand({ Bucket: bucket, Key: `${env.AWS_S3_LOGOS_PREFIX}${logoFilename}` }));
            if (logoResp.Body) logoPng = await logoAsPng(Buffer.from(await logoResp.Body.transformToByteArray()));
          } catch (logoErr) {
            logger.warn({ brandingId, logoUrl: brand.logoUrl, error: logoErr }, "Failed to fetch brand logo from S3");
          }
        }
      }
    } catch (e) {
      logger.warn({ brandingId, error: e }, "Failed to fetch branding for image generation");
    }
  }

  // The model sometimes repeats a placement; generating both would waste a paid
  // image and only one of them can be placed.
  const seenPlacements = new Set<string>();
  const uniquePrompts = imagePrompts.filter((p) => {
    if (!p?.placement || !p.prompt || seenPlacements.has(p.placement)) return false;
    seenPlacements.add(p.placement);
    return true;
  });

  const errors: string[] = [];
  // Two at a time: much faster than one-by-one without tripping image rate limits.
  const outcomes = await mapWithLimit(uniquePrompts, 2, async (imgPrompt) => {
    const headingText = getHeadingTextForPlacement(imgPrompt.placement, title, headings);
    const fullPrompt = `${imgPrompt.prompt}${brandContext} — 16:9 aspect ratio, wide landscape format.${buildTextOverlaySuffix(headingText)}`;
    try {
      const raw = await generateOpenAiImage({ apiKey, prompt: fullPrompt, size: "1536x1024", logoPng });
      const compressed = await compressBlogImage(raw);
      const filename = `${Date.now()}-${imgPrompt.placement.replace(/[^a-z0-9]/gi, "-")}.${compressed.extension}`;
      await s3Client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: `${s3Prefix}${filename}`,
        Body: compressed.buffer,
        ContentType: compressed.contentType,
        CacheControl: "public, max-age=31536000",
      }));
      logger.info({ jobId, placement: imgPrompt.placement, filename, originalBytes: raw.length, compressedBytes: compressed.buffer.length }, "Image generated, compressed, and uploaded to S3");
      return { placement: imgPrompt.placement, url: `${env.APP_URL}/api/wordpress/images/${filename}` };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Image generation failed.";
      logger.error({ error: message, placement: imgPrompt.placement, jobId }, "Image generation error for placement");
      errors.push(message);
      return null;
    }
  });

  return { images: outcomes.filter((o): o is MadeImage => o !== null), errors };
}
