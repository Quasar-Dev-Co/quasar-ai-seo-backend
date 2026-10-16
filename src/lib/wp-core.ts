// WordPress core REST API (wp/v2) with the Application Password the plugin created
// when the site was connected. Used where the exact stored post HTML matters: the
// plugin's own update route runs the whole body through wp_kses_post, which can strip
// embeds, scripts and other markup, while core saves an administrator's HTML as given.

type CoreSite = { siteUrl: string; wpUsername: string; appPassword: string };

export type CoreResult<T> = { ok: true; value: T } | { ok: false; status: number; message: string };

export type CorePost = { id: number; type: string; status: string; link: string; raw: string; rendered: string };

const timeout = () => AbortSignal.timeout(30_000);
const base = (site: CoreSite) => `${site.siteUrl.replace(/\/+$/, "")}/wp-json/wp/v2`;

export function hasCoreAuth(site: CoreSite): boolean {
  return !!(site.wpUsername && site.appPassword);
}

function headers(site: CoreSite): Record<string, string> {
  return {
    Authorization: `Basic ${Buffer.from(`${site.wpUsername}:${site.appPassword}`).toString("base64")}`,
    "Content-Type": "application/json",
  };
}

async function failure(res: Response, what: string): Promise<{ ok: false; status: number; message: string }> {
  const body = await res.text().catch(() => "");
  let detail = "";
  try { detail = String((JSON.parse(body) as { message?: string }).message || ""); } catch { detail = body.slice(0, 200); }
  const hint = res.status === 401 || res.status === 403
    ? " WordPress did not accept the saved application password (it may have been revoked, or the host strips the Authorization header). Reconnect the site on the WordPress sites page."
    : "";
  return { ok: false, status: res.status, message: `${what} failed (HTTP ${res.status})${detail ? `: ${detail}` : ""}.${hint}` };
}

const restBaseCache = new Map<string, string>();

/** The wp/v2 route name for a post type ("post" → "posts", "page" → "pages", custom types are looked up). */
export async function restBaseFor(site: CoreSite, postType: string): Promise<CoreResult<string>> {
  if (postType === "post") return { ok: true, value: "posts" };
  if (postType === "page") return { ok: true, value: "pages" };
  const key = `${site.siteUrl}|${postType}`;
  const cached = restBaseCache.get(key);
  if (cached) return { ok: true, value: cached };
  const res = await fetch(`${base(site)}/types/${encodeURIComponent(postType)}?context=edit`, { headers: headers(site), signal: timeout() });
  if (!res.ok) return failure(res, `Looking up the post type "${postType}"`);
  const data = (await res.json().catch(() => null)) as { rest_base?: string } | null;
  if (!data?.rest_base) return { ok: false, status: 0, message: `The post type "${postType}" is not available in the WordPress REST API.` };
  restBaseCache.set(key, data.rest_base);
  return { ok: true, value: data.rest_base };
}

function toCorePost(data: unknown): CorePost | null {
  const d = data as { id?: number; type?: string; status?: string; link?: string; content?: { raw?: string; rendered?: string } } | null;
  if (!d || typeof d.content?.raw !== "string") return null;
  return { id: Number(d.id), type: String(d.type || ""), status: String(d.status || ""), link: String(d.link || ""), raw: d.content.raw, rendered: String(d.content.rendered || "") };
}

/** The post with its exact stored HTML (content.raw) and what WordPress shows (content.rendered). */
export async function readPostForEdit(site: CoreSite, postId: number, postType: string): Promise<CoreResult<CorePost>> {
  const route = await restBaseFor(site, postType);
  if (!route.ok) return route;
  const res = await fetch(`${base(site)}/${route.value}/${postId}?context=edit&_fields=id,type,status,link,content`, { headers: headers(site), signal: timeout() });
  if (!res.ok) return failure(res, "Reading the post");
  const post = toCorePost(await res.json().catch(() => null));
  if (!post) return { ok: false, status: 0, message: "WordPress did not return the post's stored HTML (content.raw)." };
  return { ok: true, value: post };
}

/**
 * Whether the WordPress user behind the application password may save HTML unfiltered
 * (administrators can, except on multisite or with DISALLOW_UNFILTERED_HTML). Without it,
 * a save through core WordPress strips the same markup the plugin route would.
 */
export async function canSaveUnfilteredHtml(site: CoreSite): Promise<CoreResult<boolean>> {
  const res = await fetch(`${base(site)}/users/me?context=edit&_fields=capabilities`, { headers: headers(site), signal: timeout() });
  if (!res.ok) return failure(res, "Checking the WordPress user's permissions");
  const data = (await res.json().catch(() => null)) as { capabilities?: Record<string, boolean> } | null;
  return { ok: true, value: data?.capabilities?.unfiltered_html === true };
}

/** Saves only the post body. Title, excerpt, status, slug, SEO fields and other meta are not sent. */
export async function writeRawContent(site: CoreSite, postId: number, postType: string, content: string): Promise<CoreResult<CorePost>> {
  const route = await restBaseFor(site, postType);
  if (!route.ok) return route;
  const res = await fetch(`${base(site)}/${route.value}/${postId}?context=edit&_fields=id,type,status,link,content`, {
    method: "POST",
    headers: headers(site),
    body: JSON.stringify({ content }),
    signal: timeout(),
  });
  if (!res.ok) return failure(res, "Saving the post");
  const post = toCorePost(await res.json().catch(() => null));
  if (post) return { ok: true, value: post };
  return readPostForEdit(site, postId, postType);
}
