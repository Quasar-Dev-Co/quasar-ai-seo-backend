import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import * as cheerio from "cheerio";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { prisma } from "../../lib/prisma.js";
import { logger } from "../../config/logger.js";
import { env } from "../../config/env.js";
import { imageGenerationQueue } from "../../queues/image-generation.queue.js";
import { aiProviderService, buildChatRequestBody } from "../ai-provider/ai-provider.service.js";
import { applySlugAfterCreate, checkLiveUrl, chooseSlug, inspectPermalink } from "../../lib/permalink.js";
import { generateOpenAiImage, logoAsPng } from "../../lib/openai-image.js";
import { compressBlogImage } from "../../lib/compress-blog-image.js";
import { normalizeScheduledDate } from "../../lib/schedule-date.js";
async function crawlUrl(url) {
    try {
        const res = await fetch(url, {
            headers: { "User-Agent": env.CRAWLER_USER_AGENT },
            signal: AbortSignal.timeout(15000),
        });
        if (!res.ok)
            return null;
        const html = await res.text();
        const $ = cheerio.load(html);
        const title = $("title").text().trim();
        const metaDescription = $('meta[name="description"]').attr("content")?.trim() || "";
        const headings = [];
        $("h1, h2, h3").each((_, el) => {
            const text = $(el).text().trim();
            if (text)
                headings.push(text);
        });
        $("script, style, nav, footer, header").remove();
        const text = $("body").text().replace(/\s+/g, " ").trim().slice(0, 8000);
        const images = [];
        $("img").each((_, el) => {
            const src = $(el).attr("src");
            if (src) {
                try {
                    images.push(new URL(src, url).href);
                }
                catch { }
            }
        });
        return { title, metaDescription, headings, text, images };
    }
    catch (error) {
        logger.warn({ url, error }, "Failed to crawl URL");
        return null;
    }
}
const execFileAsync = promisify(execFile);
const STORAGE_DIR = path.resolve(env.STORAGE_DIR);
const SKILL_MAIN_FILES = ["SKILL.md", "skill.md", "README.md", "readme.md"];
function findSkillMainFile(skillDir) {
    for (const mainFile of SKILL_MAIN_FILES) {
        const p = path.join(skillDir, mainFile);
        if (fs.existsSync(p))
            return p;
    }
    try {
        for (const entry of fs.readdirSync(skillDir)) {
            if (entry.endsWith(".md") && fs.statSync(path.join(skillDir, entry)).isFile()) {
                return path.join(skillDir, entry);
            }
        }
    }
    catch { }
    return null;
}
function listSkillFiles(skillDir) {
    const files = [];
    try {
        function walk(dir, relPath = "") {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                if (entry.name.startsWith(".") || entry.name === "__pycache__" || entry.name === "node_modules")
                    continue;
                const fullPath = path.join(dir, entry.name);
                const rel = relPath ? `${relPath}/${entry.name}` : entry.name;
                if (entry.isDirectory()) {
                    walk(fullPath, rel);
                }
                else {
                    files.push(rel);
                }
            }
        }
        walk(skillDir);
    }
    catch { }
    return files;
}
export class WordPressServiceError extends Error {
    statusCode;
    constructor(message, statusCode) {
        super(message);
        this.statusCode = statusCode;
    }
}
// Appended to every AI image-generation prompt so blog images read as clean photography/
// illustration rather than text-heavy marketing posters (gpt-image models otherwise happily
// render whatever headline/label text a prompt implies).
export const IMAGE_STYLE_SUFFIX = " Style: professional photographic or editorial illustration, realistic, high detail, natural lighting. Do NOT render any text, words, letters, numbers, captions, headlines, labels, or typography anywhere in the image — pure visual imagery only, not a poster or infographic design.";
// When we know exactly which heading an image belongs to (featured -> main title,
// after-section-N -> that section's H2), ask the model to render ONLY that single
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
export const wordpressService = {
    /**
     * List saved content files (MD) from the Quasar MCP / keyword-research module.
     * These are pillar/cluster pages saved via the MCP that can be used as
     * reference context for post generation.
     */
    async listContentFiles(userId) {
        const files = await prisma.generatedFile.findMany({
            where: {
                fileType: "other",
                mimeType: "text/markdown",
                agentJob: { userId },
            },
            include: {
                agentJob: { select: { prompt: true, createdAt: true } },
            },
            orderBy: { createdAt: "desc" },
        });
        return files.map((f) => {
            const name = f.fileName.toLowerCase();
            const pageType = name.includes("cluster") ? "cluster" : name.includes("pillar") ? "pillar" : "page";
            return {
                id: f.id,
                fileName: f.fileName,
                fileSize: f.fileSize,
                createdAt: f.createdAt,
                jobPrompt: f.agentJob?.prompt || "",
                pageType,
            };
        });
    },
    /**
     * Read a saved content file's markdown content.
     */
    async readContentFile(userId, fileId) {
        const file = await prisma.generatedFile.findUnique({
            where: { id: fileId },
            include: { agentJob: { select: { userId: true } } },
        });
        if (!file || file.agentJob?.userId !== userId)
            return null;
        if (!fs.existsSync(file.filePath))
            return null;
        return fs.readFileSync(file.filePath, "utf-8");
    },
    /**
     * Delete a saved content file (MD) and its database record.
     */
    async deleteContentFile(userId, fileId) {
        const file = await prisma.generatedFile.findUnique({
            where: { id: fileId },
            include: { agentJob: { select: { userId: true } } },
        });
        if (!file || file.agentJob?.userId !== userId) {
            throw new WordPressServiceError("File not found or not accessible.", 404);
        }
        // Delete the file from disk
        if (fs.existsSync(file.filePath)) {
            try {
                fs.unlinkSync(file.filePath);
            }
            catch { }
        }
        // Delete the database record
        await prisma.generatedFile.delete({ where: { id: fileId } });
    },
    /**
     * Suggest cluster post topics from a saved pillar page.
     * Reads the pillar MD, extracts H2 headings, and asks the AI to suggest
     * cluster post topics based on those sections.
     */
    async suggestTopicsFromPillar(userId, fileId) {
        const content = await this.readContentFile(userId, fileId);
        if (!content)
            throw new WordPressServiceError("File not found or not accessible.", 404);
        // Extract H2 headings from the pillar page
        const h2Matches = content.match(/^## (.+)$/gm) || [];
        const h2s = h2Matches.map((h) => h.replace(/^## /, "").trim()).filter((h) => !h.toLowerCase().startsWith("image prompt") &&
            !h.toLowerCase().startsWith("schema") &&
            !h.toLowerCase().startsWith("placeholder") &&
            !h.toLowerCase().includes("frequently asked"));
        // Extract H1
        const h1Match = content.match(/^# (.+)$/m);
        const h1 = h1Match ? h1Match[1].trim() : "Pillar Page";
        const providerConfig = await aiProviderService.getUserProvider(userId);
        if (!providerConfig) {
            throw new WordPressServiceError("No AI provider configured. Go to Settings → AI Provider to add your API key.", 400);
        }
        const apiUrl = aiProviderService.getProviderUrl(providerConfig.provider);
        const apiKey = providerConfig.apiKey;
        const defaultModel = providerConfig.defaultModel;
        const systemPrompt = `You are an SEO content strategist. The user has a pillar page and wants to create cluster posts that link up to it.

Pillar page title: ${h1}

Pillar page H2 sections:
${h2s.map((h, i) => `${i + 1}. ${h}`).join("\n")}

Based on the pillar page structure, suggest 8-10 cluster post topics. Each cluster post should:
- Cover ONE specific sub-topic from the pillar in depth
- Target a long-tail or question-based keyword that is NOT the same as the pillar's main keyword
- Be a narrower angle — do NOT just restate the pillar topic or H2 title
- Link UP to the pillar page
- Be narrow enough for a 1,000-2,000 word blog post

IMPORTANT: Do NOT suggest the same topic as the pillar page title "${h1}". Do NOT suggest topics that are just the H2 titles. Suggest distinct, deeper sub-topics.

Return ONLY valid JSON (no markdown fences):
{
  "topics": [
    {
      "title": "Catchy SEO title for the cluster post (max 60 chars)",
      "keyword": "primary keyword the post targets",
      "description": "1-2 sentence description of what the post covers"
    }
  ]
}`;
        const url = `${apiUrl}/chat/completions`;
        const body = buildChatRequestBody({
            model: defaultModel,
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: `Suggest cluster post topics for this pillar page. Return JSON only.` },
            ],
            maxTokens: 2000,
            stream: false,
        });
        const headers = {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
        };
        if (apiUrl.includes("openrouter.ai")) {
            headers["HTTP-Referer"] = env.APP_URL;
            headers["X-Title"] = env.APP_NAME;
        }
        const resp = await fetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
        });
        if (!resp.ok) {
            const text = await resp.text();
            throw new WordPressServiceError(`AI API error: ${resp.status} - ${text.slice(0, 200)}`, 500);
        }
        const data = await resp.json();
        const rawContent = data.choices?.[0]?.message?.content || "";
        // Parse JSON from response (strip markdown fences if present)
        const jsonStr = rawContent.replace(/```json?\n?/g, "").replace(/```/g, "").trim();
        try {
            const parsed = JSON.parse(jsonStr);
            return { topics: parsed.topics || [] };
        }
        catch {
            // Fallback: try to extract with regex
            const match = jsonStr.match(/\{[\s\S]*\}/);
            if (match) {
                try {
                    const parsed = JSON.parse(match[0]);
                    return { topics: parsed.topics || [] };
                }
                catch { }
            }
            return { topics: [] };
        }
    },
    /**
     * Generate SEO-optimized content from a prompt using the user's configured AI provider.
     */
    async generateContent(userId, params) {
        // Resolve user's AI provider (OpenAI / OpenRouter)
        const providerConfig = await aiProviderService.getUserProvider(userId);
        if (!providerConfig) {
            throw new WordPressServiceError("No AI provider configured. Go to Settings → AI Provider to add your API key.", 400);
        }
        const apiUrl = aiProviderService.getProviderUrl(providerConfig.provider);
        const apiKey = providerConfig.apiKey;
        const model = providerConfig.defaultModel;
        const targetWordCount = params.wordCount ?? 1500;
        const contentType = params.contentType ?? "Blog Post";
        const tone = params.tone ?? "Professional";
        const language = params.language ?? "English";
        const audience = params.audience ?? "general audience";
        const cta = params.callToAction ?? "";
        const secondaryKw = params.secondaryKeywords ?? "";
        const outline = params.outline ?? "";
        const systemPrompt = `You are an expert SEO content writer and copywriter. Generate high-quality, SEO-optimized ${contentType.toLowerCase()} content in ${language}.
Write in a ${tone.toLowerCase()} tone for ${audience}.
Target approximately ${targetWordCount} words.

Return ONLY valid JSON with this exact structure (no markdown fences, no extra text):
{
  "title": "SEO-optimized catchy title (max 60 chars)",
  "metaDescription": "Meta description (max 160 chars)",
  "slug": "url-slug-with-dashes",
  "headings": ["H2 heading 1", "H2 heading 2", ...],
  "body": "Full HTML content with <h2>, <h3>, <p>, <ul>, <li> tags. Do NOT include <h1>."
}`;
        let userPrompt = `Write a ${contentType} about: ${params.prompt}`;
        if (secondaryKw)
            userPrompt += `\n\nSecondary keywords to include: ${secondaryKw}`;
        if (outline)
            userPrompt += `\n\nFollow this outline:\n${outline}`;
        if (cta)
            userPrompt += `\n\nEnd with a call to action: ${cta}`;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 120000);
        try {
            const headers = {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
            };
            if (apiUrl.includes("openrouter.ai")) {
                headers["HTTP-Referer"] = env.APP_URL;
                headers["X-Title"] = env.APP_NAME;
            }
            const response = await fetch(`${apiUrl}/chat/completions`, {
                method: "POST",
                headers,
                body: JSON.stringify(buildChatRequestBody({
                    model,
                    messages: [
                        { role: "system", content: systemPrompt },
                        { role: "user", content: userPrompt },
                    ],
                    maxTokens: Math.min(targetWordCount * 3, 16000),
                    temperature: 0.7,
                    responseFormat: { type: "json_object" },
                })),
                signal: controller.signal,
            });
            clearTimeout(timeout);
            if (!response.ok) {
                const errText = await response.text();
                logger.error({ errText, provider: providerConfig.provider, model }, "AI content generation failed");
                throw new WordPressServiceError("Failed to generate content with AI.", 502);
            }
            const data = (await response.json());
            const content = data.choices?.[0]?.message?.content;
            if (!content) {
                throw new WordPressServiceError("AI returned empty content.", 502);
            }
            const parsed = JSON.parse(content);
            const wordCount = parsed.body.replace(/<[^>]*>/g, "").split(/\s+/).filter(Boolean).length;
            return {
                title: parsed.title,
                metaDescription: parsed.metaDescription,
                body: parsed.body,
                slug: parsed.slug || parsed.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
                headings: parsed.headings || [],
                wordCount,
                readingTime: Math.max(1, Math.round(wordCount / 200)),
            };
        }
        catch (error) {
            clearTimeout(timeout);
            if (error instanceof WordPressServiceError)
                throw error;
            if (error instanceof Error && error.name === "AbortError") {
                throw new WordPressServiceError("Content generation timed out.", 504);
            }
            logger.error({ error }, "Content generation error");
            throw new WordPressServiceError("Failed to generate content.", 500);
        }
    },
    /**
     * Connect a WordPress site by verifying the token with the plugin's REST API.
     */
    async connectSite(userId, siteUrl, token) {
        const normalizedUrl = siteUrl.replace(/\/+$/, "");
        // Verify the token by calling the plugin's REST API
        const verifyUrl = `${normalizedUrl}/wp-json/quasar-ai-seo/v1/verify`;
        const res = await fetch(verifyUrl, {
            headers: { "X-Quasar-Token": token },
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText, siteUrl: normalizedUrl }, "WordPress plugin verification failed");
            throw new WordPressServiceError("Failed to verify WordPress plugin. Make sure the plugin is installed and active.", 502);
        }
        const data = (await res.json());
        if (!data.success || !data.site_info) {
            throw new WordPressServiceError("WordPress plugin returned invalid response.", 502);
        }
        // Now call the plugin's connect endpoint to generate an app password
        const connectUrl = `${normalizedUrl}/wp-json/quasar-ai-seo/v1/connect`;
        const connectRes = await fetch(connectUrl, {
            method: "POST",
            headers: { "X-Quasar-Token": token },
        });
        if (!connectRes.ok) {
            const errText = await connectRes.text();
            logger.error({ errText, status: connectRes.status, connectUrl }, "WordPress connect endpoint failed");
            let userMessage = "Failed to establish connection. Ensure Application Passwords are enabled in WordPress.";
            try {
                const errJson = JSON.parse(errText);
                if (errJson.message)
                    userMessage = errJson.message;
            }
            catch {
                if (errText)
                    userMessage = errText;
            }
            throw new WordPressServiceError(userMessage, 502);
        }
        const connectData = (await connectRes.json());
        if (!connectData.success) {
            throw new WordPressServiceError("Failed to create Application Password.", 502);
        }
        // Store the connection in the database
        const site = await prisma.wordPressSite.upsert({
            where: {
                userId_siteUrl: { userId, siteUrl: normalizedUrl },
            },
            update: {
                token,
                appPassword: connectData.app_password,
                wpUsername: connectData.username,
                siteName: connectData.site_name || data.site_info.site_name,
                connected: true,
                lastSyncAt: new Date(),
            },
            create: {
                userId,
                siteUrl: normalizedUrl,
                siteName: connectData.site_name || data.site_info.site_name,
                token,
                appPassword: connectData.app_password,
                wpUsername: connectData.username,
                connected: true,
                lastSyncAt: new Date(),
            },
        });
        return site;
    },
    /**
     * Disconnect a WordPress site.
     */
    async disconnectSite(userId, siteUrl) {
        const normalizedUrl = siteUrl.replace(/\/+$/, "");
        const site = await prisma.wordPressSite.findUnique({
            where: {
                userId_siteUrl: { userId, siteUrl: normalizedUrl },
            },
        });
        if (!site) {
            throw new WordPressServiceError("WordPress site not found.", 404);
        }
        await prisma.wordPressSite.delete({
            where: { id: site.id },
        });
        return { success: true };
    },
    /**
     * Get all connected WordPress sites for a user.
     */
    async getSites(userId) {
        const sites = await prisma.wordPressSite.findMany({
            where: { userId },
            include: {
                posts: {
                    orderBy: { createdAt: "desc" },
                    take: 5,
                },
            },
            orderBy: { createdAt: "desc" },
        });
        return sites.map((site) => ({
            id: site.id,
            siteUrl: site.siteUrl,
            siteName: site.siteName,
            connected: site.connected,
            lastSyncAt: site.lastSyncAt,
            postCount: site.posts.length,
            recentPosts: site.posts.map((p) => ({
                id: p.id,
                title: p.title,
                status: p.status,
                createdAt: p.createdAt,
                permalink: p.permalink,
            })),
        }));
    },
    /**
     * Get a single WordPress site with its posts.
     */
    async getSite(userId, siteId) {
        const site = await prisma.wordPressSite.findFirst({
            where: { id: siteId, userId },
            include: {
                posts: {
                    orderBy: { createdAt: "desc" },
                },
            },
        });
        if (!site) {
            throw new WordPressServiceError("WordPress site not found.", 404);
        }
        return site;
    },
    /**
     * Publish a post to WordPress via the WP REST API.
     */
    async publishPost(userId, siteId, postData) {
        const site = await prisma.wordPressSite.findFirst({
            where: { id: siteId, userId },
        });
        if (!site) {
            throw new WordPressServiceError("WordPress site not found.", 404);
        }
        if (!site.connected) {
            throw new WordPressServiceError("WordPress site is not connected.", 400);
        }
        // Use the plugin's custom REST endpoint with token auth (no Application Passwords needed)
        const pluginHeaders = {
            "X-Quasar-Token": site.token,
            "Content-Type": "application/json",
        };
        // Generated image URLs must be absolute — WordPress renders this HTML on its own
        // domain, so a relative "/api/wordpress/images/..." src resolves against the WP
        // site instead of our backend. Older cached generation results can still contain
        // relative URLs, so normalize them here regardless of when the content was generated.
        // Quote-anchored so an already-absolute URL (which merely contains this path as a
        // substring) is never re-prefixed.
        const absolutizeContentImageUrls = (html) => html.replace(/(["'])\/api\/wordpress\/images\//g, `$1${env.APP_URL}/api/wordpress/images/`);
        const absolutizeImageUrl = (url) => url.startsWith("/api/wordpress/images/") ? `${env.APP_URL}${url}` : url;
        // Extract JSON-LD schema from the body and send it as a separate field.
        // The WordPress plugin will insert it as a proper <script type="application/ld+json">
        // tag. This prevents wp_kses_post() from stripping the script tag and leaving
        // raw JSON text visible on the published post.
        const extractSchema = (html) => {
            let schemaJson = null;
            let cleaned = html;
            // 1. Extract from <script type="application/ld+json">...</script>
            cleaned = cleaned.replace(/<script\s+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi, (_match, json) => {
                const trimmed = String(json).trim();
                try {
                    const parsed = JSON.parse(trimmed);
                    if (parsed && (parsed["@context"] || (parsed["@graph"] && Array.isArray(parsed["@graph"])))) {
                        schemaJson = trimmed;
                    }
                }
                catch { /* not valid JSON-LD, keep it */ }
                return "";
            });
            // 2. Extract raw JSON blocks using brace-counting (regex can't handle nested JSON)
            //    Find {"@context" or {"@graph" and count braces to find the matching close
            const findJsonBlock = (text, startIndex) => {
                let depth = 0;
                let inString = false;
                let escaped = false;
                for (let i = startIndex; i < text.length; i++) {
                    const ch = text[i];
                    if (escaped) {
                        escaped = false;
                        continue;
                    }
                    if (ch === "\\") {
                        escaped = true;
                        continue;
                    }
                    if (ch === '"') {
                        inString = !inString;
                        continue;
                    }
                    if (inString)
                        continue;
                    if (ch === "{")
                        depth++;
                    else if (ch === "}") {
                        depth--;
                        if (depth === 0) {
                            return text.substring(startIndex, i + 1);
                        }
                    }
                }
                return null;
            };
            // Search for schema markers and extract the full JSON block
            const markers = ['{"@context"', '{"@graph"', '{ "@context"', '{ "@graph"', '{\n"@context"', '{\n"@graph"', '{\r\n"@context"', '{\r\n"@graph"'];
            for (const marker of markers) {
                let pos = cleaned.indexOf(marker);
                while (pos !== -1) {
                    const block = findJsonBlock(cleaned, pos);
                    if (block) {
                        const trimmed = block.trim();
                        try {
                            const parsed = JSON.parse(trimmed);
                            if (parsed && (parsed["@context"] || (parsed["@graph"] && Array.isArray(parsed["@graph"])))) {
                                schemaJson = trimmed;
                                cleaned = cleaned.substring(0, pos) + cleaned.substring(pos + block.length);
                                break;
                            }
                        }
                        catch { /* not valid JSON, skip */ }
                    }
                    pos = cleaned.indexOf(marker, pos + 1);
                }
                if (schemaJson)
                    break;
            }
            return { cleanBody: cleaned.trim(), schemaJson };
        };
        const { cleanBody, schemaJson } = extractSchema(postData.content);
        logger.info({ hasSchema: !!schemaJson, schemaLength: schemaJson?.length ?? 0, bodyLength: cleanBody.length }, "Schema extraction result");
        const status = postData.status ?? "draft";
        let scheduledDate = "";
        if (status === "future") {
            const normalized = normalizeScheduledDate(postData.scheduledDate);
            if (!normalized) {
                throw new WordPressServiceError("Choose a valid date and time to schedule this post.", 400);
            }
            scheduledDate = normalized;
        }
        // WordPress themes render the featured image above the post, so keep the same
        // image out of the body or it shows twice, stacked on top of itself.
        const featuredUrl = postData.featuredImage ? absolutizeImageUrl(postData.featuredImage) : "";
        let contentHtml = absolutizeContentImageUrls(cleanBody);
        if (featuredUrl) {
            const fileName = featuredUrl.split("/").pop() || "";
            if (fileName) {
                const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                contentHtml = contentHtml.replace(new RegExp(`\\s*<figure[^>]*>\\s*<img[^>]*src=["'][^"']*${escaped}["'][^>]*>\\s*</figure>`, "i"), "");
            }
        }
        // The link: keep a clean slug that matches the title, otherwise build one from it.
        const slugChoice = chooseSlug(postData.title, postData.slug);
        const wpPostData = {
            title: postData.title,
            slug: slugChoice.slug,
            post_type: postData.postType === "page" ? "page" : "post",
            content: contentHtml,
            excerpt: postData.excerpt ?? "",
            status,
            categories: postData.categories ?? [],
            tags: postData.tags ?? [],
            featured_image: featuredUrl,
            scheduled_date: scheduledDate,
            schema_json: schemaJson ?? "",
        };
        const wpRes = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/posts`, {
            method: "POST",
            headers: pluginHeaders,
            body: JSON.stringify(wpPostData),
        });
        if (!wpRes.ok) {
            const errText = await wpRes.text();
            logger.error({ errText }, "WordPress plugin post creation failed");
            throw new WordPressServiceError("Failed to publish post to WordPress.", 502);
        }
        const wpPost = (await wpRes.json());
        const postId = wpPost.post_id;
        // Older plugins ignore the slug on create, so set it right after (no plugin update needed).
        const slugSet = await applySlugAfterCreate({
            siteUrl: site.siteUrl,
            token: site.token,
            postId,
            slug: slugChoice.slug,
            created: wpPost.post,
        });
        const rawLink = slugSet.permalink || wpPost.post.permalink;
        const permalink = slugSet.finalPermalink || rawLink;
        // Verify the link WordPress made: right slug, tied to the title, and (if live) loading.
        const permalinkCheck = inspectPermalink({
            permalink: rawLink,
            finalUrl: slugSet.finalPermalink,
            expectedSlug: slugChoice.slug,
            title: postData.title,
            status,
        });
        if (slugChoice.note)
            permalinkCheck.notes.unshift(slugChoice.note);
        if (slugSet.error)
            logger.warn({ siteId, postId, error: slugSet.error }, "Could not set the link after creating the post");
        let live = null;
        if (status === "publish" && permalinkCheck.actualSlug) {
            live = await checkLiveUrl(permalink);
            if (!live.ok) {
                permalinkCheck.problems.push(live.status ? `The page returned HTTP ${live.status} when checked.` : "The page could not be reached when checked (it may be cached or still saving).");
                permalinkCheck.ok = false;
            }
        }
        if (!permalinkCheck.ok)
            logger.warn({ siteId, permalink, problems: permalinkCheck.problems }, "Published link needs attention");
        // Store the post in our database
        const dbPost = await prisma.wordPressPost.create({
            data: {
                siteId: site.id,
                wpPostId: postId,
                title: postData.title,
                content: wpPostData.content,
                excerpt: postData.excerpt ?? "",
                status: status,
                categories: postData.categories ?? [],
                tags: postData.tags ?? [],
                featuredImage: wpPostData.featured_image || null,
                scheduledDate: scheduledDate || null,
                permalink: permalink,
            },
        });
        return {
            id: dbPost.id,
            wpPostId: postId,
            title: dbPost.title,
            status: dbPost.status,
            permalink: permalink,
            slug: permalinkCheck.actualSlug || slugChoice.slug,
            permalinkCheck,
        };
    },
    /**
     * Get posts for a WordPress site (from our database).
     */
    async getPosts(userId, siteId) {
        const site = await prisma.wordPressSite.findFirst({
            where: { id: siteId, userId },
            include: {
                posts: {
                    orderBy: { createdAt: "desc" },
                },
            },
        });
        if (!site) {
            throw new WordPressServiceError("WordPress site not found.", 404);
        }
        return site.posts;
    },
    /**
     * Delete a published post record from our database.
     */
    async deletePost(userId, siteId, postId) {
        const site = await prisma.wordPressSite.findFirst({
            where: { id: siteId, userId },
        });
        if (!site) {
            throw new WordPressServiceError("WordPress site not found.", 404);
        }
        const post = await prisma.wordPressPost.findFirst({
            where: { id: postId, siteId },
        });
        if (!post) {
            throw new WordPressServiceError("Post not found.", 404);
        }
        await prisma.wordPressPost.delete({ where: { id: postId } });
        return { success: true };
    },
    /**
     * Sync posts from WordPress (fetch from WP REST API and update our DB).
     */
    async syncPosts(userId, siteId) {
        const site = await prisma.wordPressSite.findFirst({
            where: { id: siteId, userId },
        });
        if (!site) {
            throw new WordPressServiceError("WordPress site not found.", 404);
        }
        if (!site.connected) {
            throw new WordPressServiceError("WordPress site is not connected.", 400);
        }
        // Use plugin's custom endpoint with token auth
        const wpRes = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/posts?per_page=50`, {
            headers: { "X-Quasar-Token": site.token },
        });
        if (!wpRes.ok) {
            throw new WordPressServiceError("Failed to fetch posts from WordPress.", 502);
        }
        const wpData = (await wpRes.json());
        // Update lastSyncAt
        await prisma.wordPressSite.update({
            where: { id: site.id },
            data: { lastSyncAt: new Date() },
        });
        return wpData.posts.map((p) => ({
            wpPostId: p.id,
            title: p.title,
            status: p.status,
            date: p.date,
            permalink: p.permalink,
            excerpt: p.excerpt,
        }));
    },
    // ─── Post Skills ───
    async uploadPostSkill(userId, filename, base64Data) {
        const safeName = filename.replace(/\.(zip|md|markdown)$/, "").replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase();
        const isZip = filename.endsWith(".zip");
        const skillsDir = path.join(STORAGE_DIR, "post-skills", userId);
        fs.mkdirSync(skillsDir, { recursive: true });
        if (isZip) {
            const tmpZip = path.join(STORAGE_DIR, `${safeName}_${Date.now()}.zip`);
            const skillDir = path.join(skillsDir, safeName);
            try {
                const buffer = Buffer.from(base64Data, "base64");
                fs.writeFileSync(tmpZip, buffer);
                fs.mkdirSync(skillDir, { recursive: true });
                await execFileAsync("unzip", ["-o", tmpZip, "-d", skillDir], { timeout: 30000 });
                // Clean junk
                for (const entry of fs.readdirSync(skillDir, { withFileTypes: true })) {
                    if (entry.name.startsWith("._") || entry.name === ".DS_Store" || entry.name === "__MACOSX") {
                        fs.rmSync(path.join(skillDir, entry.name), { recursive: true, force: true });
                    }
                }
                // Flatten if single inner directory
                const entries = fs.readdirSync(skillDir, { withFileTypes: true });
                const dirs = entries.filter((e) => e.isDirectory());
                const files = entries.filter((e) => e.isFile());
                if (dirs.length === 1 && files.length === 0) {
                    const inner = path.join(skillDir, dirs[0].name);
                    for (const e of fs.readdirSync(inner, { withFileTypes: true })) {
                        fs.renameSync(path.join(inner, e.name), path.join(skillDir, e.name));
                    }
                    fs.rmdirSync(inner);
                }
                const mainFile = findSkillMainFile(skillDir);
                if (!mainFile) {
                    fs.rmSync(skillDir, { recursive: true, force: true });
                    throw new WordPressServiceError("No .md file found in ZIP.", 400);
                }
                const allFiles = listSkillFiles(skillDir);
                const content = fs.readFileSync(mainFile, "utf8");
                const nameMatch = content.match(/^name:\s*(.+)$/m);
                const descMatch = content.match(/^description:\s*(.+)$/m);
                const stat = fs.statSync(tmpZip);
                fs.unlinkSync(tmpZip);
                const skill = await prisma.postSkill.create({
                    data: {
                        userId,
                        name: nameMatch ? nameMatch[1].trim() : safeName,
                        slug: safeName,
                        description: descMatch ? descMatch[1].trim() : "",
                        fileName: filename,
                        filePath: skillDir,
                        fileSize: stat.size,
                        fileCount: allFiles.length,
                        mainFile: path.basename(mainFile),
                    },
                });
                return skill;
            }
            catch (error) {
                try {
                    fs.unlinkSync(tmpZip);
                }
                catch { }
                if (error instanceof WordPressServiceError)
                    throw error;
                throw new WordPressServiceError(`Upload failed: ${error.message}`, 500);
            }
        }
        else {
            // Single .md file
            const skillDir = path.join(skillsDir, safeName);
            fs.mkdirSync(skillDir, { recursive: true });
            const mdPath = path.join(skillDir, filename);
            const buffer = Buffer.from(base64Data, "base64");
            fs.writeFileSync(mdPath, buffer);
            const content = buffer.toString("utf8");
            const nameMatch = content.match(/^name:\s*(.+)$/m);
            const descMatch = content.match(/^description:\s*(.+)$/m);
            const stat = fs.statSync(mdPath);
            const skill = await prisma.postSkill.create({
                data: {
                    userId,
                    name: nameMatch ? nameMatch[1].trim() : safeName,
                    slug: safeName,
                    description: descMatch ? descMatch[1].trim() : "",
                    fileName: filename,
                    filePath: skillDir,
                    fileSize: stat.size,
                    fileCount: 1,
                    mainFile: filename,
                },
            });
            return skill;
        }
    },
    /**
     * Main-file text of the given skills (owned by the user), trimmed so several
     * skills fit in one prompt. Unknown or deleted ids are skipped.
     */
    async loadSkillsContent(userId, skillIds) {
        if (!skillIds?.length)
            return [];
        const skills = await prisma.postSkill.findMany({ where: { userId, id: { in: skillIds } } });
        const perSkillLimit = Math.max(4000, Math.floor(30000 / skills.length));
        const out = [];
        for (const id of skillIds) {
            const skill = skills.find((sk) => sk.id === id);
            if (!skill)
                continue;
            const mainFilePath = path.join(skill.filePath, skill.mainFile);
            if (!fs.existsSync(mainFilePath))
                continue;
            const raw = fs.readFileSync(mainFilePath, "utf8");
            out.push({
                id: skill.id,
                name: skill.name,
                content: raw.length > perSkillLimit ? `${raw.slice(0, perSkillLimit)}\n\n... (truncated)` : raw,
            });
        }
        return out;
    },
    async listPostSkills(userId) {
        return prisma.postSkill.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
        });
    },
    async deletePostSkill(userId, skillId) {
        const skill = await prisma.postSkill.findFirst({ where: { id: skillId, userId } });
        if (!skill)
            throw new WordPressServiceError("Skill not found.", 404);
        try {
            fs.rmSync(skill.filePath, { recursive: true, force: true });
        }
        catch { }
        await prisma.postSkill.delete({ where: { id: skillId } });
        return { success: true };
    },
    // ─── WordPress Site Data Sync ───
    async syncSiteData(userId, siteId) {
        const site = await prisma.wordPressSite.findFirst({ where: { id: siteId, userId } });
        if (!site)
            throw new WordPressServiceError("WordPress site not found.", 404);
        if (!site.connected)
            throw new WordPressServiceError("Site is not connected.", 400);
        const headers = { "X-Quasar-Token": site.token };
        // Fetch site info
        const infoRes = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/site-info`, { headers });
        let siteInfo = {};
        if (infoRes.ok) {
            siteInfo = await infoRes.json();
        }
        // Fetch categories
        const catRes = await fetch(`${site.siteUrl}/wp-json/wp/v2/categories?per_page=100`, {
            headers: { Authorization: `Basic ${Buffer.from(`${site.wpUsername}:${site.appPassword}`).toString("base64")}` },
        });
        let categories = [];
        if (catRes.ok) {
            categories = await catRes.json();
        }
        // Fetch tags
        const tagRes = await fetch(`${site.siteUrl}/wp-json/wp/v2/tags?per_page=100`, {
            headers: { Authorization: `Basic ${Buffer.from(`${site.wpUsername}:${site.appPassword}`).toString("base64")}` },
        });
        let tags = [];
        if (tagRes.ok) {
            tags = await tagRes.json();
        }
        // Fetch recent posts
        const postsRes = await fetch(`${site.siteUrl}/wp-json/wp/v2/posts?per_page=20&_embed=1`, {
            headers: { Authorization: `Basic ${Buffer.from(`${site.wpUsername}:${site.appPassword}`).toString("base64")}` },
        });
        let recentPosts = [];
        let totalPosts = 0;
        let totalDrafts = 0;
        if (postsRes.ok) {
            recentPosts = await postsRes.json();
            totalPosts = parseInt(postsRes.headers.get("x-wp-total") || "0", 10);
        }
        // Fetch pages count
        const pagesRes = await fetch(`${site.siteUrl}/wp-json/wp/v2/pages?per_page=1`, {
            headers: { Authorization: `Basic ${Buffer.from(`${site.wpUsername}:${site.appPassword}`).toString("base64")}` },
        });
        let totalPages = 0;
        if (pagesRes.ok) {
            totalPages = parseInt(pagesRes.headers.get("x-wp-total") || "0", 10);
        }
        // Fetch drafts count
        const draftsRes = await fetch(`${site.siteUrl}/wp-json/wp/v2/posts?status=draft&per_page=1`, {
            headers: { Authorization: `Basic ${Buffer.from(`${site.wpUsername}:${site.appPassword}`).toString("base64")}` },
        });
        if (draftsRes.ok) {
            totalDrafts = parseInt(draftsRes.headers.get("x-wp-total") || "0", 10);
        }
        const data = {
            siteUrl: site.siteUrl,
            siteName: site.siteName,
            siteDesc: siteInfo.site_desc || "",
            wpVersion: siteInfo.wp_version || "",
            language: siteInfo.language || "",
            timezone: siteInfo.timezone || "",
            adminEmail: siteInfo.admin_email || "",
            categories: categories.map((c) => ({
                id: c.id,
                name: c.name,
                slug: c.slug,
                count: c.count,
            })),
            tags: tags.map((t) => ({
                id: t.id,
                name: t.name,
                slug: t.slug,
                count: t.count,
            })),
            recentPosts: recentPosts.map((p) => ({
                id: p.id,
                title: (p.title?.rendered) || "",
                status: p.status,
                date: p.date,
                excerpt: (p.excerpt?.rendered || "").replace(/<[^>]*>/g, "").trim(),
            })),
            totalPages,
            totalPosts,
            totalDrafts,
        };
        // Upsert site data
        const siteData = await prisma.wordPressSiteData.upsert({
            where: { siteId: site.id },
            update: {
                siteUrl: data.siteUrl,
                siteName: data.siteName,
                siteDesc: data.siteDesc,
                wpVersion: data.wpVersion,
                language: data.language,
                timezone: data.timezone,
                adminEmail: data.adminEmail,
                categories: data.categories,
                tags: data.tags,
                recentPosts: data.recentPosts,
                totalPages: data.totalPages,
                totalPosts: data.totalPosts,
                totalDrafts: data.totalDrafts,
                syncedAt: new Date(),
            },
            create: {
                siteId: site.id,
                siteUrl: data.siteUrl,
                siteName: data.siteName,
                siteDesc: data.siteDesc,
                wpVersion: data.wpVersion,
                language: data.language,
                timezone: data.timezone,
                adminEmail: data.adminEmail,
                categories: data.categories,
                tags: data.tags,
                recentPosts: data.recentPosts,
                totalPages: data.totalPages,
                totalPosts: data.totalPosts,
                totalDrafts: data.totalDrafts,
            },
        });
        await prisma.wordPressSite.update({
            where: { id: site.id },
            data: { lastSyncAt: new Date() },
        });
        return siteData;
    },
    async getSiteData(userId, siteId) {
        const site = await prisma.wordPressSite.findFirst({ where: { id: siteId, userId } });
        if (!site)
            throw new WordPressServiceError("WordPress site not found.", 404);
        const siteData = await prisma.wordPressSiteData.findUnique({ where: { siteId } });
        return siteData;
    },
    // ─── Site Settings (meta title, description, SEO plugin settings) ───
    async getSiteSettings(userId, siteId) {
        const site = await prisma.wordPressSite.findFirst({ where: { id: siteId, userId } });
        if (!site)
            throw new WordPressServiceError("WordPress site not found.", 404);
        if (!site.connected)
            throw new WordPressServiceError("Site is not connected.", 400);
        const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/site-settings?_t=${Date.now()}`, {
            headers: { "X-Quasar-Token": site.token, "Cache-Control": "no-cache" },
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText, status: res.status }, "Failed to fetch site settings from WordPress");
            throw new WordPressServiceError("Failed to fetch site settings from WordPress.", 502);
        }
        const data = await res.json();
        return data.settings;
    },
    async updateSiteSettings(userId, siteId, settings) {
        const site = await prisma.wordPressSite.findFirst({ where: { id: siteId, userId } });
        if (!site)
            throw new WordPressServiceError("WordPress site not found.", 404);
        if (!site.connected)
            throw new WordPressServiceError("Site is not connected.", 400);
        const body = {};
        if (settings.blogName !== undefined)
            body.blog_name = settings.blogName;
        if (settings.blogDescription !== undefined)
            body.blog_description = settings.blogDescription;
        if (settings.yoastHomepageTitle !== undefined)
            body.yoast_homepage_title = settings.yoastHomepageTitle;
        if (settings.yoastHomepageDescription !== undefined)
            body.yoast_homepage_description = settings.yoastHomepageDescription;
        if (settings.rankmathHomepageTitle !== undefined)
            body.rankmath_homepage_title = settings.rankmathHomepageTitle;
        if (settings.rankmathHomepageDescription !== undefined)
            body.rankmath_homepage_description = settings.rankmathHomepageDescription;
        const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/site-settings`, {
            method: "POST",
            headers: { "X-Quasar-Token": site.token, "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText, status: res.status }, "Failed to update site settings in WordPress");
            throw new WordPressServiceError("Failed to update site settings in WordPress.", 502);
        }
        const data = await res.json();
        return data.updated;
    },
    // ─── AI Generation via user's configured provider (OpenAI/OpenRouter) ───
    // ─── Per-Post SEO Metadata ───
    async listWpPosts(userId, siteId, status) {
        const site = await prisma.wordPressSite.findFirst({ where: { id: siteId, userId } });
        if (!site)
            throw new WordPressServiceError("WordPress site not found.", 404);
        if (!site.connected)
            throw new WordPressServiceError("Site is not connected.", 400);
        const statusParam = status && status !== "any" ? `&status=${encodeURIComponent(status)}` : "";
        const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/posts?per_page=100${statusParam}`, {
            headers: { "X-Quasar-Token": site.token },
        });
        if (!res.ok) {
            const bodyText = await res.text();
            const isNotWordPress = bodyText.includes("__next") || bodyText.includes("_next/static") || res.status === 404;
            logger.error({ status: res.status, isNotWordPress, bodyPreview: bodyText.substring(0, 200) }, "Failed to list WP posts");
            if (isNotWordPress) {
                throw new WordPressServiceError(`The connected site "${site.siteUrl}" does not appear to be a WordPress site. The Quasar AI SEO plugin is not installed there. Please disconnect this site and connect your actual WordPress site URL (where the plugin is installed).`, 502);
            }
            throw new WordPressServiceError(`Failed to list posts from WordPress (HTTP ${res.status}). Make sure the Quasar AI SEO plugin is installed and active on "${site.siteUrl}".`, 502);
        }
        const data = await res.json();
        return data.posts;
    },
    async getPostMeta(userId, siteId, postId) {
        const site = await prisma.wordPressSite.findFirst({ where: { id: siteId, userId } });
        if (!site)
            throw new WordPressServiceError("WordPress site not found.", 404);
        if (!site.connected)
            throw new WordPressServiceError("Site is not connected.", 400);
        const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/posts/${postId}/meta`, {
            headers: { "X-Quasar-Token": site.token },
        });
        if (!res.ok) {
            logger.error({ status: res.status }, "Failed to get WP post meta");
            throw new WordPressServiceError("Failed to get post metadata from WordPress.", 502);
        }
        const data = await res.json();
        return data.meta;
    },
    async updatePostMeta(userId, siteId, postId, meta) {
        const site = await prisma.wordPressSite.findFirst({ where: { id: siteId, userId } });
        if (!site)
            throw new WordPressServiceError("WordPress site not found.", 404);
        if (!site.connected)
            throw new WordPressServiceError("Site is not connected.", 400);
        const body = {};
        if (meta.title !== undefined)
            body.title = meta.title;
        if (meta.excerpt !== undefined)
            body.excerpt = meta.excerpt;
        if (meta.slug !== undefined)
            body.slug = meta.slug;
        if (meta.yoastTitle !== undefined)
            body.yoast_title = meta.yoastTitle;
        if (meta.yoastDescription !== undefined)
            body.yoast_description = meta.yoastDescription;
        if (meta.yoastFocusKeyword !== undefined)
            body.yoast_focus_keyword = meta.yoastFocusKeyword;
        if (meta.rankmathTitle !== undefined)
            body.rankmath_title = meta.rankmathTitle;
        if (meta.rankmathDescription !== undefined)
            body.rankmath_description = meta.rankmathDescription;
        if (meta.rankmathFocusKeyword !== undefined)
            body.rankmath_focus_keyword = meta.rankmathFocusKeyword;
        const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/posts/${postId}/meta`, {
            method: "PATCH",
            headers: { "X-Quasar-Token": site.token, "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        if (!res.ok) {
            const errText = await res.text();
            logger.error({ errText, status: res.status }, "Failed to update WP post meta");
            throw new WordPressServiceError("Failed to update post metadata in WordPress.", 502);
        }
        const data = await res.json();
        return data.updated;
    },
    async generateAiContent(userId, params) {
        const job = await prisma.generationJob.create({
            data: {
                userId,
                prompt: params.prompt,
                skillId: params.skillId || null,
                siteId: params.siteId || null,
                model: params.model || "glm-5.2",
                status: "generating",
                startedAt: new Date(),
            },
        });
        this.runGenerationLoop(job.id, userId, params.prompt, params.companyName, params.skillId, params.model, params.siteId, params.images, params.url, params.brandingId, params.contentFileId).catch((error) => {
            logger.error({ error }, `Generation job ${job.id} failed`);
        });
        return job;
    },
    async runGenerationLoop(jobId, userId, prompt, companyName, skillId, model, siteId, images, sourceUrl, brandingId, contentFileId) {
        try {
            // Load skill content if provided
            let skillContent = "";
            if (skillId) {
                const skill = await prisma.postSkill.findFirst({ where: { id: skillId, userId } });
                if (skill) {
                    const mainFilePath = path.join(skill.filePath, skill.mainFile);
                    if (fs.existsSync(mainFilePath)) {
                        const rawContent = fs.readFileSync(mainFilePath, "utf8");
                        skillContent = rawContent.length > 12000
                            ? rawContent.slice(0, 12000) + "\n\n... (truncated)"
                            : rawContent;
                    }
                    const allFiles = listSkillFiles(skill.filePath);
                    if (allFiles.length > 1) {
                        skillContent += `\n\n## Additional skill files:\n${allFiles.map((f) => `- ${f}`).join("\n")}`;
                    }
                }
            }
            // Load reference content file (pillar/cluster page from Quasar MCP) if provided
            let referenceContentContext = "";
            if (contentFileId) {
                const refContent = await this.readContentFile(userId, contentFileId);
                if (refContent) {
                    // Extract key info from the reference file
                    const refH1 = refContent.match(/^# (.+)$/m)?.[1]?.trim() || "Reference page";
                    const refH2s = (refContent.match(/^## (.+)$/gm) || []).map((h) => h.replace(/^## /, "").trim());
                    const refTruncated = refContent.length > 8000
                        ? refContent.slice(0, 8000) + "\n\n... (truncated)"
                        : refContent;
                    referenceContentContext = `\n\n## Reference Pillar/Cluster Page Context:
You are generating a post that connects to this existing page:

**Reference page title:** ${refH1}
**Reference page sections:** ${refH2s.join(", ")}

**Full reference page content:**
${refTruncated}

### How to use this reference:
- Match the tone, style, and brand voice of the reference page
- Use the same company/brand name mentioned in the reference
- Link UP to this pillar page using <a href="#pillar"> format (the user will replace with real URL)
- Use the same keywords and terminology from the reference page
- Do NOT duplicate content from the reference — write a NEW, narrower cluster post
- If the reference has [Expert Name] or other placeholders, use the same placeholders in your post
- Follow the same structural quality: answer-first intro, question-based H2s, FAQ, CTA, schema`;
                }
            }
            // Load site data if provided, sync if missing
            let siteDataContext = "";
            if (siteId) {
                const site = await prisma.wordPressSite.findFirst({ where: { id: siteId, userId } });
                if (site && site.connected) {
                    let siteData = await prisma.wordPressSiteData.findUnique({ where: { siteId } });
                    if (!siteData) {
                        await this.syncSiteData(userId, siteId);
                        siteData = await prisma.wordPressSiteData.findUnique({ where: { siteId } });
                    }
                    if (siteData) {
                        siteDataContext = `\n\n## WordPress Site Context:
- Site: ${siteData.siteName} (${siteData.siteUrl})
- Language: ${siteData.language}
- Total posts: ${siteData.totalPosts}
- Categories: ${siteData.categories.map((c) => c.name).join(", ")}
- Tags: ${siteData.tags.map((t) => t.name).join(", ")}
- Recent posts: ${siteData.recentPosts.map((p) => p.title).join(", ")}`;
                    }
                }
            }
            // Crawl URL if provided to extract site context
            let urlContext = "";
            if (sourceUrl) {
                const crawled = await crawlUrl(sourceUrl);
                if (crawled) {
                    urlContext = `\n\n## Crawled Website Context (from ${sourceUrl}):\n- Company: ${companyName ?? "Unknown"}\n- Title: ${crawled.title}\n- Meta description: ${crawled.metaDescription}\n- Headings: ${crawled.headings.slice(0, 20).join(", ")}\n- Page text: ${crawled.text.slice(0, 4000)}\n- Found images: ${crawled.images.slice(0, 10).join(", ")}`;
                }
                else {
                    urlContext = `\n\n## Website URL Provided: ${sourceUrl}\n- Company: ${companyName ?? "Unknown"}\nThe crawler could not fetch the page. Use the URL and company name as context for the post.`;
                }
            }
            // Load full branding context from the selected branding (if any)
            let brandingContext = "";
            if (brandingId) {
                try {
                    const brand = await prisma.branding.findUnique({ where: { id: brandingId } });
                    if (brand) {
                        const parts = [];
                        if (brand.companyName)
                            parts.push(`- Company: ${brand.companyName}`);
                        if (brand.website)
                            parts.push(`- Website: ${brand.website}`);
                        if (brand.industry)
                            parts.push(`- Industry: ${brand.industry}`);
                        if (brand.tagline)
                            parts.push(`- Tagline: ${brand.tagline}`);
                        if (brand.description)
                            parts.push(`- Description: ${brand.description}`);
                        if (brand.email)
                            parts.push(`- Email: ${brand.email}`);
                        if (brand.phone)
                            parts.push(`- Phone: ${brand.phone}`);
                        if (brand.address)
                            parts.push(`- Address: ${brand.address}`);
                        if (brand.defaultColor)
                            parts.push(`- Brand color: ${brand.defaultColor}`);
                        const social = brand.socialLinks;
                        if (social) {
                            const socialEntries = Object.entries(social).filter(([, v]) => v);
                            if (socialEntries.length > 0)
                                parts.push(`- Social: ${socialEntries.map(([k, v]) => `${k}: ${v}`).join(", ")}`);
                        }
                        if (parts.length > 0) {
                            brandingContext = `\n\n## Brand Identity Context:\nUse this brand identity to match the tone, voice, and details in the content:\n${parts.join("\n")}`;
                        }
                    }
                }
                catch (e) {
                    logger.warn({ brandingId, error: e }, "Failed to fetch branding for content generation");
                }
            }
            const imageContext = images && images.length > 0
                ? `\n\n## Reference Images:\nThe user uploaded ${images.length} reference image(s). Analyze them to infer the business type, visual style, brand colors, and image preferences. Use this to generate content and image prompts that match the brand. If the user prompt is vague, infer the post type and topic from both the images and the site data.`
                : "";
            const systemPrompt = `You are an expert SEO content writer generating ready-to-publish WordPress content. Generate high-quality, SEO-optimized content based on the user\'s prompt.

${skillContent ? `## Skill Instructions:\nFollow these skill instructions precisely:\n${skillContent}\n\n` : ""}${siteDataContext ? `${siteDataContext}\n\n` : ""}${brandingContext ? `${brandingContext}\n\n` : ""}${urlContext ? `${urlContext}\n\n` : ""}${referenceContentContext ? `${referenceContentContext}\n\n` : ""}${imageContext}

## Output Format:
Return ONLY valid JSON with this exact structure (no markdown fences, no extra text):
{
  "title": "SEO-optimized catchy title (max 60 chars)",
  "metaDescription": "Meta description (max 160 chars)",
  "slug": "url-slug-with-dashes",
  "headings": ["H2 heading 1", "H2 heading 2", ...],
  "body": "Full HTML content ready for WordPress publishing. Use <h2>, <h3>, <p>, <ul>, <ol>, <li>, <table>, <thead>, <tbody>, <tr>, <th>, <td>, <blockquote>, <strong>, <em>, <a href=...> tags. Do NOT include <h1>. Do NOT include image prompts or <!-- IMAGE: ... --> comments in the body. The body must be clean, publish-ready HTML.",
  "imagePrompts": [
    { "placement": "featured", "prompt": "Detailed image generation prompt for the featured/hero image" },
    { "placement": "after-section-1", "prompt": "Detailed image generation prompt" }
  ]
}

## Critical Rules:
1. Write directly in the language specified by the skill or prompt
2. Follow the skill's structure, writing rules, and banned patterns checklist
3. Include all required sections from the skill (tables, FAQ, CTA, schema, etc.)
4. Use proper HTML tags in the body — this is going directly into WordPress
5. The body must be CLEAN publish-ready HTML: no markdown, no code fences, no image prompt comments, no placeholder text
6. Put ALL image generation prompts in the separate imagePrompts array, NOT in the body
7. Each imagePrompts entry must have a "placement" (where in the article it goes, e.g. "featured", "after-intro", "after-section-2") and a "prompt" (the actual image generation prompt). Each prompt must describe a pure photographic or illustrative SCENE only — never ask for headline text, captions, labels, UI mockups, or any words/typography rendered inside the image. It is a photo, not a poster or marketing banner.
8. Include FAQ schema markup as a <script type="application/ld+json"> tag at the end of the body if the skill requires it
9. Include internal links to cluster pages using <a href="#slug"> format
10. If a website URL was provided, use it as the PRIMARY source to determine: business type, target audience, tone, post topic, and image style. If the user prompt is vague or missing, generate a post that best fits the crawled website and company name.
11. Return ONLY the JSON object, no markdown fences`;
            const userText = prompt.trim()
                ? prompt
                : (sourceUrl
                    ? `Generate an SEO-optimized WordPress post for ${companyName ?? "this company"} (${sourceUrl}). Use the crawled website to infer the business type, topic, target audience, tone, and ideal post structure. Do not ask for clarification.`
                    : `Generate an SEO-optimized WordPress post for ${companyName ?? "this company"}.`);
            const userContent = [{ type: "text", text: userText }];
            if (images && images.length > 0) {
                for (const img of images) {
                    userContent.push({ type: "image_url", image_url: { url: `data:image/png;base64,${img}` } });
                }
            }
            const messages = [
                { role: "system", content: systemPrompt },
                { role: "user", content: userContent },
            ];
            // Resolve user's AI provider (OpenAI / OpenRouter) — no server fallback
            const providerConfig = await aiProviderService.getUserProvider(userId);
            if (!providerConfig) {
                throw new WordPressServiceError("No AI provider configured. Go to Settings → AI Provider to add your API key.", 400);
            }
            const apiUrl = aiProviderService.getProviderUrl(providerConfig.provider);
            const apiKey = providerConfig.apiKey;
            const effectiveModel = await aiProviderService.resolveModel(userId, model, providerConfig.defaultModel);
            const url = `${apiUrl}/chat/completions`;
            const body = buildChatRequestBody({
                model: effectiveModel,
                messages,
                maxTokens: env.AI_MAX_TOKENS,
                stream: false,
            });
            const headers = {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
            };
            // OpenRouter requires these headers
            if (apiUrl.includes("openrouter.ai")) {
                headers["HTTP-Referer"] = env.APP_URL;
                headers["X-Title"] = env.APP_NAME;
            }
            let resp = null;
            let lastError = null;
            const maxRetries = 3;
            for (let attempt = 1; attempt <= maxRetries; attempt++) {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), env.AI_TIMEOUT_MS);
                try {
                    resp = await fetch(url, {
                        method: "POST",
                        headers,
                        body: JSON.stringify(body),
                        signal: controller.signal,
                    });
                    clearTimeout(timeoutId);
                    if (!resp.ok) {
                        const text = await resp.text();
                        throw new Error(`AI API ${resp.status}: ${text.slice(0, 500)}`);
                    }
                    break; // success
                }
                catch (err) {
                    clearTimeout(timeoutId);
                    lastError = err;
                    console.error(`[AI API] Attempt ${attempt}/${maxRetries} failed: ${err.message}`);
                    if (attempt < maxRetries) {
                        await new Promise(r => setTimeout(r, 5000));
                    }
                }
            }
            if (!resp || !resp.ok) {
                throw new Error(`AI API failed after ${maxRetries} attempts: ${lastError?.message || "unknown error"}`);
            }
            const data = await resp.json();
            const content = data.choices?.[0]?.message?.content;
            if (!content) {
                throw new Error("AI returned empty content");
            }
            // Parse the JSON response — AI often returns broken JSON with unescaped HTML
            let parsed;
            // Step 1: Strip markdown fences if present
            let cleanContent = content.trim();
            if (cleanContent.startsWith("```")) {
                cleanContent = cleanContent.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
            }
            try {
                parsed = JSON.parse(cleanContent);
            }
            catch {
                // Step 2: Extract JSON object and try to repair common issues
                const jsonMatch = cleanContent.match(/\{[\s\S]*\}/);
                if (!jsonMatch) {
                    // Step 3: Last resort — extract fields individually with regex
                    const extractField = (field) => {
                        const regex = new RegExp(`"${field}"\\s*:\\s*"([\\s\\S]*?)(?:"\\s*[,}\\n]|$)`, 'i');
                        const m = cleanContent.match(regex);
                        return m ? m[1] : null;
                    };
                    const extractArray = (field) => {
                        const regex = new RegExp(`"${field}"\\s*:\\s*\\[([\\s\\S]*?)\\]`, 'i');
                        const m = cleanContent.match(regex);
                        if (!m)
                            return [];
                        return m[1].split(',').map(s => s.replace(/"/g, '').trim()).filter(Boolean);
                    };
                    const extractImagePrompts = () => {
                        const regex = /"imagePrompts"\s*:\s*\[([\s\S]*?)\]/i;
                        const m = cleanContent.match(regex);
                        if (!m)
                            return [];
                        const items = [];
                        const itemRegex = /\{\s*"placement"\s*:\s*"([^"]+)"\s*,\s*"prompt"\s*:\s*"([^"]+)"\s*\}/g;
                        let im;
                        while ((im = itemRegex.exec(m[1])) !== null) {
                            items.push({ placement: im[1], prompt: im[2] });
                        }
                        return items;
                    };
                    parsed = {
                        title: extractField("title") || "Untitled",
                        metaDescription: extractField("metaDescription") || "",
                        body: extractField("body") || cleanContent,
                        slug: extractField("slug") || "untitled",
                        headings: extractArray("headings"),
                        imagePrompts: extractImagePrompts(),
                    };
                }
                // Step 2b: Try parsing the extracted JSON
                try {
                    parsed = JSON.parse(jsonMatch[0]);
                }
                catch {
                    // Step 2c: Repair — escape unescaped newlines and control chars inside string values
                    let repaired = jsonMatch[0];
                    // Remove literal newlines and tabs inside string values (between quotes)
                    repaired = repaired.replace(/"(?:[^"\\]|\\.)*"/g, (match) => {
                        return match.replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
                    });
                    try {
                        parsed = JSON.parse(repaired);
                    }
                    catch {
                        // Step 2d: More aggressive repair — try to fix unescaped quotes in HTML attributes
                        // Extract body field separately since it's usually the problem
                        const bodyMatch = repaired.match(/"body"\s*:\s*"([\s\S]*?)"\s*[,}]\s*"(?:headings|imagePrompts|slug|metaDescription)"/);
                        const bodyContent = bodyMatch ? bodyMatch[1] : "";
                        const titleMatch = repaired.match(/"title"\s*:\s*"([^"]*(?:\\.[^"]*)*)"/);
                        const metaMatch = repaired.match(/"metaDescription"\s*:\s*"([^"]*(?:\\.[^"]*)*)"/);
                        const slugMatch = repaired.match(/"slug"\s*:\s*"([^"]*(?:\\.[^"]*)*)"/);
                        const headingsMatch = repaired.match(/"headings"\s*:\s*\[([\s\S]*?)\]/);
                        // Extract imagePrompts from repaired JSON
                        const imagePromptsMatch = repaired.match(/"imagePrompts"\s*:\s*\[([\s\S]*?)\]/);
                        const extractedImagePrompts = [];
                        if (imagePromptsMatch) {
                            const itemRegex = /\{\s*"placement"\s*:\s*"([^"]+)"\s*,\s*"prompt"\s*:\s*"([^"]+)"\s*\}/g;
                            let im;
                            while ((im = itemRegex.exec(imagePromptsMatch[1])) !== null) {
                                extractedImagePrompts.push({ placement: im[1], prompt: im[2] });
                            }
                        }
                        parsed = {
                            title: titleMatch ? JSON.parse('"' + titleMatch[1] + '"') : "Untitled",
                            metaDescription: metaMatch ? JSON.parse('"' + metaMatch[1] + '"') : "",
                            body: bodyContent || repaired,
                            slug: slugMatch ? JSON.parse('"' + slugMatch[1] + '"') : "untitled",
                            headings: headingsMatch ? headingsMatch[1].split(',').map(s => s.replace(/[\[\]"]/g, '').trim()).filter(Boolean) : [],
                            imagePrompts: extractedImagePrompts,
                        };
                    }
                }
            }
            const wordCount = (parsed.body || "").replace(/<[^>]*>/g, "").split(/\s+/).filter(Boolean).length;
            const result = {
                title: parsed.title || "Untitled",
                metaDescription: parsed.metaDescription || "",
                body: parsed.body || "",
                slug: parsed.slug || (parsed.title || "untitled").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
                headings: parsed.headings || [],
                imagePrompts: parsed.imagePrompts || [],
                wordCount,
                readingTime: Math.max(1, Math.round(wordCount / 200)),
                // "pending" until the image worker records done / partial / failed.
                imageStatus: (parsed.imagePrompts || []).length > 0 ? "pending" : "none",
                imageError: null,
            };
            await prisma.generationJob.update({
                where: { id: jobId },
                data: {
                    status: "completed",
                    result: result,
                    completedAt: new Date(),
                },
            });
            // Enqueue image generation to Redis queue (runs server-side, survives browser disconnect)
            if (result.imagePrompts && result.imagePrompts.length > 0) {
                try {
                    await imageGenerationQueue.add("generate-images", {
                        jobId,
                        imagePrompts: result.imagePrompts,
                        brandingId,
                        userId,
                    });
                    logger.info({ jobId, promptCount: result.imagePrompts.length }, "Image generation job enqueued");
                }
                catch (queueError) {
                    // The post itself is fine; just tell the page images won't come.
                    logger.error({ jobId, error: queueError }, "Could not queue image generation");
                    await prisma.generationJob.update({
                        where: { id: jobId },
                        data: { result: { ...result, imageStatus: "failed", imageError: "The image queue (Redis) is not reachable on the server." } },
                    });
                }
            }
        }
        catch (error) {
            const message = error instanceof Error ? error.message : "Unknown error";
            await prisma.generationJob.update({
                where: { id: jobId },
                data: {
                    status: "failed",
                    errorMessage: message,
                    completedAt: new Date(),
                },
            });
        }
    },
    async getGenerationJob(jobId) {
        return prisma.generationJob.findUnique({
            where: { id: jobId },
            include: { skill: true },
        });
    },
    async deleteGenerationJob(userId, jobId) {
        const job = await prisma.generationJob.findFirst({
            where: { id: jobId, userId },
        });
        if (!job) {
            throw new WordPressServiceError("Generation job not found.", 404);
        }
        await prisma.generationJob.delete({ where: { id: jobId } });
        return { success: true };
    },
    async deleteAllGenerationJobs(userId) {
        const result = await prisma.generationJob.deleteMany({
            where: { userId },
        });
        return { success: true, count: result.count };
    },
    async listGenerationJobs(userId) {
        return prisma.generationJob.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
            include: { skill: true },
        });
    },
    async updateJobResult(userId, jobId, result) {
        const job = await prisma.generationJob.findFirst({
            where: { id: jobId, userId },
        });
        if (!job) {
            throw new WordPressServiceError("Generation job not found.", 404);
        }
        await prisma.generationJob.update({
            where: { id: jobId },
            data: { result: result },
        });
        return { success: true };
    },
    async listModels(userId) {
        // Use user's configured provider if available
        if (userId) {
            try {
                const models = await aiProviderService.listModels(userId);
                return models;
            }
            catch {
                // Fall through to error below
            }
        }
        throw new WordPressServiceError("No AI provider configured. Go to Settings → AI Provider to add your API key.", 400);
    },
    /**
     * Generate images from prompts using OpenAI gpt-image-2 and upload to S3.
     * Image generation is OpenAI-only (OpenRouter has no image API).
     * Uses the user's OpenAI key if configured, otherwise server key.
     */
    async generateImages(userId, imagePrompts, brandingId, title, headings) {
        // Images always use OpenAI: the saved OpenAI key works even when OpenRouter
        // is the active chat provider; otherwise the server key.
        const imageApiKey = await aiProviderService.getOpenAiApiKey(userId).catch(() => env.OPENAI_API_KEY || null);
        if (!imageApiKey) {
            throw new WordPressServiceError("OpenAI API key required for image generation. Configure it in Settings → AI Provider.", 400);
        }
        if (!imagePrompts || imagePrompts.length === 0) {
            throw new WordPressServiceError("No image prompts provided.", 400);
        }
        if (!env.AWS_S3_BUCKET || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
            throw new WordPressServiceError("AWS S3 is not configured for image storage.", 500);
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
        const logoPng = logoBuffer ? await logoAsPng(logoBuffer) : null;
        const results = [];
        for (const imgPrompt of imagePrompts) {
            const isFeatured = imgPrompt.placement === "featured";
            const size = isFeatured ? "1536x1024" : "1024x1024";
            const headingText = getHeadingTextForPlacement(imgPrompt.placement, title || "", headings || []);
            const fullPrompt = imgPrompt.prompt + brandContext + buildTextOverlaySuffix(headingText);
            try {
                const raw = await generateOpenAiImage({ apiKey: imageApiKey, prompt: fullPrompt, size, logoPng });
                const compressed = await compressBlogImage(raw);
                const timestamp = Date.now();
                const filename = `${timestamp}-${imgPrompt.placement.replace(/[^a-z0-9]/gi, "-")}.${compressed.extension}`;
                const s3Key = `${s3Prefix}${filename}`;
                await s3Client.send(new PutObjectCommand({
                    Bucket: bucket,
                    Key: s3Key,
                    Body: compressed.buffer,
                    ContentType: compressed.contentType,
                    CacheControl: "public, max-age=31536000",
                }));
                const proxyUrl = `${env.APP_URL}/api/wordpress/images/${filename}`;
                results.push({
                    placement: imgPrompt.placement,
                    prompt: imgPrompt.prompt,
                    url: proxyUrl,
                    filename,
                });
                logger.info({
                    placement: imgPrompt.placement,
                    s3Key,
                    originalBytes: raw.length,
                    compressedBytes: compressed.buffer.length,
                    contentType: compressed.contentType,
                }, "Image generated, compressed, and uploaded to S3");
            }
            catch (error) {
                logger.error({ error, placement: imgPrompt.placement }, "Image generation error for placement");
            }
        }
        if (results.length === 0) {
            throw new WordPressServiceError("Failed to generate any images.", 502);
        }
        return { images: results };
    },
};
//# sourceMappingURL=wordpress.service.js.map