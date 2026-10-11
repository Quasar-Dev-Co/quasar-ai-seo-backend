import { createHash } from "node:crypto";

import { hasCoreAuth, readPostForEdit, writeRawContent, type CoreResult } from "./wp-core.js";

// Reading and saving a post's exact stored body (post_content) on a connected site.
//
// 1. The plugin's /posts/{id}/content route (plugin 2.2.0+), authenticated by the
//    site token. The body goes through WordPress's HTML filter like every plugin save,
//    and is only saved when that filter would not remove anything (at most it tidies
//    markup formatting), so nothing else in the post can be stripped.
// 2. Core WordPress (wp/v2) with an application password, for sites that have one.
// Older plugins without either can't save a body exactly, so nothing is saved.

type Site = { siteUrl: string; token: string; wpUsername: string; appPassword: string };

export type ContentPost = {
  raw: string; status: string; link: string; postType: string; builder: string; rendered: string;
  /** After a plugin save: WordPress's filter rewrote markup formatting only (" />", quotes, entities). */
  reformatted?: boolean;
};

export type ContentChannel = {
  kind: "plugin" | "core";
  post: ContentPost;
  /** Saves a new body based on `post.raw`; refuses when the post changed since it was read. */
  write(content: string): Promise<CoreResult<ContentPost>>;
};

export function pluginUpdateMessage(siteUrl: string): string {
  return `${siteUrl} runs an older Quasar AI SEO plugin that can't save a post body exactly. Install plugin version 2.2.0 or newer on that site (WordPress → Plugins → Add New → Upload Plugin → Replace current with uploaded), then try again.`;
}

const md5 = (text: string) => createHash("md5").update(text, "utf8").digest("hex");
const pluginUrl = (site: Site, postId: number) => `${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1/posts/${postId}/content`;
const pluginHeaders = (site: Site) => ({ "X-Quasar-Token": site.token, "Content-Type": "application/json" });

function toPost(data: unknown, fallbackType: string): ContentPost | null {
  const d = data as { content?: unknown; status?: unknown; link?: unknown; post_type?: unknown; builder?: unknown; reformatted?: unknown } | null;
  if (!d || typeof d.content !== "string") return null;
  return {
    raw: d.content,
    status: String(d.status ?? ""),
    link: String(d.link ?? ""),
    postType: String(d.post_type || fallbackType),
    builder: String(d.builder ?? ""),
    rendered: "",
    reformatted: d.reformatted === true,
  };
}

async function errorCode(res: Response): Promise<{ code: string; message: string }> {
  const data = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
  return { code: String(data?.code ?? ""), message: String(data?.message ?? "") };
}

function coreChannel(site: Site, postId: number, postType: string, post: ContentPost): ContentChannel {
  return {
    kind: "core",
    post,
    async write(content) {
      // Core WordPress can't refuse a stale write itself, so check right before saving.
      const fresh = await readPostForEdit(site, postId, postType).catch(() => null);
      if (fresh?.ok && fresh.value.raw !== post.raw) return { ok: false, status: 409, message: "The post was changed in WordPress a moment ago. Run the edit again so it is based on the latest version." };
      const saved = await writeRawContent(site, postId, postType, content);
      if (!saved.ok) return saved;
      return { ok: true, value: { ...post, raw: saved.value.raw, status: saved.value.status, link: saved.value.link || post.link, rendered: saved.value.rendered } };
    },
  };
}

async function openCore(site: Site, postId: number, postType: string): Promise<CoreResult<ContentChannel>> {
  const read = await readPostForEdit(site, postId, postType);
  if (!read.ok) return read;
  const p = read.value;
  return { ok: true, value: coreChannel(site, postId, postType, { raw: p.raw, status: p.status, link: p.link, postType, builder: "", rendered: p.rendered }) };
}

export async function openContentChannel(site: Site, postId: number, postType: string): Promise<CoreResult<ContentChannel>> {
  const res = await fetch(pluginUrl(site, postId), { headers: pluginHeaders(site), signal: AbortSignal.timeout(20_000) }).catch(() => null);

  if (res?.ok) {
    const post = toPost(await res.json().catch(() => null), postType);
    if (post) {
      const channel: ContentChannel = {
        kind: "plugin",
        post,
        async write(content) {
          const saved = await fetch(pluginUrl(site, postId), {
            method: "POST",
            headers: pluginHeaders(site),
            body: JSON.stringify({ content, expected_hash: md5(post.raw) }),
            signal: AbortSignal.timeout(30_000),
          });
          if (saved.ok) {
            const after = toPost(await saved.json().catch(() => null), postType);
            if (after) return { ok: true, value: after };
            return { ok: false, status: 0, message: "WordPress saved the post but did not return it, so the result could not be checked." };
          }
          const err = await errorCode(saved);
          if (saved.status === 409) return { ok: false, status: 409, message: "The post was changed in WordPress a moment ago. Run the edit again so it is based on the latest version." };
          if (saved.status === 422 && err.code === "would_be_filtered") {
            // An application password lets an administrator save the body as is.
            if (hasCoreAuth(site)) {
              const core = await openCore(site, postId, post.postType).catch(() => null);
              if (core?.ok) return core.value.write(content);
            }
            return { ok: false, status: 422, message: "WordPress would filter other parts of this post when saving it (it contains markup such as embeds, scripts, forms or special styling), so it was not saved. Make this edit in the WordPress editor." };
          }
          return { ok: false, status: saved.status, message: `Saving the post failed (HTTP ${saved.status})${err.message ? `: ${err.message}` : ""}.` };
        },
      };
      return { ok: true, value: channel };
    }
  } else if (res) {
    const err = await errorCode(res);
    if (res.status === 404 && err.code === "not_found") return { ok: false, status: 404, message: `Post ${postId} was not found on ${site.siteUrl}.` };
    if (res.status === 401 || res.status === 403) return { ok: false, status: res.status, message: "The WordPress plugin did not accept the connection token. Reconnect the site on the WordPress sites page." };
    // 404 rest_no_route: an older plugin without this route.
  }

  if (hasCoreAuth(site)) return openCore(site, postId, postType);
  if (!res) return { ok: false, status: 0, message: `Could not reach ${site.siteUrl}.` };
  return { ok: false, status: 0, message: pluginUpdateMessage(site.siteUrl) };
}
