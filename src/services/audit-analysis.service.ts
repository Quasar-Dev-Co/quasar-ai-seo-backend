import { logger } from "../config/logger.js";
import type {
  CrawledPageRecord,
  KeywordRankingRecord,
  SerpCompetitorRecord,
} from "../types/audit.js";

export interface AnalysisScores {
  overallScore: number;
  technicalScore: number;
  contentScore: number;
  authorityScore: number;
  uxScore: number;
}

export interface AnalysisIssue {
  severity: "critical" | "warning" | "info";
  category: string;
  message: string;
}

export interface AnalysisResult {
  scores: AnalysisScores;
  issues: AnalysisIssue[];
  priorities: Array<{ priority: number; action: string; impact: string }>;
}

function scoreTechnical(crawl: CrawledPageRecord): { score: number; issues: AnalysisIssue[] } {
  let score = 100;
  const issues: AnalysisIssue[] = [];

  if (crawl.statusCode && crawl.statusCode >= 400) {
    score -= 30;
    issues.push({ severity: "critical", category: "technical", message: `Homepage returned status ${crawl.statusCode}` });
  }

  if (!crawl.title) {
    score -= 15;
    issues.push({ severity: "critical", category: "technical", message: "Missing <title> tag" });
  } else if (crawl.title.length > 60) {
    score -= 5;
    issues.push({ severity: "warning", category: "technical", message: `Title tag is ${crawl.title.length} chars — ideally under 60` });
  }

  if (!crawl.metaDescription) {
    score -= 10;
    issues.push({ severity: "warning", category: "technical", message: "Missing meta description" });
  } else if (crawl.metaDescription.length > 160) {
    score -= 3;
    issues.push({ severity: "info", category: "technical", message: `Meta description is ${crawl.metaDescription.length} chars — ideally under 160` });
  }

  if (!crawl.canonicalUrl) {
    score -= 5;
    issues.push({ severity: "warning", category: "technical", message: "Missing canonical URL tag" });
  }

  if (!crawl.htmlLang) {
    score -= 5;
    issues.push({ severity: "warning", category: "technical", message: "Missing html lang attribute" });
  }

  if (!crawl.indexable) {
    score -= 20;
    issues.push({ severity: "critical", category: "technical", message: "Page is not indexable (noindex directive found)" });
  }

  if (crawl.internalLinksCount < 5) {
    score -= 10;
    issues.push({ severity: "warning", category: "technical", message: `Only ${crawl.internalLinksCount} internal links — low internal linking` });
  }

  if (!crawl.httpsEnabled) {
    score -= 15;
    issues.push({ severity: "critical", category: "technical", message: "Site is not served over HTTPS" });
  }

  if (crawl.loadTimeMs > 4000) {
    score -= 10;
    issues.push({ severity: "warning", category: "technical", message: `Page load time is ${(crawl.loadTimeMs / 1000).toFixed(2)}s — above 4s threshold` });
  } else if (crawl.loadTimeMs > 2000) {
    score -= 5;
    issues.push({ severity: "info", category: "technical", message: `Page load time is ${(crawl.loadTimeMs / 1000).toFixed(2)}s — could be improved` });
  }

  if (crawl.isMobileFriendly === false) {
    score -= 10;
    issues.push({ severity: "warning", category: "technical", message: "Missing mobile-friendly viewport meta tag" });
  }

  if (crawl.schemaTypes.length === 0) {
    score -= 5;
    issues.push({ severity: "info", category: "technical", message: "No structured data (schema.org) detected" });
  }

  return { score: Math.max(0, score), issues };
}

function scoreContent(crawl: CrawledPageRecord, keywords: KeywordRankingRecord[]): { score: number; issues: AnalysisIssue[] } {
  let score = 100;
  const issues: AnalysisIssue[] = [];

  if (crawl.wordCount !== null && crawl.wordCount < 300) {
    score -= 25;
    issues.push({ severity: "critical", category: "content", message: `Word count is only ${crawl.wordCount} — thin content` });
  } else if (crawl.wordCount !== null && crawl.wordCount < 600) {
    score -= 10;
    issues.push({ severity: "warning", category: "content", message: `Word count is ${crawl.wordCount} — consider expanding content` });
  }

  if (!crawl.h1) {
    score -= 10;
    issues.push({ severity: "warning", category: "content", message: "Missing H1 heading" });
  }

  if (keywords.length === 0) {
    score -= 20;
    issues.push({ severity: "warning", category: "content", message: "No ranking keywords found — site may lack organic visibility" });
  } else if (keywords.length < 10) {
    score -= 10;
    issues.push({ severity: "info", category: "content", message: `Only ${keywords.length} ranking keywords — limited keyword footprint` });
  }

  const totalSearchVolume = keywords.reduce((sum, k) => sum + k.searchVolume, 0);
  if (totalSearchVolume < 1000) {
    score -= 10;
    issues.push({ severity: "info", category: "content", message: `Total search volume across keywords is low (${totalSearchVolume})` });
  }

  return { score: Math.max(0, score), issues };
}

function scoreAuthority(competitors: SerpCompetitorRecord[], keywords: KeywordRankingRecord[]): { score: number; issues: AnalysisIssue[] } {
  let score = 100;
  const issues: AnalysisIssue[] = [];

  if (competitors.length === 0) {
    score -= 15;
    issues.push({ severity: "warning", category: "authority", message: "No SERP competitors identified — limited competitive data" });
  }

  const highTrafficCompetitors = competitors.filter(
    (c) => c.estimatedTraffic && BigInt(c.estimatedTraffic) > BigInt(1000000),
  );
  if (highTrafficCompetitors.length > 5) {
    score -= 10;
    issues.push({ severity: "info", category: "authority", message: `${highTrafficCompetitors.length} competitors with 1M+ estimated traffic — high competition niche` });
  }

  const avgCompetition = keywords.length > 0
    ? keywords.reduce((sum, k) => sum + (k.competition ?? 0), 0) / keywords.length
    : 0;
  if (avgCompetition > 0.7) {
    score -= 10;
    issues.push({ severity: "warning", category: "authority", message: `Average keyword competition is high (${avgCompetition.toFixed(2)}) — harder to rank` });
  }

  return { score: Math.max(0, score), issues };
}

function scoreUx(crawl: CrawledPageRecord): { score: number; issues: AnalysisIssue[] } {
  let score = 100;
  const issues: AnalysisIssue[] = [];

  if (crawl.externalLinksCount > crawl.internalLinksCount && crawl.internalLinksCount < 10) {
    score -= 10;
    issues.push({ severity: "warning", category: "ux", message: "More external than internal links — link equity may be leaking" });
  }

  if (crawl.wordCount !== null && crawl.wordCount > 5000) {
    score -= 5;
    issues.push({ severity: "info", category: "ux", message: "Very long page content — consider breaking into sections or pagination" });
  }

  if (crawl.internalLinksCount > 100) {
    score -= 5;
    issues.push({ severity: "info", category: "ux", message: "High number of internal links — may dilute link equity" });
  }

  return { score: Math.max(0, score), issues };
}

export const auditAnalysisService = {
  describeStage() {
    return {
      name: "analysis",
      description: "Score technical health, speed, on-page depth, authority, and positioning to generate recommendations.",
      outputs: ["scores", "issues", "priorities"],
    };
  },

  analyze(
    crawl: CrawledPageRecord,
    keywords: KeywordRankingRecord[],
    competitors: SerpCompetitorRecord[],
  ): AnalysisResult {
    logger.info(
      { keywordCount: keywords.length, competitorCount: competitors.length },
      "Starting analysis",
    );

    const tech = scoreTechnical(crawl);
    const content = scoreContent(crawl, keywords);
    const authority = scoreAuthority(competitors, keywords);
    const ux = scoreUx(crawl);

    const allIssues = [...tech.issues, ...content.issues, ...authority.issues, ...ux.issues];

    const overallScore = Math.round(
      (tech.score * 0.35 + content.score * 0.25 + authority.score * 0.25 + ux.score * 0.15),
    );

    const priorities = allIssues
      .filter((i) => i.severity === "critical" || i.severity === "warning")
      .sort((a, b) => {
        const order = { critical: 0, warning: 1, info: 2 };
        return order[a.severity] - order[b.severity];
      })
      .slice(0, 10)
      .map((issue, idx) => ({
        priority: idx + 1,
        action: issue.message,
        impact: issue.severity === "critical" ? "High" : "Medium",
      }));

    const result: AnalysisResult = {
      scores: {
        overallScore,
        technicalScore: tech.score,
        contentScore: content.score,
        authorityScore: authority.score,
        uxScore: ux.score,
      },
      issues: allIssues,
      priorities,
    };

    logger.info({ scores: result.scores, issueCount: result.issues.length }, "Analysis completed");

    return result;
  },
};
