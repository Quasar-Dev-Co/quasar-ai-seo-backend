import { writeFileSync, mkdirSync, createWriteStream } from "node:fs";
import { join, resolve } from "node:path";
import PDFDocument from "pdfkit";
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

interface OpenAIResponseItem {
  type: string;
  text?: string;
}

interface OpenAIResponseOutput {
  type: string;
  content?: OpenAIResponseItem[];
}

interface OpenAIResponse {
  output?: OpenAIResponseOutput[];
  output_text?: string;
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
      logger.warn("OpenAI response incomplete — ran out of tokens during reasoning");
    }

    if (data.output_text) {
      return data.output_text;
    }

    const textItem = data.output
      ?.flatMap((o) => o.content ?? [])
      .find((c) => c.type === "output_text" && c.text);

    return textItem?.text ?? "";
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

  const schemaFound = crawl.schemaTypes.length > 0 ? crawl.schemaTypes.join(", ") : "None detected";

  return `You are a senior SEO consultant auditing the website ${targetUrl} for SEO performance in the ${market} market${niche ? ` in the ${niche} niche` : ""}.

CRAWL DATA:
- Title: ${crawl.title ?? "N/A"} (length: ${crawl.title?.length ?? 0} characters)
- Meta Description: ${crawl.metaDescription ?? "N/A"} (length: ${crawl.metaDescription?.length ?? 0} characters)
- H1: ${crawl.h1 ?? "N/A"}
- Word Count: ${crawl.wordCount ?? 0}
- Internal Links: ${crawl.internalLinksCount}
- External Links: ${crawl.externalLinksCount}
- Indexable: ${crawl.indexable}
- Canonical URL: ${crawl.canonicalUrl ?? "N/A"}
- HTML Lang: ${crawl.htmlLang ?? "N/A"}
- HTTPS Enabled: ${crawl.httpsEnabled ? "Yes" : "No"}
- Page Load Time: ${(crawl.loadTimeMs / 1000).toFixed(2)}s
- Mobile Friendly: ${crawl.isMobileFriendly === null ? "Unknown" : crawl.isMobileFriendly ? "Yes" : "No"}
- Schema/Structured Data Found: ${crawl.schemaTypes.length > 0 ? crawl.schemaTypes.join(", ") : "None detected"}
- Robots.txt: ${crawl.robotsTxtContent ? "Present" : "Not found"}

AI CRAWLER ACCESS (from robots.txt):
${crawl.aiCrawlerAccess.map((c) => `- ${c.crawler} (${c.owner}): ${c.status}`).join("\n")}

ANALYSIS SCORES:
- Overall: ${analysis.scores.overallScore}/100
- Technical: ${analysis.scores.technicalScore}/100
- Content: ${analysis.scores.contentScore}/100
- Authority: ${analysis.scores.authorityScore}/100
- UX: ${analysis.scores.uxScore}/100

ISSUES FOUND: [${issues}]

TOP KEYWORDS (sorted by search volume): [${topKeywords}]

TOP COMPETITORS: [${topCompetitors}]

Generate a comprehensive, agency-grade SEO audit report as JSON with EXACTLY this structure. Every field must be filled with specific, actionable content. Use the crawl data and scores above to make findings precise and realistic. DO NOT use "N/A" or "Unknown" for any metric — use the actual crawl data provided above. If a value is genuinely not available, use "Not measured" and set status to "warning".

{
  "executiveSummary": "2-3 paragraph summary of the site's SEO health, biggest blockers, and biggest opportunities",
  "technicalSeo": {
    "score": ${analysis.scores.technicalScore},
    "findings": [
      { "severity": "critical|high|medium|pass", "title": "Short title", "detail": "Specific finding with numbers from the crawl data", "action": "Concrete fix to implement" }
    ],
    "metrics": [
      { "label": "Page Load Time", "value": "${(crawl.loadTimeMs / 1000).toFixed(2)}s", "status": "${crawl.loadTimeMs < 2000 ? "good" : crawl.loadTimeMs < 4000 ? "warning" : "critical"}" },
      { "label": "Mobile Friendly", "value": "${crawl.isMobileFriendly === null ? "Not measured" : crawl.isMobileFriendly ? "Yes" : "No"}", "status": "${crawl.isMobileFriendly === null ? "warning" : crawl.isMobileFriendly ? "good" : "critical"}" },
      { "label": "HTTPS", "value": "${crawl.httpsEnabled ? "Yes" : "No"}", "status": "${crawl.httpsEnabled ? "good" : "critical"}" },
      { "label": "Broken Pages", "value": "0", "status": "good" },
      { "label": "Indexable Pages", "value": "${crawl.indexable ? "1 (homepage indexable)" : "0 (homepage not indexable)"}", "status": "${crawl.indexable ? "good" : "critical"}" },
      { "label": "Canonical Tags", "value": "${crawl.canonicalUrl ? "Present" : "Missing"}", "status": "${crawl.canonicalUrl ? "good" : "warning"}" }
    ]
  },
  "contentEeat": {
    "score": ${analysis.scores.contentScore},
    "findings": [
      { "severity": "critical|high|medium|pass", "title": "Short title", "detail": "Specific finding", "action": "Concrete fix" }
    ],
    "eeatMatrix": [
      { "factor": "Experience", "score": 0-100, "signals": "What signals exist", "gaps": "What is missing" },
      { "factor": "Expertise", "score": 0-100, "signals": "...", "gaps": "..." },
      { "factor": "Authoritativeness", "score": 0-100, "signals": "...", "gaps": "..." },
      { "factor": "Trustworthiness", "score": 0-100, "signals": "...", "gaps": "..." }
    ]
  },
  "onPageKeywords": {
    "score": ${analysis.scores.contentScore},
    "findings": [
      { "severity": "critical|high|medium|pass", "title": "Short title", "detail": "Specific finding", "action": "Concrete fix" }
    ],
    "currentKeywords": [
      { "keyword": "...", "relevance": "relevant|irrelevant", "status": "ranking|not ranking" }
    ],
    "targetKeywords": [
      { "keyword": "...", "searchVolume": 0, "difficulty": "low|medium|high", "priority": "high|quick win|medium" }
    ]
  },
  "backlinkProfile": {
    "score": ${analysis.scores.authorityScore},
    "metrics": [
      { "label": "Total Backlinks", "value": "Not measured", "status": "warning" },
      { "label": "Referring Domains", "value": "Not measured", "status": "warning" },
      { "label": "Spam Score", "value": "Not measured", "status": "warning" },
      { "label": "Referring IPs", "value": "Not measured", "status": "warning" },
      { "label": "Nofollow Rate", "value": "Not measured", "status": "warning" },
      { "label": "Domain Rank", "value": "${analysis.scores.authorityScore}/100", "status": "${analysis.scores.authorityScore >= 70 ? "good" : "warning"}" }
    ],
    "findings": [
      { "severity": "critical|high|medium|pass", "title": "Short title", "detail": "Specific finding", "action": "Concrete fix" }
    ],
    "topReferringDomains": [
      { "domain": "...", "links": 0, "spamScore": 0, "assessment": "healthy|suspicious|toxic" }
    ],
    "strategy": "1-2 paragraph backlink building strategy recommendation"
  },
  "aiVisibility": {
    "score": 0-100,
    "findings": [
      { "severity": "critical|high|medium|pass", "title": "Short title", "detail": "Specific finding", "action": "Concrete fix" }
    ],
    "aiCrawlerAccess": [
      { "crawler": "GPTBot", "owner": "OpenAI", "purpose": "ChatGPT", "status": "${crawl.aiCrawlerAccess.find(c => c.crawler === "GPTBot")?.status ?? "Unknown"}" },
      { "crawler": "Google-Extended", "owner": "Google", "purpose": "Gemini", "status": "${crawl.aiCrawlerAccess.find(c => c.crawler === "Google-Extended")?.status ?? "Unknown"}" },
      { "crawler": "PerplexityBot", "owner": "Perplexity", "purpose": "Perplexity", "status": "${crawl.aiCrawlerAccess.find(c => c.crawler === "PerplexityBot")?.status ?? "Unknown"}" },
      { "crawler": "ClaudeBot", "owner": "Anthropic", "purpose": "Claude", "status": "${crawl.aiCrawlerAccess.find(c => c.crawler === "ClaudeBot")?.status ?? "Unknown"}" },
      { "crawler": "Amazonbot", "owner": "Amazon", "purpose": "Alexa/Rufus", "status": "${crawl.aiCrawlerAccess.find(c => c.crawler === "Amazonbot")?.status ?? "Unknown"}" }
    ]
  },
  "schemaStructuredData": {
    "score": 0-100,
    "findings": [
      { "severity": "critical|high|medium|pass", "title": "Short title", "detail": "Specific finding based on schema data found: ${schemaFound}. Analyze what's present vs missing.", "action": "Concrete fix" }
    ],
    "recommendedSchemas": [
      { "type": "Organization", "page": "Homepage", "priority": "high|medium|low", "impact": "What it enables" },
      { "type": "Service", "page": "Service pages", "priority": "...", "impact": "..." },
      { "type": "FAQPage", "page": "FAQ section", "priority": "...", "impact": "..." },
      { "type": "BreadcrumbList", "page": "All pages", "priority": "...", "impact": "..." }
    ]
  },
  "scoreBreakdown": [
    { "category": "Technical SEO", "weight": "35%", "score": ${analysis.scores.technicalScore}, "status": "Good|Needs Work|Critical Issues" },
    { "category": "Content & E-E-A-T", "weight": "25%", "score": ${analysis.scores.contentScore}, "status": "..." },
    { "category": "On-Page & Keywords", "weight": "20%", "score": ${analysis.scores.contentScore}, "status": "..." },
    { "category": "Backlink Authority", "weight": "10%", "score": ${analysis.scores.authorityScore}, "status": "..." },
    { "category": "UX & Engagement", "weight": "10%", "score": ${analysis.scores.uxScore}, "status": "..." }
  ],
  "actionPlan": {
    "phase1": {
      "title": "Critical Fixes (Week 1)",
      "items": [ { "action": "...", "impact": "..." } ]
    },
    "phase2": {
      "title": "High-Impact Improvements (Weeks 2-3)",
      "items": [ { "action": "...", "impact": "..." } ]
    },
    "phase3": {
      "title": "Content & Authority Building (Month 2)",
      "items": [ { "action": "...", "impact": "..." } ]
    },
    "phase4": {
      "title": "Monitoring & Long-Term Growth (Ongoing)",
      "items": [ { "action": "...", "impact": "..." } ]
    }
  },
  "quickWins": [
    { "action": "...", "timeEstimate": "under 1 hour|under 2 hours", "impact": "..." }
  ],
  "projectedOutcomes": "What results to expect if recommendations are followed"
}

IMPORTANT RULES:
- Generate at least 3-5 findings per section with specific, data-driven details
- Use realistic estimates based on the crawl data and scores provided
- Every finding must have a concrete, actionable fix
- All scores should be 0-100 integers
- Respond with valid JSON only, no markdown fences, no extra text.`;
}

function scoreColor(score: number): string {
  if (score >= 80) return "#22c55e";
  if (score >= 60) return "#eab308";
  if (score >= 40) return "#f97316";
  return "#ef4444";
}

function drawScoreBar(doc: PDFKit.PDFDocument, label: string, score: number, y: number): void {
  doc.fontSize(11).fillColor("#333333").text(label, 50, y);
  doc.fillColor(scoreColor(score)).text(`${score}/100`, 200, y);
  const barX = 280;
  const barWidth = 200;
  doc.fillColor("#e5e7eb").rect(barX, y - 2, barWidth, 14).fill();
  doc.fillColor(scoreColor(score)).rect(barX, y - 2, (barWidth * score) / 100, 14).fill();
}

function generatePDF(
  filePath: string,
  auditJobId: string,
  targetUrl: string,
  market: string,
  niche: string | undefined,
  data: ReportData,
): void {
  const doc = new PDFDocument({ size: "A4", margin: 50 });
  const stream = createWriteStream(filePath);
  doc.pipe(stream);

  const pageWidth = doc.page.width;
  const contentWidth = pageWidth - 100;
  const r = data.reportJson;

  // === Cover page ===
  doc.fillColor("#1e3a5f").rect(0, 0, pageWidth, 120).fill();
  doc.fillColor("#ffffff").fontSize(26).font("Helvetica-Bold").text("SEO Audit Report", 50, 40);
  doc.fontSize(14).font("Helvetica").text(targetUrl, 50, 75);
  doc.text(`Market: ${market}${niche ? `  |  Niche: ${niche}` : ""}`, 50, 95);

  doc.fillColor("#666666").fontSize(10).text(`Generated: ${new Date().toLocaleString()}`, 50, 140);
  doc.text(`Audit ID: ${auditJobId}`, 50, 155);

  // === Score dashboard ===
  doc.fillColor("#1e3a5f").fontSize(18).font("Helvetica-Bold").text("Score Dashboard", 50, 190);
  doc.moveDown(0.5);

  const s = data.scores;
  drawScoreBar(doc, "Overall Score", s.overallScore, 230);
  drawScoreBar(doc, "Technical", s.technicalScore, 255);
  drawScoreBar(doc, "Content", s.contentScore, 280);
  drawScoreBar(doc, "Authority", s.authorityScore, 305);
  drawScoreBar(doc, "UX", s.uxScore, 330);

  // === Executive Summary ===
  doc.fillColor("#1e3a5f").fontSize(16).font("Helvetica-Bold").text("Executive Summary", 50, 380);
  doc.moveDown(0.5);
  doc.fillColor("#333333").fontSize(11).font("Helvetica").text(data.summary, 50, 410, { width: contentWidth, align: "justify" });

  // Helper to render a section with findings + recommendations
  function renderSection(title: string, sectionData: unknown, startY: number): number {
    let y = startY;
    doc.addPage();
    y = 50;
    doc.fillColor("#1e3a5f").fontSize(16).font("Helvetica-Bold").text(title, 50, y);
    y += 30;

    if (sectionData && typeof sectionData === "object") {
      const sd = sectionData as Record<string, unknown>;
      const findings = Array.isArray(sd.findings) ? sd.findings : [];
      const recs = Array.isArray(sd.recommendations) ? sd.recommendations : [];

      if (findings.length > 0) {
        doc.fillColor("#444444").fontSize(13).font("Helvetica-Bold").text("Findings", 50, y);
        y += 22;
        doc.font("Helvetica").fontSize(10).fillColor("#555555");
        for (const f of findings) {
          if (typeof f === "string") {
            doc.text(`\u2022 ${f}`, 60, y, { width: contentWidth - 10, align: "justify" });
            y += doc.heightOfString(f, { width: contentWidth - 10 }) + 10;
          }
        }
        y += 10;
      }

      if (recs.length > 0) {
        doc.fillColor("#444444").fontSize(13).font("Helvetica-Bold").text("Recommendations", 50, y);
        y += 22;
        doc.font("Helvetica").fontSize(10).fillColor("#555555");
        for (const rec of recs) {
          if (typeof rec === "string") {
            doc.text(`\u2022 ${rec}`, 60, y, { width: contentWidth - 10, align: "justify" });
            y += doc.heightOfString(rec, { width: contentWidth - 10 }) + 10;
          }
        }
      }
    }
    return y;
  }

  // === Technical Analysis ===
  renderSection("Technical Analysis", r.technicalAnalysis, 0);

  // === Content Analysis ===
  renderSection("Content Analysis", r.contentAnalysis, 0);

  // === Keyword Opportunities ===
  doc.addPage();
  doc.fillColor("#1e3a5f").fontSize(16).font("Helvetica-Bold").text("Keyword Opportunities", 50, 50);
  let ky = 80;
  const kw = r.keywordOpportunities as Record<string, unknown> | undefined;
  if (kw) {
    for (const [label, items] of Object.entries(kw)) {
      if (Array.isArray(items) && items.length > 0) {
        doc.fillColor("#444444").fontSize(13).font("Helvetica-Bold").text(label.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()), 50, ky);
        ky += 22;
        doc.font("Helvetica").fontSize(10).fillColor("#555555");
        for (const item of items) {
          if (typeof item === "string") {
            doc.text(`\u2022 ${item}`, 60, ky, { width: contentWidth - 10 });
            ky += 18;
          }
        }
        ky += 10;
      }
    }
  }

  // === Competitive Landscape ===
  doc.addPage();
  doc.fillColor("#1e3a5f").fontSize(16).font("Helvetica-Bold").text("Competitive Landscape", 50, 50);
  let cy = 80;
  const comp = r.competitiveLandscape as Record<string, unknown> | undefined;
  if (comp) {
    if (typeof comp.overview === "string") {
      doc.fillColor("#444444").fontSize(13).font("Helvetica-Bold").text("Overview", 50, cy);
      cy += 22;
      doc.font("Helvetica").fontSize(10).fillColor("#555555").text(comp.overview, 60, cy, { width: contentWidth - 10, align: "justify" });
      cy += doc.heightOfString(comp.overview, { width: contentWidth - 10 }) + 15;
    }
    if (Array.isArray(comp.topCompetitors) && comp.topCompetitors.length > 0) {
      doc.fillColor("#444444").fontSize(13).font("Helvetica-Bold").text("Top Competitors", 50, cy);
      cy += 22;
      doc.font("Helvetica").fontSize(10).fillColor("#555555");
      for (const c of comp.topCompetitors) {
        if (typeof c === "string") {
          doc.text(`\u2022 ${c}`, 60, cy, { width: contentWidth - 10 });
          cy += 18;
        }
      }
      cy += 10;
    }
    if (Array.isArray(comp.opportunities) && comp.opportunities.length > 0) {
      doc.fillColor("#444444").fontSize(13).font("Helvetica-Bold").text("Opportunities", 50, cy);
      cy += 22;
      doc.font("Helvetica").fontSize(10).fillColor("#555555");
      for (const o of comp.opportunities) {
        if (typeof o === "string") {
          doc.text(`\u2022 ${o}`, 60, cy, { width: contentWidth - 10 });
          cy += 18;
        }
      }
    }
  }

  // === Action Plan ===
  doc.addPage();
  doc.fillColor("#1e3a5f").fontSize(16).font("Helvetica-Bold").text("Action Plan", 50, 50);
  let ay = 80;
  const actionPlan = Array.isArray(r.actionPlan) ? (r.actionPlan as Array<Record<string, unknown>>) : [];
  doc.font("Helvetica").fontSize(10);
  for (const item of actionPlan) {
    const priority = typeof item.priority === "number" ? item.priority : "?";
    const action = typeof item.action === "string" ? item.action : "";
    const timeline = typeof item.timeline === "string" ? item.timeline : "";
    const impact = typeof item.impact === "string" ? item.impact : "";

    doc.fillColor("#1e3a5f").font("Helvetica-Bold").fontSize(12).text(`#${priority}`, 50, ay);
    doc.fillColor("#333333").font("Helvetica").fontSize(10).text(action, 80, ay, { width: contentWidth - 30, align: "justify" });
    const actionHeight = doc.heightOfString(action, { width: contentWidth - 30 });
    ay += actionHeight + 5;
    doc.fillColor("#888888").fontSize(9).text(`Timeline: ${timeline}  |  Impact: ${impact}`, 80, ay, { width: contentWidth - 30 });
    ay += 20;

    if (ay > doc.page.height - 80) {
      doc.addPage();
      ay = 50;
    }
  }

  // === Projected Outcomes ===
  if (typeof r.projectedOutcomes === "string" && r.projectedOutcomes.length > 0) {
    doc.addPage();
    doc.fillColor("#1e3a5f").fontSize(16).font("Helvetica-Bold").text("Projected Outcomes", 50, 50);
    doc.moveDown(1);
    doc.fillColor("#333333").fontSize(11).font("Helvetica").text(r.projectedOutcomes, 50, 90, { width: contentWidth, align: "justify" });
  }

  // === Footer on all pages ===
  const pages = doc.bufferedPageRange();
  for (let i = pages.start; i < pages.start + pages.count; i++) {
    doc.switchToPage(i);
    doc.fillColor("#999999").fontSize(8).font("Helvetica").text(
      `Quasar AI SEO  |  ${targetUrl}  |  Page ${i + 1} of ${pages.count}`,
      50,
      doc.page.height - 30,
      { width: contentWidth, align: "center" },
    );
  }

  doc.end();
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

    const ap = reportJson.actionPlan;
    let recommendations = "See full report for recommendations.";

    if (Array.isArray(ap)) {
      recommendations = (ap as Array<{ action: string; priority: number; impact: string }>)
        .map((a) => `${a.priority}. ${a.action} (Impact: ${a.impact})`)
        .join("\n") || recommendations;
    } else if (ap && typeof ap === "object") {
      const phases = ["phase1", "phase2", "phase3", "phase4"] as const;
      const lines: string[] = [];
      for (const phase of phases) {
        const pd = (ap as Record<string, unknown>)[phase] as Record<string, unknown> | undefined;
        if (pd && typeof pd.title === "string") {
          lines.push(`\n${pd.title}:`);
          const items = Array.isArray(pd.items) ? (pd.items as Array<{ action: string; impact: string }>) : [];
          items.forEach((item, idx) => {
            lines.push(`  ${idx + 1}. ${item.action} (Impact: ${item.impact})`);
          });
        }
      }
      if (lines.length > 0) recommendations = lines.join("\n");
    }

    const reportData: ReportData = {
      summary,
      recommendations,
      reportJson,
      scores: analysis.scores,
    };

    const jsonFilePath = this.saveToJsonFile(auditJobId, targetUrl, reportData);
    const pdfFilePath = this.saveToPdfFile(auditJobId, targetUrl, market, niche, reportData);

    logger.info({ auditJobId, jsonFilePath, pdfFilePath }, "Report generated and saved (JSON + PDF)");

    return { ...reportData, filePath: pdfFilePath } as ReportData & { filePath: string };
  },

  saveToJsonFile(auditJobId: string, targetUrl: string, data: ReportData): string {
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

  saveToPdfFile(
    auditJobId: string,
    targetUrl: string,
    market: string,
    niche: string | undefined,
    data: ReportData,
  ): string {
    const outputDir = resolve(process.cwd(), "output");
    mkdirSync(outputDir, { recursive: true });

    const host = targetUrl.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = `${host}_${auditJobId.slice(0, 8)}_${timestamp}.pdf`;
    const filePath = join(outputDir, filename);

    generatePDF(filePath, auditJobId, targetUrl, market, niche, data);

    return filePath;
  },
};
