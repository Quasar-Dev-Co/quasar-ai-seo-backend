import { writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import type { AnalysisResult } from "./audit-analysis.service.js";
import type {
  CrawledPageRecord,
  KeywordRankingRecord,
  SerpCompetitorRecord,
} from "../types/audit.js";

export interface ReportData {
  summary: string;
  recommendations: string;
  reportJson: Record<string, unknown>;
  scores: {
    overallScore: number;
    technicalScore: number;
    contentScore: number;
    authorityScore: number;
    uxScore: number;
  };
}

interface OpenAIResponse {
  output_text: string;
  status: string;
  incomplete_details?: { reason: string };
}

async function generateWithOpenAI(prompt: string): Promise<string> {
  if (!env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 180000);

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        reasoning: { effort: "low" },
        input: [
          {
            role: "system",
            content: "You are an expert SEO consultant. Generate professional, actionable SEO audit reports. Always respond with valid JSON only, no markdown fences, no extra text.",
          },
          { role: "user", content: prompt },
        ],
        max_output_tokens: 16000,
      }),
      signal: controller.signal,
    });

    const data = (await response.json()) as OpenAIResponse;

    if (data.status === "incomplete" && data.incomplete_details?.reason === "max_output_tokens") {
      logger.warn("OpenAI response incomplete — ran out of tokens during reasoning, retrying with higher limit");
    }

    return data.output_text ?? "";
  } finally {
    clearTimeout(timeout);
  }
}

function buildPrompt(
  targetUrl: string,
  market: string,
  niche: string | undefined,
  crawl: CrawledPageRecord,
  keywords: KeywordRankingRecord[],
  competitors: SerpCompetitorRecord[],
  analysis: AnalysisResult,
): string {
  const topKeywords = keywords
    .slice(0, 30)
    .map((k) => `{ "keyword": "${k.keyword}", "searchVolume": ${k.searchVolume}, "cpc": ${k.cpc ?? "null"}, "competition": ${k.competition ?? "null"} }`)
    .join(", ");

  const topCompetitors = competitors
    .slice(0, 10)
    .map((c) => `{ "domain": "${c.domain}", "estimatedTraffic": "${c.estimatedTraffic}", "keywordsCount": ${c.keywordsCount ?? "null"} }`)
    .join(", ");

  const issues = analysis.issues.map((i) => `{ "severity": "${i.severity}", "category": "${i.category}", "message": "${i.message}" }`).join(", ");

  return `You are auditing the website ${targetUrl} for SEO performance in the ${market} market${niche ? ` in the ${niche} niche` : ""}.

CRAWL DATA:
- Title: ${crawl.title ?? "N/A"}
- Meta Description: ${crawl.metaDescription ?? "N/A"}
- H1: ${crawl.h1 ?? "N/A"}
- Word Count: ${crawl.wordCount ?? 0}
- Internal Links: ${crawl.internalLinksCount}
- External Links: ${crawl.externalLinksCount}
- Indexable: ${crawl.indexable}
- Canonical URL: ${crawl.canonicalUrl ?? "N/A"}
- HTML Lang: ${crawl.htmlLang ?? "N/A"}

ANALYSIS SCORES:
- Overall: ${analysis.scores.overallScore}/100
- Technical: ${analysis.scores.technicalScore}/100
- Content: ${analysis.scores.contentScore}/100
- Authority: ${analysis.scores.authorityScore}/100
- UX: ${analysis.scores.uxScore}/100

ISSUES FOUND: [${issues}]

TOP KEYWORDS: [${topKeywords}]

TOP COMPETITORS: [${topCompetitors}]

Generate a comprehensive SEO audit report as JSON with this structure:
{
  "executiveSummary": "2-3 paragraph summary of the site's SEO health",
  "technicalAnalysis": { "findings": ["..."], "recommendations": ["..."] },
  "contentAnalysis": { "findings": ["..."], "recommendations": ["..."] },
  "keywordOpportunities": { "highValue": ["..."], "quickWins": ["..."], "gaps": ["..."] },
  "competitiveLandscape": { "overview": "...", "topCompetitors": ["..."], "opportunities": ["..."] },
  "actionPlan": [ { "priority": 1, "action": "...", "timeline": "...", "impact": "..." } ],
  "projectedOutcomes": "What results to expect if recommendations are followed"
}

Respond with valid JSON only.`;
}

export const auditReportService = {
  describeStage() {
    return {
      name: "reporting",
      description: "Build structured audit sections and prepare dashboard and PDF-ready output data.",
      outputs: ["summary", "sections", "report_payload"],
    };
  },

  async generate(
    auditJobId: string,
    targetUrl: string,
    market: string,
    niche: string | undefined,
    crawl: CrawledPageRecord,
    keywords: KeywordRankingRecord[],
    competitors: SerpCompetitorRecord[],
    analysis: AnalysisResult,
  ): Promise<ReportData> {
    logger.info({ auditJobId }, "Starting report generation with OpenAI");

    const prompt = buildPrompt(targetUrl, market, niche, crawl, keywords, competitors, analysis);
    const rawResponse = await generateWithOpenAI(prompt);

    let reportJson: Record<string, unknown>;
    try {
      const cleaned = rawResponse.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
      reportJson = JSON.parse(cleaned);
    } catch {
      logger.warn({ auditJobId }, "OpenAI response was not valid JSON, wrapping as raw");
      reportJson = { rawResponse };
    }

    const summary =
      typeof reportJson.executiveSummary === "string"
        ? reportJson.executiveSummary
        : "SEO audit report generated. See full report for details.";

    const actionPlan = Array.isArray(reportJson.actionPlan)
      ? (reportJson.actionPlan as Array<{ action: string; priority: number; impact: string }>)
      : [];

    const recommendations = actionPlan
      .map((a) => `${a.priority}. ${a.action} (Impact: ${a.impact})`)
      .join("\n") || "See full report for recommendations.";

    const reportData: ReportData = {
      summary,
      recommendations,
      reportJson,
      scores: analysis.scores,
    };

    const filePath = this.saveToFile(auditJobId, targetUrl, reportData);

    logger.info({ auditJobId, filePath }, "Report generated and saved to file");

    return { ...reportData, filePath } as ReportData & { filePath: string };
  },

  saveToFile(auditJobId: string, targetUrl: string, data: ReportData): string {
    const outputDir = resolve(process.cwd(), "output");
    mkdirSync(outputDir, { recursive: true });

    const host = targetUrl.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = `${host}_${auditJobId.slice(0, 8)}_${timestamp}.json`;
    const filePath = join(outputDir, filename);

    const fullReport = {
      auditJobId,
      targetUrl,
      generatedAt: new Date().toISOString(),
      scores: data.scores,
      summary: data.summary,
      recommendations: data.recommendations,
      report: data.reportJson,
    };

    writeFileSync(filePath, JSON.stringify(fullReport, null, 2), "utf-8");

    return filePath;
  },
};
