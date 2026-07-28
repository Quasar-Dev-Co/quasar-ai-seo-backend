import { wordpressService, WordPressServiceError } from "./wordpress.service.js";
export async function generateContentController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const body = request.body;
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
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function connectSiteController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { siteUrl, token } = request.body;
    if (!siteUrl || !token) {
        response.status(400).json({ message: "siteUrl and token are required." });
        return;
    }
    try {
        const site = await wordpressService.connectSite(request.user.sub, siteUrl, token);
        response.json({ success: true, site });
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function disconnectSiteController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { siteUrl } = request.body;
    if (!siteUrl) {
        response.status(400).json({ message: "siteUrl is required." });
        return;
    }
    try {
        const result = await wordpressService.disconnectSite(request.user.sub, siteUrl);
        response.json(result);
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function getSitesController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const sites = await wordpressService.getSites(request.user.sub);
        response.json({ sites });
    }
    catch (error) {
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function getSiteController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { siteId } = request.params;
    try {
        const site = await wordpressService.getSite(request.user.sub, siteId);
        response.json({ site });
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function publishPostController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { siteId } = request.params;
    const body = request.body;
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
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function getPostsController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { siteId } = request.params;
    try {
        const posts = await wordpressService.getPosts(request.user.sub, siteId);
        response.json({ posts });
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function syncPostsController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { siteId } = request.params;
    try {
        const posts = await wordpressService.syncPosts(request.user.sub, siteId);
        response.json({ success: true, posts });
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
// ─── Post Skills ───
export async function listPostSkillsController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const skills = await wordpressService.listPostSkills(request.user.sub);
        response.json({ skills });
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function uploadPostSkillController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { filename, data } = request.body;
    if (!filename || !data) {
        response.status(400).json({ message: "filename and data are required." });
        return;
    }
    try {
        const skill = await wordpressService.uploadPostSkill(request.user.sub, filename, data);
        response.json({ skill });
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function deletePostSkillController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { skillId } = request.params;
    try {
        const result = await wordpressService.deletePostSkill(request.user.sub, skillId);
        response.json(result);
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
// ─── Site Data Sync ───
export async function syncSiteDataController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { siteId } = request.params;
    try {
        const data = await wordpressService.syncSiteData(request.user.sub, siteId);
        response.json({ success: true, data });
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function getSiteDataController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { siteId } = request.params;
    try {
        const data = await wordpressService.getSiteData(request.user.sub, siteId);
        response.json({ data });
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
// ─── AI Generation via WindsurfAPI ───
export async function generateWindsurfController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const body = request.body;
    if (!body.prompt) {
        response.status(400).json({ message: "prompt is required." });
        return;
    }
    try {
        const job = await wordpressService.generateWithWindsurf(request.user.sub, {
            prompt: body.prompt,
            skillId: body.skillId,
            model: body.model,
            siteId: body.siteId,
        });
        response.json({ job });
    }
    catch (error) {
        if (error instanceof WordPressServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function getGenerationJobController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { jobId } = request.params;
    try {
        const job = await wordpressService.getGenerationJob(jobId);
        if (!job) {
            response.status(404).json({ message: "Job not found." });
            return;
        }
        response.json({ job });
    }
    catch {
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function listGenerationJobsController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const jobs = await wordpressService.listGenerationJobs(request.user.sub);
        response.json({ jobs });
    }
    catch {
        response.status(500).json({ message: "Internal server error." });
    }
}
// ─── AI Models ───
export async function listModelsController(_request, response) {
    try {
        const models = await wordpressService.listModels();
        response.json({ models });
    }
    catch {
        response.status(500).json({ message: "Failed to fetch models." });
    }
}
//# sourceMappingURL=wordpress.controller.js.map