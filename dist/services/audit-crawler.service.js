import * as cheerio from "cheerio";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
function resolveUrl(href, baseUrl) {
    try {
        return new URL(href, baseUrl).href;
    }
    catch {
        return null;
    }
}
function isIndexable($) {
    const robotsMeta = $('meta[name="robots"]').attr("content")?.toLowerCase() ?? "";
    if (robotsMeta.includes("noindex"))
        return false;
    const xRobotsTag = $('meta[name="x-robots-tag"]').attr("content")?.toLowerCase() ?? "";
    if (xRobotsTag.includes("noindex"))
        return false;
    return true;
}
function detectSchemaTypes($) {
    const types = new Set();
    $('script[type="application/ld+json"]').each((_, el) => {
        const raw = $(el).contents().text().trim();
        if (!raw)
            return;
        try {
            const parsed = JSON.parse(raw);
            const items = Array.isArray(parsed) ? parsed : [parsed];
            for (const item of items) {
                const t = item["@type"];
                if (typeof t === "string")
                    types.add(t);
                else if (Array.isArray(t))
                    t.forEach((x) => types.add(String(x)));
            }
        }
        catch {
            // invalid JSON-LD, skip
        }
    });
    return [...types];
}
function checkMobileFriendly($) {
    const viewport = $('meta[name="viewport"]').attr("content");
    if (!viewport)
        return false;
    return viewport.includes("width=device-width") || viewport.includes("width=device-width, initial-scale");
}
const AI_CRAWLERS = [
    { crawler: "GPTBot", owner: "OpenAI", purpose: "ChatGPT" },
    { crawler: "Google-Extended", owner: "Google", purpose: "Gemini" },
    { crawler: "PerplexityBot", owner: "Perplexity", purpose: "Perplexity" },
    { crawler: "ClaudeBot", owner: "Anthropic", purpose: "Claude" },
    { crawler: "Amazonbot", owner: "Amazon", purpose: "Alexa/Rufus" },
];
function parseAiCrawlerAccess(robotsTxt) {
    if (!robotsTxt) {
        return AI_CRAWLERS.map((c) => ({ ...c, status: "Unknown" }));
    }
    const lines = robotsTxt.toLowerCase().split("\n");
    return AI_CRAWLERS.map((c) => {
        const crawlerLower = c.crawler.toLowerCase();
        let isBlocked = false;
        let foundRule = false;
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (line.startsWith("user-agent:")) {
                const agent = line.replace("user-agent:", "").trim();
                if (agent === "*" || agent === crawlerLower) {
                    for (let j = i + 1; j < lines.length; j++) {
                        const nextLine = lines[j].trim();
                        if (nextLine.startsWith("user-agent:"))
                            break;
                        if (nextLine.startsWith("disallow:")) {
                            const path = nextLine.replace("disallow:", "").trim();
                            if (path === "/" || path === "") {
                                isBlocked = path === "/" ? true : isBlocked;
                                foundRule = true;
                            }
                        }
                        if (nextLine.startsWith("allow:")) {
                            foundRule = true;
                        }
                    }
                }
            }
        }
        return { ...c, status: foundRule ? (isBlocked ? "Blocked" : "Allowed") : "Allowed" };
    });
}
async function fetchRobotsTxt(targetUrl) {
    try {
        const urlObj = new URL(targetUrl);
        const robotsUrl = `${urlObj.protocol}//${urlObj.host}/robots.txt`;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
            const response = await fetch(robotsUrl, {
                signal: controller.signal,
                headers: { "User-Agent": env.CRAWLER_USER_AGENT },
            });
            if (!response.ok)
                return null;
            return await response.text();
        }
        finally {
            clearTimeout(timeout);
        }
    }
    catch {
        return null;
    }
}
export const auditCrawlerService = {
    describeStage() {
        return {
            name: "crawl",
            description: "Crawl every reachable page, extract metadata, headings, canonicals, links, and indexability signals.",
            outputs: ["pages", "technical_signals", "internal_link_map"],
        };
    },
    async crawlHomepage(targetUrl) {
        logger.info({ targetUrl }, "Starting homepage crawl");
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), env.CRAWLER_TIMEOUT_MS);
        const crawlStart = Date.now();
        try {
            const response = await fetch(targetUrl, {
                signal: controller.signal,
                redirect: "follow",
                headers: {
                    "User-Agent": env.CRAWLER_USER_AGENT,
                    Accept: "text/html,application/xhtml+xml",
                },
            });
            const loadTimeMs = Date.now() - crawlStart;
            const finalUrl = response.url || targetUrl;
            const html = await response.text();
            const $ = cheerio.load(html);
            const baseUrl = finalUrl;
            const baseUrlObj = new URL(baseUrl);
            const baseHost = baseUrlObj.hostname.replace(/^www\./, "");
            const httpsEnabled = baseUrlObj.protocol === "https:";
            const title = $("title").first().text().trim() || null;
            const metaDescription = $('meta[name="description"]').attr("content")?.trim() || null;
            const h1 = $("h1").first().text().trim() || null;
            const canonicalHref = $('link[rel="canonical"]').attr("href")?.trim() || null;
            const canonicalUrl = canonicalHref ? resolveUrl(canonicalHref, baseUrl) : null;
            const htmlLang = $("html").attr("lang")?.trim() || null;
            const bodyText = $("body").text().replace(/\s+/g, " ").trim();
            const wordCount = bodyText ? bodyText.split(" ").length : 0;
            let internalLinksCount = 0;
            let externalLinksCount = 0;
            const seenLinks = new Set();
            $("a[href]").each((_, el) => {
                const rawHref = $(el).attr("href");
                if (!rawHref)
                    return;
                if (rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:") || rawHref.startsWith("javascript:")) {
                    return;
                }
                const resolved = resolveUrl(rawHref, baseUrl);
                if (!resolved || seenLinks.has(resolved))
                    return;
                seenLinks.add(resolved);
                try {
                    const linkHost = new URL(resolved).hostname.replace(/^www\./, "");
                    if (linkHost === baseHost) {
                        internalLinksCount++;
                    }
                    else {
                        externalLinksCount++;
                    }
                }
                catch {
                    // ignore invalid URLs
                }
            });
            const indexable = isIndexable($);
            const isMobileFriendly = checkMobileFriendly($);
            const schemaTypes = detectSchemaTypes($);
            const robotsTxtContent = await fetchRobotsTxt(targetUrl);
            const aiCrawlerAccess = parseAiCrawlerAccess(robotsTxtContent);
            const result = {
                url: finalUrl,
                statusCode: response.status,
                title,
                metaDescription,
                h1,
                canonicalUrl,
                htmlLang,
                wordCount,
                internalLinksCount,
                externalLinksCount,
                indexable,
                httpsEnabled,
                loadTimeMs,
                isMobileFriendly,
                schemaTypes,
                robotsTxtContent,
                aiCrawlerAccess,
            };
            logger.info({ url: finalUrl, statusCode: response.status, title, wordCount, internalLinksCount, externalLinksCount, indexable, loadTimeMs, httpsEnabled, schemaTypes }, "Homepage crawl completed");
            return result;
        }
        finally {
            clearTimeout(timeout);
        }
    },
};
//# sourceMappingURL=audit-crawler.service.js.map