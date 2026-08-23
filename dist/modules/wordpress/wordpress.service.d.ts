export declare class WordPressServiceError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number);
}
export declare const IMAGE_STYLE_SUFFIX = " Style: professional photographic or editorial illustration, realistic, high detail, natural lighting. Do NOT render any text, words, letters, numbers, captions, headlines, labels, or typography anywhere in the image \u2014 pure visual imagery only, not a poster or infographic design.";
interface GeneratedContent {
    title: string;
    metaDescription: string;
    body: string;
    wordCount: number;
    readingTime: number;
    slug: string;
    headings: string[];
}
export declare const wordpressService: {
    /**
     * Generate SEO-optimized content from a prompt using the user's configured AI provider.
     */
    generateContent(userId: string, params: {
        prompt: string;
        contentType?: string;
        tone?: string;
        wordCount?: number;
        language?: string;
        audience?: string;
        callToAction?: string;
        secondaryKeywords?: string;
        outline?: string;
    }): Promise<GeneratedContent>;
    /**
     * Connect a WordPress site by verifying the token with the plugin's REST API.
     */
    connectSite(userId: string, siteUrl: string, token: string): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        siteUrl: string;
        siteName: string;
        token: string;
        appPassword: string;
        wpUsername: string;
        connected: boolean;
        lastSyncAt: Date | null;
    }>;
    /**
     * Disconnect a WordPress site.
     */
    disconnectSite(userId: string, siteUrl: string): Promise<{
        success: boolean;
    }>;
    /**
     * Get all connected WordPress sites for a user.
     */
    getSites(userId: string): Promise<{
        id: string;
        siteUrl: string;
        siteName: string;
        connected: boolean;
        lastSyncAt: Date | null;
        postCount: number;
        recentPosts: {
            id: string;
            title: string;
            status: import("@prisma/client").$Enums.WordPressPostStatus;
            createdAt: Date;
            permalink: string | null;
        }[];
    }[]>;
    /**
     * Get a single WordPress site with its posts.
     */
    getSite(userId: string, siteId: string): Promise<{
        posts: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            title: string;
            status: import("@prisma/client").$Enums.WordPressPostStatus;
            tags: string[];
            siteId: string;
            wpPostId: number | null;
            content: string;
            excerpt: string;
            categories: string[];
            featuredImage: string | null;
            scheduledDate: string | null;
            permalink: string | null;
        }[];
    } & {
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        siteUrl: string;
        siteName: string;
        token: string;
        appPassword: string;
        wpUsername: string;
        connected: boolean;
        lastSyncAt: Date | null;
    }>;
    /**
     * Publish a post to WordPress via the WP REST API.
     */
    publishPost(userId: string, siteId: string, postData: {
        title: string;
        content: string;
        excerpt?: string;
        status?: "draft" | "publish" | "future";
        categories?: string[];
        tags?: string[];
        featuredImage?: string;
        scheduledDate?: string;
    }): Promise<{
        id: string;
        wpPostId: number;
        title: string;
        status: import("@prisma/client").$Enums.WordPressPostStatus;
        permalink: string;
    }>;
    /**
     * Get posts for a WordPress site (from our database).
     */
    getPosts(userId: string, siteId: string): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        title: string;
        status: import("@prisma/client").$Enums.WordPressPostStatus;
        tags: string[];
        siteId: string;
        wpPostId: number | null;
        content: string;
        excerpt: string;
        categories: string[];
        featuredImage: string | null;
        scheduledDate: string | null;
        permalink: string | null;
    }[]>;
    /**
     * Delete a published post record from our database.
     */
    deletePost(userId: string, siteId: string, postId: string): Promise<{
        success: boolean;
    }>;
    /**
     * Sync posts from WordPress (fetch from WP REST API and update our DB).
     */
    syncPosts(userId: string, siteId: string): Promise<{
        wpPostId: number;
        title: string;
        status: string;
        date: string;
        permalink: string;
        excerpt: string;
    }[]>;
    uploadPostSkill(userId: string, filename: string, base64Data: string): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        slug: string;
        description: string;
        userId: string;
        fileName: string;
        filePath: string;
        fileSize: number;
        fileCount: number;
        mainFile: string;
    }>;
    listPostSkills(userId: string): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        slug: string;
        description: string;
        userId: string;
        fileName: string;
        filePath: string;
        fileSize: number;
        fileCount: number;
        mainFile: string;
    }[]>;
    deletePostSkill(userId: string, skillId: string): Promise<{
        success: boolean;
    }>;
    syncSiteData(userId: string, siteId: string): Promise<{
        id: string;
        tags: import("@prisma/client/runtime/library").JsonValue;
        siteUrl: string;
        siteName: string;
        siteId: string;
        language: string;
        categories: import("@prisma/client/runtime/library").JsonValue;
        siteDesc: string;
        wpVersion: string;
        timezone: string;
        adminEmail: string;
        recentPosts: import("@prisma/client/runtime/library").JsonValue;
        totalPages: number;
        totalPosts: number;
        totalDrafts: number;
        syncedAt: Date;
    }>;
    getSiteData(userId: string, siteId: string): Promise<{
        id: string;
        tags: import("@prisma/client/runtime/library").JsonValue;
        siteUrl: string;
        siteName: string;
        siteId: string;
        language: string;
        categories: import("@prisma/client/runtime/library").JsonValue;
        siteDesc: string;
        wpVersion: string;
        timezone: string;
        adminEmail: string;
        recentPosts: import("@prisma/client/runtime/library").JsonValue;
        totalPages: number;
        totalPosts: number;
        totalDrafts: number;
        syncedAt: Date;
    } | null>;
    generateAiContent(userId: string, params: {
        prompt: string;
        companyName?: string;
        url?: string;
        skillId?: string;
        model?: string;
        siteId?: string;
        images?: string[];
        brandingId?: string;
    }): Promise<{
        model: string;
        result: import("@prisma/client/runtime/library").JsonValue | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        status: import("@prisma/client").$Enums.GenerationStatus;
        skillId: string | null;
        prompt: string;
        errorMessage: string | null;
        startedAt: Date | null;
        completedAt: Date | null;
        siteId: string | null;
    }>;
    runGenerationLoop(jobId: string, userId: string, prompt: string, companyName?: string, skillId?: string, model?: string, siteId?: string, images?: string[], sourceUrl?: string, brandingId?: string): Promise<void>;
    getGenerationJob(jobId: string): Promise<({
        skill: {
            name: string;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            slug: string;
            description: string;
            userId: string;
            fileName: string;
            filePath: string;
            fileSize: number;
            fileCount: number;
            mainFile: string;
        } | null;
    } & {
        model: string;
        result: import("@prisma/client/runtime/library").JsonValue | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        status: import("@prisma/client").$Enums.GenerationStatus;
        skillId: string | null;
        prompt: string;
        errorMessage: string | null;
        startedAt: Date | null;
        completedAt: Date | null;
        siteId: string | null;
    }) | null>;
    deleteGenerationJob(userId: string, jobId: string): Promise<{
        success: boolean;
    }>;
    deleteAllGenerationJobs(userId: string): Promise<{
        success: boolean;
        count: number;
    }>;
    listGenerationJobs(userId: string): Promise<({
        skill: {
            name: string;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            slug: string;
            description: string;
            userId: string;
            fileName: string;
            filePath: string;
            fileSize: number;
            fileCount: number;
            mainFile: string;
        } | null;
    } & {
        model: string;
        result: import("@prisma/client/runtime/library").JsonValue | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        userId: string;
        status: import("@prisma/client").$Enums.GenerationStatus;
        skillId: string | null;
        prompt: string;
        errorMessage: string | null;
        startedAt: Date | null;
        completedAt: Date | null;
        siteId: string | null;
    })[]>;
    updateJobResult(userId: string, jobId: string, result: Record<string, unknown>): Promise<{
        success: boolean;
    }>;
    listModels(userId?: string): Promise<{
        id: string;
        label?: string;
    }[]>;
    /**
     * Generate images from prompts using OpenAI gpt-image-2 and upload to S3.
     * Image generation is OpenAI-only (OpenRouter has no image API).
     * Uses the user's OpenAI key if configured, otherwise server key.
     */
    generateImages(userId: string, imagePrompts: Array<{
        placement: string;
        prompt: string;
    }>, brandingId?: string): Promise<{
        images: {
            placement: string;
            prompt: string;
            url: string;
            filename: string;
        }[];
    }>;
};
export {};
