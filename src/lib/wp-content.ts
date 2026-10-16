import { createHash } from "node:crypto";

import { canSaveUnfilteredHtml, hasCoreAuth, readPostForEdit, writeRawContent, type CoreResult } from "./wp-core.js";

// Reading and saving a post's exact stored body (post_content) on a connected site.
//
// 1. The plugin's /posts/{id}/content route (plugin 2.2.0+), authenticated by the
//    site token. The body goes through WordPress's HTML filter like every plugin save,
//    and is only saved when that filter would not remove anything (at most it tidies
//    markup formatting), so nothing else in the post can be stripped. From 2.2.2, markup
//    the filter removes that is already in the post (embeds, <style> blocks, scripts,
//    forms) is kept byte for byte around an edit; a refusal names the markup and why.
// 2. Core WordPress (wp/v2) with an application password, for sites that have one and
//    whose user may save unfiltered HTML.
// Older plugins without either can't save a body exactly, so nothing is saved.

type Site = { siteUrl: string; token: string; wpUsername: string; appPassword: string };

export type ContentPost = {
  raw: string; status: string; link: string; postType: string; builder: string; rendered: string;
  /** After a plugin save: WordPress's filter rewrote markup formatting only (" />", quotes, entities). */
  reformatted?: boolean;
  /** Plugin 2.2.2+: markup the filter would remove that is in the post (kept as is by edits). */
  protectedMarkup?: string[] | null;
  /** Plugin 2.2.2+, after a save: the protected markup that was kept byte for byte. */
  keptProtected?: string[];
  pluginVersion?: string;
};

export type ContentChannel = {
  kind: "plugin" | "core";
  post: ContentPost;
  /** Saves a new body based on `post.raw`; refuses when the post changed since it was read. */
  write(content: string): Promise<CoreResult<ContentPost>>;
};

export function pluginUpdateMessage(siteUrl: string): string {
  return `${siteUrl} runs an older Quasar AI SEO plugin that can't save a post body exactly. Install plugin version 2.2.2 on that site (WordPress → Plugins → Add New → Upload Plugin → Replace current with uploaded), then try again.`;
}

const md5 = (text: string) => createHash("md5").update(text, "utf8").digest("hex");
const pluginUrl = (site: Site, postId: number) => `${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1/posts/${postId}/content`;
const pluginHeaders = (site: Site) => ({ "X-Quasar-Token": site.token, "Content-Type": "application/json" });

function toPost(data: unknown, fallbackType: string): ContentPost | null {
  const d = data as {
    content?: unknown; status?: unknown; link?: unknown; post_type?: unknown; builder?: unknown; reformatted?: unknown;
    protected_markup?: unknown; kept_protected?: unknown; plugin_version?: unknown;
  } | null;
  if (!d || typeof d.content !== "string") return null;
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : undefined);
  return {
    raw: d.content,
    status: String(d.status ?? ""),
    link: String(d.link ?? ""),
    postType: String(d.post_type || fallbackType),
    builder: String(d.builder ?? ""),
    rendered: "",
    reformatted: d.reformatted === true,
    protectedMarkup: d.protected_markup === null ? null : list(d.protected_markup),
    keptProtected: list(d.kept_protected),
    pluginVersion: d.plugin_version ? String(d.plugin_version) : undefined,
  };
}

type PluginError = { code: string; message: string; data: Record<string, unknown> };

async function errorCode(res: Response): Promise<PluginError> {
  const body = (await res.json().catch(() => null)) as { code?: string; message?: string; data?: Record<string, unknown> } | null;
  return { code: String(body?.code ?? ""), message: String(body?.message ?? ""), data: body?.data && typeof body.data === "object" ? body.data : {} };
}

/** The exact reason a body was not saved because WordPress's HTML filter would change it, and what to do. */
function filteredMessage(siteUrl: string, err: PluginError, coreNote: string): string {
  const d = err.data;
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
  const markup = list(d.filtered_markup);
  const details = list(d.details);
  const reason = String(d.reason ?? "");
  const fixes: Record<string, string> = {
    new_markup_not_allowed: "Leave that markup out of the new text — plain text, links, bold/italic, lists, headings and images are accepted — or make the edit in the WordPress editor.",
    touches_protected_markup: "Put the change in a normal paragraph away from that markup (pick another find_text), or make this edit in the WordPress editor.",
    unreadable_markup: "Make this edit in the WordPress editor.",
    rest_would_be_filtered: "Make this edit in the WordPress editor.",
    placement: "Put the change in a normal paragraph away from that markup, or make this edit in the WordPress editor.",
  };
  if (!reason) {
    // Plugin 2.2.0/2.2.1: refuses any post with such markup.
    return [
      "Not saved — nothing on the post was changed.",
      "Reason: the post contains markup that WordPress's safety filter removes when the Quasar connection saves it (for example embedded videos/maps, <style> blocks, scripts, forms or special attributes), and the Quasar AI SEO plugin on this site (older than 2.2.2) can only save a post when nothing would be removed.",
      coreNote,
      `What to do: install Quasar AI SEO plugin 2.2.2 on ${siteUrl} (WordPress → Plugins → Add New → Upload Plugin → Replace current with uploaded). It saves small edits next to that markup and keeps the markup exactly as it is. Or make this edit in the WordPress editor.`,
    ].filter(Boolean).join("\n");
  }
  return [
    "Not saved — nothing on the post was changed.",
    `Reason: ${String(d.reason_text || err.message).replace(/^Not saved: /, "")}`,
    details.length ? `Markup involved: ${details.join(", ")}.` : "",
    markup.length ? `Markup in this post that WordPress's filter would remove (kept as is by small edits): ${markup.join(", ")}.` : "",
    coreNote,
    `What to do: ${fixes[reason] ?? "Make this edit in the WordPress editor."}`,
  ].filter(Boolean).join("\n");
}

/** Saves through core WordPress only when its user may save unfiltered HTML; otherwise says why not. */
async function writeViaCore(site: Site, postId: number, postType: string, content: string): Promise<CoreResult<ContentPost> | string> {
  const allowed = await canSaveUnfilteredHtml(site).catch(() => null);
  if (!allowed?.ok) return "The application password could not be used to check permissions, so it was not used.";
  if (!allowed.value) return `The WordPress user "${site.wpUsername}" behind the saved application password is not allowed to save unfiltered HTML (multisite, or DISALLOW_UNFILTERED_HTML on the site), so saving through it would remove the same markup; it was not used.`;
  const core = await openCore(site, postId, postType).catch(() => null);
  if (!core?.ok) return `Saving through the application password failed: ${core?.message ?? "network error"}`;
  return core.value.write(content);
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
            let coreNote = "";
            if (hasCoreAuth(site)) {
              const viaCore = await writeViaCore(site, postId, post.postType, content);
              if (typeof viaCore !== "string") return viaCore;
              coreNote = viaCore;
            }
            return { ok: false, status: 422, message: filteredMessage(site.siteUrl, err, coreNote) };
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
