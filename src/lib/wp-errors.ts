// Why a request to a connected WordPress site failed, in words a site owner can act on.
// Every tool that talks to the Quasar AI SEO plugin uses this, so a failure says what
// went wrong (token, firewall, missing route, PHP error, timeout...) and what to do,
// instead of "Failed (HTTP 500)".

export type WpErrorBody = { code: string; message: string; data: Record<string, unknown>; html: boolean; text: string };

/** Reads a failed response once: the WordPress error code/message, or whether it was an HTML page. */
export async function readWpError(res: Response): Promise<WpErrorBody> {
  const text = await res.text().catch(() => "");
  try {
    const json = JSON.parse(text) as { code?: unknown; message?: unknown; data?: unknown };
    return {
      code: String(json.code ?? ""),
      message: String(json.message ?? ""),
      data: json.data && typeof json.data === "object" ? (json.data as Record<string, unknown>) : {},
      html: false,
      text,
    };
  } catch {
    return { code: "", message: "", data: {}, html: /<html|<!doctype/i.test(text), text };
  }
}

const strip = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/**
 * One sentence (or two) that names the cause of a failed plugin request.
 * `action` is what was being done, e.g. "Saving the SEO fields of post 12".
 */
export function explainWpFailure(status: number, body: WpErrorBody, action: string, siteUrl: string): string {
  const detail = body.message ? ` WordPress said: "${body.message}"` : "";
  if (status === 401 || status === 403) {
    if (body.code === "rest_forbidden" || body.code === "rest_cookie_invalid_nonce" || /token/i.test(body.message)) {
      return `${action} failed: the Quasar AI SEO plugin on ${siteUrl} did not accept the connection token (HTTP ${status}). The site was probably reconnected or the token was reset. Reconnect the site on the WordPress sites page.`;
    }
    if (body.code === "site_tools_disabled") {
      return `${action} failed: the site owner switched the Quasar site tools off on ${siteUrl}.`;
    }
    if (body.html || !body.code) {
      return `${action} failed: a firewall or security plugin on ${siteUrl} blocked the request (HTTP ${status}, the reply was a web page, not WordPress). Allow the Quasar server in the firewall (for example Wordfence, Cloudflare or the host's firewall), then try again.`;
    }
    return `${action} failed: WordPress refused it (HTTP ${status}).${detail}`;
  }
  if (status === 404) {
    if (body.code === "rest_no_route") {
      return `${action} failed: the Quasar AI SEO plugin on ${siteUrl} does not have this feature. The plugin is deactivated or older than this feature. Install the latest Quasar AI SEO plugin (WordPress → Plugins → Add New → Upload Plugin → Replace current with uploaded).`;
    }
    if (body.code === "not_found" || body.code === "rest_post_invalid_id") {
      return `${action} failed: that post or page does not exist on ${siteUrl} (it may have been deleted).`;
    }
    return `${action} failed: ${siteUrl} answered "not found" for its WordPress REST API (HTTP 404). The plugin may be deactivated, or a security plugin may hide /wp-json.`;
  }
  if (status === 409) return `${action} failed: the post was changed in WordPress at the same moment. Run it again so it is based on the latest version.`;
  if (status === 413) return `${action} failed: the request is larger than the site's server accepts (HTTP 413).`;
  if (status === 429) return `${action} failed: the site is rate-limiting requests (HTTP 429). Wait a minute and try again.`;
  if (status >= 500) {
    if (/critical error|fatal error/i.test(body.text)) {
      return `${action} failed: WordPress hit a PHP error on ${siteUrl} while doing it (HTTP ${status}, "There has been a critical error"). Another plugin or the theme crashed; the site's PHP error log names it.`;
    }
    if (status === 502 || status === 503 || status === 504) {
      return `${action} failed: ${siteUrl} is down or too slow right now (HTTP ${status} from its server). Try again in a few minutes.`;
    }
    return `${action} failed: WordPress returned a server error (HTTP ${status}).${detail || (body.html ? ` ${strip(body.text).slice(0, 160)}` : "")}`;
  }
  return `${action} failed (HTTP ${status}).${detail}`;
}

/** The cause of a request that never got an answer (DNS, SSL, timeout, refused). */
export function explainNetworkFailure(error: unknown, action: string, siteUrl: string): string {
  const e = error as { name?: string; message?: string; cause?: { code?: string; message?: string } } | null;
  const code = e?.cause?.code ?? "";
  if (e?.name === "TimeoutError" || e?.name === "AbortError") return `${action} failed: ${siteUrl} did not answer in time. The site may be slow or down; try again in a moment.`;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return `${action} failed: the address ${siteUrl} could not be found (DNS). Check the site address on the WordPress sites page.`;
  if (code === "ECONNREFUSED" || code === "ECONNRESET") return `${action} failed: ${siteUrl} refused the connection. The server may be down.`;
  if (/certificate|SSL|TLS/i.test(`${code} ${e?.cause?.message ?? ""} ${e?.message ?? ""}`)) return `${action} failed: ${siteUrl} has an SSL certificate problem, so the connection was not safe to use.`;
  return `${action} failed: could not reach ${siteUrl} (${e?.cause?.message || e?.message || "network error"}).`;
}
