import * as cheerio from "cheerio";

import { env } from "../config/env.js";
import { logger } from "../config/logger.js";

export interface CrawledPageData {
  url: string;
  statusCode: number;
  title: string | null;
  metaDescription: string | null;
  h1: string | null;
  canonicalUrl: string | null;
  htmlLang: string | null;
  wordCount: number;
  internalLinksCount: number;
  externalLinksCount: number;
  indexable: boolean;
}

function resolveUrl(href: string, baseUrl: string): string | null {
  try {
    return new URL(href, baseUrl).href;
  } catch {
    return null;
  }
}

function isIndexable($: cheerio.CheerioAPI): boolean {
  const robotsMeta = $('meta[name="robots"]').attr("content")?.toLowerCase() ?? "";
  if (robotsMeta.includes("noindex")) return false;

  const xRobotsTag = $('meta[name="x-robots-tag"]').attr("content")?.toLowerCase() ?? "";
  if (xRobotsTag.includes("noindex")) return false;

  return true;
}

export const auditCrawlerService = {
  describeStage() {
    return {
      name: "crawl",
      description:
        "Crawl every reachable page, extract metadata, headings, canonicals, links, and indexability signals.",
      outputs: ["pages", "technical_signals", "internal_link_map"],
    };
  },

  async crawlHomepage(targetUrl: string): Promise<CrawledPageData> {
    logger.info({ targetUrl }, "Starting homepage crawl");

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), env.CRAWLER_TIMEOUT_MS);

    try {
      const response = await fetch(targetUrl, {
        signal: controller.signal,
        redirect: "follow",
        headers: {
          "User-Agent": env.CRAWLER_USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
        },
      });

      const finalUrl = response.url || targetUrl;
      const html = await response.text();
      const $ = cheerio.load(html);

      const baseUrl = finalUrl;
      const baseUrlObj = new URL(baseUrl);
      const baseHost = baseUrlObj.hostname.replace(/^www\./, "");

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
      const seenLinks = new Set<string>();

      $("a[href]").each((_, el) => {
        const rawHref = $(el).attr("href");
        if (!rawHref) return;

        if (rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:") || rawHref.startsWith("javascript:")) {
          return;
        }

        const resolved = resolveUrl(rawHref, baseUrl);
        if (!resolved || seenLinks.has(resolved)) return;
        seenLinks.add(resolved);

        try {
          const linkHost = new URL(resolved).hostname.replace(/^www\./, "");
          if (linkHost === baseHost) {
            internalLinksCount++;
          } else {
            externalLinksCount++;
          }
        } catch {
          // ignore invalid URLs
        }
      });

      const indexable = isIndexable($);

      const result: CrawledPageData = {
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
      };

      logger.info(
        { url: finalUrl, statusCode: response.status, title, wordCount, internalLinksCount, externalLinksCount, indexable },
        "Homepage crawl completed",
      );

      return result;
    } finally {
      clearTimeout(timeout);
    }
  },
};
