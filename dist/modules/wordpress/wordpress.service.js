import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "../../lib/prisma.js";
import { logger } from "../../config/logger.js";
import { env } from "../../config/env.js";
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
export const wordpressService = {
    /**
     * Generate SEO-optimized content from a prompt using OpenAI.
     */
    async generateContent(userId, params) {
        if (!env.OPENAI_API_KEY) {
            throw new WordPressServiceError("OpenAI API key is not configured.", 500);
        }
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
            const response = await fetch("https://api.openai.com/v1/chat/completions", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${env.OPENAI_API_KEY}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    model: env.OPENAI_MODEL,
                    messages: [
                        { role: "system", content: systemPrompt },
                        { role: "user", content: userPrompt },
                    ],
                    max_completion_tokens: Math.min(targetWordCount * 3, 16000),
                    temperature: 0.7,
                    response_format: { type: "json_object" },
                }),
                signal: controller.signal,
            });
            clearTimeout(timeout);
            if (!response.ok) {
                const errText = await response.text();
                logger.error({ errText }, "OpenAI content generation failed");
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
        const wpPostData = {
            title: postData.title,
            content: postData.content,
            excerpt: postData.excerpt ?? "",
            status: postData.status ?? "draft",
            categories: postData.categories ?? [],
            tags: postData.tags ?? [],
            featured_image: postData.featuredImage ?? "",
            scheduled_date: postData.scheduledDate ?? "",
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
        const permalink = wpPost.post.permalink;
        // Store the post in our database
        const dbPost = await prisma.wordPressPost.create({
            data: {
                siteId: site.id,
                wpPostId: postId,
                title: postData.title,
                content: postData.content,
                excerpt: postData.excerpt ?? "",
                status: (postData.status ?? "draft"),
                categories: postData.categories ?? [],
                tags: postData.tags ?? [],
                featuredImage: postData.featuredImage ?? null,
                scheduledDate: postData.scheduledDate ?? null,
                permalink: permalink,
            },
        });
        return {
            id: dbPost.id,
            wpPostId: postId,
            title: dbPost.title,
            status: dbPost.status,
            permalink: permalink,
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
    // ─── AI Generation via WindsurfAPI ───
    async generateWithWindsurf(userId, params) {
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
        this.runGenerationLoop(job.id, userId, params.prompt, params.skillId, params.model, params.siteId).catch((error) => {
            logger.error({ error }, `Generation job ${job.id} failed`);
        });
        return job;
    },
    async runGenerationLoop(jobId, userId, prompt, skillId, model, siteId) {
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
            // Load site data if provided
            let siteDataContext = "";
            if (siteId) {
                const siteData = await prisma.wordPressSiteData.findUnique({ where: { siteId } });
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
            const systemPrompt = `You are an expert SEO content writer generating ready-to-publish WordPress content. Generate high-quality, SEO-optimized content based on the user's prompt.

${skillContent ? `## Skill Instructions:\nFollow these skill instructions precisely:\n${skillContent}\n\n` : ""}${siteDataContext ? `${siteDataContext}\n\n` : ""}## Output Format:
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
7. Each imagePrompts entry must have a "placement" (where in the article it goes, e.g. "featured", "after-intro", "after-section-2") and a "prompt" (the actual image generation prompt)
8. Include FAQ schema markup as a <script type="application/ld+json"> tag at the end of the body if the skill requires it
9. Include internal links to cluster pages using <a href="#slug"> format
10. Return ONLY the JSON object, no markdown fences`;
            const messages = [
                { role: "system", content: systemPrompt },
                { role: "user", content: prompt },
            ];
            const url = `${env.WINDSURF_API_URL}/v1/chat/completions`;
            const body = {
                model: model || env.WINDSURF_DEFAULT_MODEL,
                messages,
                max_tokens: env.WINDSURF_MAX_TOKENS,
                stream: false,
            };
            const headers = { "Content-Type": "application/json" };
            if (env.WINDSURF_API_KEY) {
                headers.Authorization = `Bearer ${env.WINDSURF_API_KEY}`;
            }
            let resp = null;
            let lastError = null;
            const maxRetries = 3;
            for (let attempt = 1; attempt <= maxRetries; attempt++) {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), env.WINDSURF_TIMEOUT_MS);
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
                        throw new Error(`WindsurfAPI ${resp.status}: ${text.slice(0, 500)}`);
                    }
                    break; // success
                }
                catch (err) {
                    clearTimeout(timeoutId);
                    lastError = err;
                    console.error(`[WindsurfAPI] Attempt ${attempt}/${maxRetries} failed: ${err.message}`);
                    if (attempt < maxRetries) {
                        await new Promise(r => setTimeout(r, 5000));
                    }
                }
            }
            if (!resp || !resp.ok) {
                throw new Error(`WindsurfAPI failed after ${maxRetries} attempts: ${lastError?.message || "unknown error"}`);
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
                    parsed = {
                        title: extractField("title") || "Untitled",
                        metaDescription: extractField("metaDescription") || "",
                        body: extractField("body") || cleanContent,
                        slug: extractField("slug") || "untitled",
                        headings: extractArray("headings"),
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
                        parsed = {
                            title: titleMatch ? JSON.parse('"' + titleMatch[1] + '"') : "Untitled",
                            metaDescription: metaMatch ? JSON.parse('"' + metaMatch[1] + '"') : "",
                            body: bodyContent || repaired,
                            slug: slugMatch ? JSON.parse('"' + slugMatch[1] + '"') : "untitled",
                            headings: headingsMatch ? headingsMatch[1].split(',').map(s => s.replace(/[\[\]"]/g, '').trim()).filter(Boolean) : [],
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
            };
            await prisma.generationJob.update({
                where: { id: jobId },
                data: {
                    status: "completed",
                    result: result,
                    completedAt: new Date(),
                },
            });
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
    async listGenerationJobs(userId) {
        return prisma.generationJob.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
            include: { skill: true },
        });
    },
    async listModels() {
        const url = `${env.WINDSURF_API_URL}/v1/models`;
        const headers = {};
        if (env.WINDSURF_API_KEY) {
            headers.Authorization = `Bearer ${env.WINDSURF_API_KEY}`;
        }
        const resp = await fetch(url, { headers });
        if (!resp.ok) {
            throw new WordPressServiceError(`WindsurfAPI ${resp.status}`, 502);
        }
        const data = await resp.json();
        return data.data.map((m) => ({ id: m.id, label: m._label }));
    },
};
//# sourceMappingURL=wordpress.service.js.map