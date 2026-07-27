import { prisma } from "../../lib/prisma.js";
import { logger } from "../../config/logger.js";

export class WordPressServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const wordpressService = {
  /**
   * Connect a WordPress site by verifying the token with the plugin's REST API.
   */
  async connectSite(userId: string, siteUrl: string, token: string) {
    const normalizedUrl = siteUrl.replace(/\/+$/, "");

    // Verify the token by calling the plugin's REST API
    const verifyUrl = `${normalizedUrl}/wp-json/quasar-ai-seo/v1/verify`;
    const res = await fetch(verifyUrl, {
      headers: { "X-Quasar-Token": token },
    });

    if (!res.ok) {
      const errText = await res.text();
      logger.error({ errText, siteUrl: normalizedUrl }, "WordPress plugin verification failed");
      throw new WordPressServiceError(
        "Failed to verify WordPress plugin. Make sure the plugin is installed and active.",
        502,
      );
    }

    const data = (await res.json()) as {
      success: boolean;
      site_info?: {
        site_url: string;
        site_name: string;
        site_desc: string;
        wp_version: string;
        language: string;
        admin_email: string;
      };
    };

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
        if (errJson.message) userMessage = errJson.message;
      } catch {
        if (errText) userMessage = errText;
      }
      throw new WordPressServiceError(userMessage, 502);
    }

    const connectData = (await connectRes.json()) as {
      success: boolean;
      site_url: string;
      site_name: string;
      username: string;
      app_password: string;
    };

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
  async disconnectSite(userId: string, siteUrl: string) {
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
  async getSites(userId: string) {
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
  async getSite(userId: string, siteId: string) {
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
  async publishPost(
    userId: string,
    siteId: string,
    postData: {
      title: string;
      content: string;
      excerpt?: string;
      status?: "draft" | "publish" | "future";
      categories?: string[];
      tags?: string[];
      featuredImage?: string;
      scheduledDate?: string;
    },
  ) {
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

    const wpPost = (await wpRes.json()) as {
      success: boolean;
      post_id: number;
      post: {
        id: number;
        title: string;
        status: string;
        date: string;
        permalink: string;
      };
    };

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
        status: (postData.status ?? "draft") as "draft" | "publish" | "future",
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
  async getPosts(userId: string, siteId: string) {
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
  async syncPosts(userId: string, siteId: string) {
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
    const wpRes = await fetch(
      `${site.siteUrl}/wp-json/quasar-ai-seo/v1/posts?per_page=50`,
      {
        headers: { "X-Quasar-Token": site.token },
      },
    );

    if (!wpRes.ok) {
      throw new WordPressServiceError("Failed to fetch posts from WordPress.", 502);
    }

    const wpData = (await wpRes.json()) as {
      posts: Array<{
        id: number;
        title: string;
        status: string;
        date: string;
        permalink: string;
        excerpt: string;
      }>;
    };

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
};
