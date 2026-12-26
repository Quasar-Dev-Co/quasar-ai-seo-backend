import { env } from "../../config/env.js";
import { rows } from "./portal.tables.js";

// Website speed in the client portal (Improvements → Website speed): Google PageSpeed Insights loads
// the homepage like a mobile phone. The numbers always come from Google, never from an AI app.
// Needs a free key in GOOGLE_PAGESPEED_API_KEY.

const API = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
/** Below the 60 seconds after which the web server in front of us gives up. */
const TIMEOUT_MS = 52_000;

export type Speed = { score: number; lcpMs: number; tbtMs: number; cls: number };

type Audit = { numericValue?: number };
type Answer = {
  error?: { message?: string; status?: string; details?: Array<{ reason?: string }> };
  lighthouseResult?: { runtimeError?: { code?: string; message?: string }; categories?: { performance?: { score?: number | null } }; audits?: Record<string, Audit> };
};

export async function measureSpeed(url: string): Promise<Speed> {
  const key = env.GOOGLE_PAGESPEED_API_KEY?.trim();
  if (!key) throw new Error("Speed tests are not set up yet: the server has no Google PageSpeed key. An admin adds a free key as GOOGLE_PAGESPEED_API_KEY in the backend's .env and restarts the backend. Never guess speed numbers instead.");
  let response: Response, body: Answer;
  try {
    // The key goes in a header, so it is never part of an address that could end up in a log.
    response = await fetch(`${API}?${new URLSearchParams({ url, strategy: "mobile", category: "performance" })}`, { headers: { "X-Goog-Api-Key": key }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    body = (await response.json()) as Answer;
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") throw new Error("Google needed too long to test this website. Try again in a minute.");
    throw new Error("Google PageSpeed could not be reached. Try again later.");
  }
  if (!response.ok || body.error) {
    if (response.status === 429) throw new Error("Google's limit for speed tests is reached. Try again later.");
    const badKey = response.status === 401 || response.status === 403 || body.error?.details?.some((d) => d.reason === "API_KEY_INVALID");
    if (badKey) throw new Error("Google refused the PageSpeed key. An admin checks GOOGLE_PAGESPEED_API_KEY, and that the PageSpeed Insights API is enabled for it in Google Cloud.");
    throw new Error(`Google could not test this website: ${(body.error?.message ?? `error ${response.status}`).slice(0, 300)}`);
  }
  const result = body.lighthouseResult;
  if (result?.runtimeError?.code && result.runtimeError.code !== "NO_ERROR") throw new Error(`Google could not load this website: ${(result.runtimeError.message ?? result.runtimeError.code).slice(0, 300)}`);
  const value = (id: string) => result?.audits?.[id]?.numericValue;
  const score = result?.categories?.performance?.score, lcp = value("largest-contentful-paint"), tbt = value("total-blocking-time"), cls = value("cumulative-layout-shift");
  if (typeof score !== "number" || lcp === undefined || tbt === undefined || cls === undefined) throw new Error("Google's answer was not complete. Try again in a minute.");
  return { score: Math.round(score * 100), lcpMs: Math.round(lcp), tbtMs: Math.round(tbt), cls: Math.round(cls * 1000) / 1000 };
}

/** The newest approved test and the one before it, or null when nothing is approved yet. */
export async function speedForPortal(siteId: string) {
  const [now, previous] = await rows<Speed & { at: Date }>(
    `SELECT "score", "lcpMs", "tbtMs", "cls", "checkedAt" AS "at" FROM "PortalSpeed" WHERE "siteId" = $1 AND "approval" = 'approved' ORDER BY "checkedAt" DESC, "id" LIMIT 2`, siteId);
  return now ? { now, previous: previous ?? null } : null;
}
