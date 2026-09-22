import { AsyncLocalStorage } from "node:async_hooks";
import { prisma } from "./prisma.js";
import { logger } from "../config/logger.js";
import { wordpressService } from "../modules/wordpress/wordpress.service.js";
import {
  buildSectionImagePrompts,
  extractSectionHeadings,
  insertImagesIntoBody,
} from "./place-blog-images.js";

type CachedImages = Array<{ placement: string; url: string; mediaId: number }>;

type AiImageTurn = {
  enabled: boolean;
  userId: string;
  brandingId?: string;
  siteUrl?: string;
  cache: Map<string, CachedImages>;
};

const turnStore = new AsyncLocalStorage<AiImageTurn>();

export function beginAiImageTurn(turn: Omit<AiImageTurn, "cache">) {
  turnStore.enterWith({ ...turn, cache: new Map() });
}

const AI_IMAGE_TOOLS = new Set(["create_post", "create_content", "update_custom_render"]);

function postTypeFor(toolName: string, args: Record<string, unknown>): "post" | "page" {
  if (toolName === "update_custom_render") return "page";
  const raw = String(args.postType || args.post_type || "post");
  return raw === "page" ? "page" : "post";
}

async function connectedSite(userId: string, siteUrl?: string) {
  if (siteUrl) {
    const host = siteUrl.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
    const matched = await prisma.wordPressSite.findFirst({
      where: {
        userId,
        connected: true,
        OR: [
          { siteUrl: { contains: host, mode: "insensitive" } },
          { siteName: { contains: host, mode: "insensitive" } },
        ],
      },
    });
    if (matched) return matched;
  }
  return prisma.wordPressSite.findFirst({
    where: { userId, connected: true },
    orderBy: { updatedAt: "desc" },
  });
}

async function imagesFor(
  turn: AiImageTurn,
  title: string,
  headings: string[],
  postType: "post" | "page",
): Promise<CachedImages> {
  const key = `${postType}::${headings.join("\n")}`;
  const cached = turn.cache.get(key);
  if (cached) return cached;

  const site = await connectedSite(turn.userId, turn.siteUrl);
  if (!site) {
    throw new Error("Connect a WordPress site first. AI images are saved in that site's media library.");
  }

  const prompts = buildSectionImagePrompts(title, headings, postType);
  const generated = await wordpressService.generateImages(
    turn.userId,
    prompts,
    turn.brandingId,
    title,
    headings,
    site.id,
    { textInImage: postType === "post" },
  );
  const images = generated.images.map((image) => ({
    placement: image.placement,
    url: image.url,
    mediaId: image.mediaId,
  }));
  turn.cache.set(key, images);
  return images;
}

/**
 * When the chat has AI images turned on, add one image per section before
 * the page or post is created. Pages get a logo and a scene with no text.
 * Posts get the section heading on the image, in its own section.
 */
export async function applyAiImagesToArgs(toolName: string, args: Record<string, unknown>): Promise<string | null> {
  const turn = turnStore.getStore();
  if (!turn?.enabled || !AI_IMAGE_TOOLS.has(toolName)) return null;

  const postType = postTypeFor(toolName, args);
  const fields = ["content", "html", "render_html"] as const;
  let note: string | null = null;

  for (const field of fields) {
    const html = args[field];
    if (typeof html !== "string" || html.trim().length < 40) continue;
    const headings = extractSectionHeadings(html);
    const title = String(args.title || "").trim()
      || (html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!title && headings.length === 0) continue;

    try {
      const images = await imagesFor(turn, title, headings, postType);
      if (images.length === 0) continue;
      args[field] = insertImagesIntoBody(html, images);
      const featured = images.find((image) => image.placement === "featured");
      if (featured && field === "content") {
        args.featured_media_id = featured.mediaId;
        args.featuredMediaId = featured.mediaId;
      }
      const extra = headings.length > 4 ? " The first four sections were illustrated." : "";
      note = postType === "page"
        ? `Added ${images.length} AI images. Page images show the logo and the scene, with no text.${extra}`
        : `Added ${images.length} AI images, each in its own section.${extra}`;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Image generation failed";
      logger.warn({ toolName, error }, "MCP AI images were not added");
      note = `AI images were not added: ${message}`;
    }
  }

  return note;
}
