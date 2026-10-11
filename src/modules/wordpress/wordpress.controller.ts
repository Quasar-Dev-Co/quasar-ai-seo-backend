import type { Request, Response } from "express";
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { prisma } from "../../lib/prisma.js";
import { wordpressService, WordPressServiceError } from "./wordpress.service.js";

export async function generateContentController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const body = request.body as {
    prompt?: string;
    contentType?: string;
    tone?: string;
    wordCount?: number;
    language?: string;
    audience?: string;
    callToAction?: string;
    secondaryKeywords?: string;
    outline?: string;
  };

  if (!body.prompt) {
    response.status(400).json({ message: "prompt is required." });
    return;
  }

  try {
    const content = await wordpressService.generateContent(request.user.sub, {
      prompt: body.prompt,
      contentType: body.contentType,
      tone: body.tone,
      wordCount: body.wordCount,
      language: body.language,
      audience: body.audience,
      callToAction: body.callToAction,
      secondaryKeywords: body.secondaryKeywords,
      outline: body.outline,
    });
    response.json({ success: true, content });
  } catch (error) {
    if (error instanceof WordPressServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function connectSiteController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { siteUrl, token } = request.body as { siteUrl?: string; token?: string };

  if (!siteUrl || !token) {
    response.status(400).json({ message: "siteUrl and token are required." });
    return;
  }

  try {
    const site = await wordpressService.connectSite(request.user.sub, siteUrl, token);
    response.json({ success: true, site });
  } catch (error) {
    if (error instanceof WordPressServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    logger.error({ error: error instanceof Error ? { message: error.message, stack: error.stack } : error, siteUrl }, "Connecting a WordPress site failed");
    response.status(500).json({ message: `Connecting the site failed: ${error instanceof Error ? error.message : "unknown error"}` });
  }
}

export async function disconnectSiteController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { siteUrl } = request.body as { siteUrl?: string };

  if (!siteUrl) {
    response.status(400).json({ message: "siteUrl is required." });
    return;
  }

  try {
    const result = await wordpressService.disconnectSite(request.user.sub, siteUrl);
    response.json(result);
  } catch (error) {
    if (error instanceof WordPressServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function getSitesController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  try {
    const sites = await wordpressService.getSites(request.user.sub);
    response.json({ sites });
  } catch (error) {
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function getSiteController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { siteId } = request.params as { siteId: string };

  try {
    const site = await wordpressService.getSite(request.user.sub, siteId);
    response.json({ site });
  } catch (error) {
    if (error instanceof WordPressServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function publishPostController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { siteId } = request.params as { siteId: string };
  const body = request.body as {
    title?: string;
    content?: string;
    excerpt?: string;
    status?: "draft" | "publish" | "future";
    categories?: string[];
    tags?: string[];
    featuredImage?: string;
    scheduledDate?: string;
    slug?: string;
    postType?: "post" | "page";
  };

  if (!body.title || !body.content) {
    response.status(400).json({ message: "title and content are required." });
    return;
  }

  try {
    const post = await wordpressService.publishPost(request.user.sub, siteId, {
      title: body.title,
      content: body.content,
      excerpt: body.excerpt,
      status: body.status,
      categories: body.categories,
      tags: body.tags,
      featuredImage: body.featuredImage,
      scheduledDate: body.scheduledDate,
      slug: body.slug,
      postType: body.postType === "page" ? "page" : "post",
    });
    response.json({ success: true, post });
  } catch (error) {
    if (error instanceof WordPressServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function getPostsController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { siteId } = request.params as { siteId: string };

  try {
    const posts = await wordpressService.getPosts(request.user.sub, siteId);
    response.json({ posts });
  } catch (error) {
    if (error instanceof WordPressServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function syncPostsController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const { siteId } = request.params as { siteId: string };

  try {
    const posts = await wordpressService.syncPosts(request.user.sub, siteId);
    response.json({ success: true, posts });
  } catch (error) {
    if (error instanceof WordPressServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

// ─── Post Skills ───

export async function listPostSkillsController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const skills = await wordpressService.listPostSkills(request.user.sub);
    response.json({ skills });
  } catch (error) {
    if (error instanceof WordPressServiceError) { response.status(error.statusCode).json({ message: error.message }); return; }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function uploadPostSkillController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { filename, data } = request.body as { filename?: string; data?: string };
  if (!filename || !data) { response.status(400).json({ message: "filename and data are required." }); return; }
  try {
    const skill = await wordpressService.uploadPostSkill(request.user.sub, filename, data);
    response.json({ skill });
  } catch (error) {
    if (error instanceof WordPressServiceError) { response.status(error.statusCode).json({ message: error.message }); return; }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function deletePostSkillController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { skillId } = request.params as { skillId: string };
  try {
    const result = await wordpressService.deletePostSkill(request.user.sub, skillId);
    response.json(result);
  } catch (error) {
    if (error instanceof WordPressServiceError) { response.status(error.statusCode).json({ message: error.message }); return; }
    response.status(500).json({ message: "Internal server error." });
  }
}

// ─── Site Data Sync ───

export async function syncSiteDataController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { siteId } = request.params as { siteId: string };
  try {
    const data = await wordpressService.syncSiteData(request.user.sub, siteId);
    response.json({ success: true, data });
  } catch (error) {
    if (error instanceof WordPressServiceError) { response.status(error.statusCode).json({ message: error.message }); return; }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function getSiteDataController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { siteId } = request.params as { siteId: string };
  try {
    const data = await wordpressService.getSiteData(request.user.sub, siteId);
    response.json({ data });
  } catch (error) {
    if (error instanceof WordPressServiceError) { response.status(error.statusCode).json({ message: error.message }); return; }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function getTaxonomyController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { siteId } = request.params as { siteId: string };
  try {
    response.json(await wordpressService.getTaxonomy(request.user.sub, siteId));
  } catch (error) {
    if (error instanceof WordPressServiceError) { response.status(error.statusCode).json({ message: error.message }); return; }
    response.status(500).json({ message: "Internal server error." });
  }
}

// ─── AI Generation via user's configured provider (OpenAI/OpenRouter) ───

export async function generateAiContentController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const body = request.body as { prompt?: string; companyName?: string; skillId?: string; model?: string; siteId?: string; images?: string[]; url?: string; brandingId?: string; contentFileId?: string };

  let companyName = body.companyName;
  let url = body.url;
  if (body.brandingId && (!companyName || !url)) {
    try {
      const brand = await prisma.branding.findUnique({ where: { id: body.brandingId } });
      if (brand) {
        if (!companyName) companyName = brand.companyName;
        if (!url) url = brand.website;
      }
    } catch {}
  }

  if (!url || !companyName) { response.status(400).json({ message: "companyName and url are required." }); return; }
  try {
    const job = await wordpressService.generateAiContent(request.user.sub, {
      prompt: body.prompt || "",
      companyName,
      skillId: body.skillId,
      model: body.model,
      siteId: body.siteId,
      images: body.images,
      url,
      brandingId: body.brandingId,
      contentFileId: body.contentFileId,
    });
    response.json({ job });
  } catch (error) {
    if (error instanceof WordPressServiceError) { response.status(error.statusCode).json({ message: error.message }); return; }
    response.status(500).json({ message: "Internal server error." });
  }
}

// ─── Content Files (saved pillar/cluster pages from Quasar MCP) ───

export async function listContentFilesController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const files = await wordpressService.listContentFiles(request.user.sub);
    response.json({ files });
  } catch (error) {
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function suggestTopicsController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { fileId } = request.params as { fileId: string };
  try {
    const result = await wordpressService.suggestTopicsFromPillar(request.user.sub, fileId);
    response.json(result);
  } catch (error) {
    if (error instanceof WordPressServiceError) { response.status(error.statusCode).json({ message: error.message }); return; }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function deleteContentFileController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { fileId } = request.params as { fileId: string };
  try {
    await wordpressService.deleteContentFile(request.user.sub, fileId);
    response.json({ success: true });
  } catch (error) {
    if (error instanceof WordPressServiceError) { response.status(error.statusCode).json({ message: error.message }); return; }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function getGenerationJobController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { jobId } = request.params as { jobId: string };
  try {
    const job = await wordpressService.getGenerationJob(jobId);
    if (!job) { response.status(404).json({ message: "Job not found." }); return; }
    response.json({ job });
  } catch {
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function deleteGenerationJobController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { jobId } = request.params as { jobId: string };
  try {
    const result = await wordpressService.deleteGenerationJob(request.user.sub, jobId);
    response.json(result);
  } catch (error) {
    if (error instanceof WordPressServiceError) { response.status(error.statusCode).json({ message: error.message }); return; }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function deleteAllGenerationJobsController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const result = await wordpressService.deleteAllGenerationJobs(request.user.sub);
    response.json(result);
  } catch {
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function deletePostController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { siteId, postId } = request.params as { siteId: string; postId: string };
  try {
    const result = await wordpressService.deletePost(request.user.sub, siteId, postId);
    response.json(result);
  } catch (error) {
    if (error instanceof WordPressServiceError) { response.status(error.statusCode).json({ message: error.message }); return; }
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function listGenerationJobsController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  try {
    const jobs = await wordpressService.listGenerationJobs(request.user.sub);
    response.json({ jobs });
  } catch {
    response.status(500).json({ message: "Internal server error." });
  }
}

export async function updateJobResultController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const { jobId } = request.params as { jobId: string };
  const body = request.body as { result?: Record<string, unknown> };
  if (!body.result) {
    response.status(400).json({ message: "result is required." });
    return;
  }
  try {
    const result = await wordpressService.updateJobResult(request.user.sub, jobId, body.result);
    response.json(result);
  } catch (error) {
    if (error instanceof WordPressServiceError) { response.status(error.statusCode).json({ message: error.message }); return; }
    response.status(500).json({ message: "Internal server error." });
  }
}

// ─── AI Models ───

export async function listModelsController(request: Request, response: Response) {
  const userId = request.user?.sub;
  try {
    const models = await wordpressService.listModels(userId);
    response.json({ models });
  } catch {
    response.status(500).json({ message: "Failed to fetch models." });
  }
}

// ─── Image Generation ───

export async function generateImagesController(request: Request, response: Response) {
  if (!request.user) { response.status(401).json({ message: "Not authenticated." }); return; }
  const body = request.body as { imagePrompts?: Array<{ placement: string; prompt: string }>; brandingId?: string; title?: string; headings?: string[] };
  if (!body.imagePrompts || !Array.isArray(body.imagePrompts) || body.imagePrompts.length === 0) {
    response.status(400).json({ message: "imagePrompts array is required." });
    return;
  }
  try {
    const result = await wordpressService.generateImages(request.user.sub, body.imagePrompts, body.brandingId, body.title, body.headings);
    response.json(result);
  } catch (error) {
    if (error instanceof WordPressServiceError) {
      response.status(error.statusCode).json({ message: error.message });
      return;
    }
    response.status(500).json({ message: "Internal server error." });
  }
}

// ─── Serve S3 Images (proxy) ───

const s3ClientForImages = new S3Client({
  region: env.AWS_REGION,
  credentials: env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY ? {
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  } : undefined,
});

const SERVED_IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

export async function serveImageController(request: Request, response: Response) {
  const { filename } = request.params as { filename: string };
  const match = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,180}\.(png|webp|jpe?g)$/i.exec(filename ?? "");
  const extension = match?.[1]?.toLowerCase();
  const contentType = extension ? SERVED_IMAGE_TYPES[extension] : undefined;
  if (!filename || !match || !contentType || filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
    response.status(400).json({ message: "Invalid filename." });
    return;
  }
  const s3Key = `${env.AWS_S3_IMAGES_PREFIX || "generated-images/"}${filename}`;
  try {
    const s3Response = await s3ClientForImages.send(new GetObjectCommand({
      Bucket: env.AWS_S3_BUCKET!,
      Key: s3Key,
    }));
    response.setHeader("Content-Type", s3Response.ContentType || contentType);
    response.setHeader("Cache-Control", "public, max-age=31536000");
    if (s3Response.Body) {
      const bytes = await s3Response.Body.transformToByteArray();
      response.send(Buffer.from(bytes));
    } else {
      response.status(404).json({ message: "Image not found." });
    }
  } catch {
    response.status(404).json({ message: "Image not found." });
  }
}
