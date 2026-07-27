import type { Request, Response } from "express";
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
    response.status(500).json({ message: "Internal server error." });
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
