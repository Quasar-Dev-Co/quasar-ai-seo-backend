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

    if (!site.connected || !site.appPassword) {
      throw new WordPressServiceError("WordPress site is not connected.", 400);
    }

    // Create the post via WordPress REST API
    const authHeader =
      "Basic " + Buffer.from(`${site.wpUsername}:${site.appPassword}`).toString("base64");

    const wpPostData: Record<string, unknown> = {
      title: postData.title,
      content: postData.content,
      status: postData.status ?? "draft",
    };

    if (postData.excerpt) wpPostData.excerpt = postData.excerpt;
    if (postData.scheduledDate && postData.status === "future") {
      wpPostData.date = postData.scheduledDate;
    }

    const wpRes = await fetch(`${site.siteUrl}/wp-json/wp/v2/posts`, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(wpPostData),
    });

    if (!wpRes.ok) {
      const errText = await wpRes.text();
      logger.error({ errText }, "WordPress REST API post creation failed");
      throw new WordPressServiceError("Failed to publish post to WordPress.", 502);
    }

    const wpPost = (await wpRes.json()) as {
      id: number;
      link: string;
      status: string;
    };

    // Set categories if provided
    if (postData.categories && postData.categories.length > 0) {
      const catIds: number[] = [];
      for (const catName of postData.categories) {
        // Try to find or create the category
        const catRes = await fetch(`${site.siteUrl}/wp-json/wp/v2/categories?search=${encodeURIComponent(catName)}`, {
          headers: { Authorization: authHeader },
        });
        if (catRes.ok) {
          const cats = (await catRes.json()) as Array<{ id: number; name: string }>;
          const existing = cats.find((c) => c.name.toLowerCase() === catName.toLowerCase());
          if (existing) {
            catIds.push(existing.id);
          } else {
            // Create the category
            const createCatRes = await fetch(`${site.siteUrl}/wp-json/wp/v2/categories`, {
              method: "POST",
              headers: {
                Authorization: authHeader,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ name: catName }),
            });
            if (createCatRes.ok) {
              const newCat = (await createCatRes.json()) as { id: number };
              catIds.push(newCat.id);
            }
          }
        }
      }
      if (catIds.length > 0) {
        await fetch(`${site.siteUrl}/wp-json/wp/v2/posts/${wpPost.id}`, {
          method: "POST",
          headers: {
            Authorization: authHeader,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ categories: catIds }),
        });
      }
    }

    // Set tags if provided
    if (postData.tags && postData.tags.length > 0) {
      await fetch(`${site.siteUrl}/wp-json/wp/v2/posts/${wpPost.id}`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ tags: postData.tags }),
      });
    }

    // Handle featured image
    if (postData.featuredImage) {
      // Upload media
      const mediaRes = await fetch(`${site.siteUrl}/wp-json/wp/v2/media`, {
        method: "POST",
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          source_url: postData.featuredImage,
        }),
      });

      if (mediaRes.ok) {
        const media = (await mediaRes.json()) as { id: number };
        // Set as featured image
        await fetch(`${site.siteUrl}/wp-json/wp/v2/posts/${wpPost.id}`, {
          method: "POST",
          headers: {
            Authorization: authHeader,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ featured_media: media.id }),
        });
      }
    }

    // Store the post in our database
    const dbPost = await prisma.wordPressPost.create({
      data: {
        siteId: site.id,
        wpPostId: wpPost.id,
        title: postData.title,
        content: postData.content,
        excerpt: postData.excerpt ?? "",
        status: (postData.status ?? "draft") as "draft" | "publish" | "future",
        categories: postData.categories ?? [],
        tags: postData.tags ?? [],
        featuredImage: postData.featuredImage ?? null,
        scheduledDate: postData.scheduledDate ?? null,
        permalink: wpPost.link,
      },
    });

    return {
      id: dbPost.id,
      wpPostId: wpPost.id,
      title: dbPost.title,
      status: dbPost.status,
      permalink: wpPost.link,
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

    if (!site.connected || !site.appPassword) {
      throw new WordPressServiceError("WordPress site is not connected.", 400);
    }

    const authHeader =
      "Basic " + Buffer.from(`${site.wpUsername}:${site.appPassword}`).toString("base64");

    // Fetch posts from WordPress
    const wpRes = await fetch(
      `${site.siteUrl}/wp-json/wp/v2/posts?per_page=50&_embed=wp:featuredmedia,author`,
      {
        headers: { Authorization: authHeader },
      },
    );

    if (!wpRes.ok) {
      throw new WordPressServiceError("Failed to fetch posts from WordPress.", 502);
    }

    const wpPosts = (await wpRes.json()) as Array<{
      id: number;
      title: { rendered: string };
      status: string;
      date: string;
      link: string;
      excerpt: { rendered: string };
    }>;

    // Update lastSyncAt
    await prisma.wordPressSite.update({
      where: { id: site.id },
      data: { lastSyncAt: new Date() },
    });

    return wpPosts.map((p) => ({
      wpPostId: p.id,
      title: p.title.rendered,
      status: p.status,
      date: p.date,
      permalink: p.link,
      excerpt: p.excerpt.rendered,
    }));
  },
};
