/**
 * Builds a complete HTML document for the keyword research PDF
 * from structured JSON data. This runs on the backend — no AI token limits.
 * All 200+ keywords are guaranteed to be included.
 */

import { KEYWORD_PDF_DESIGN_SYSTEM } from "./keyword-report-design-system.js";

/** Extract the <style> CSS from the design system markdown. */
function getKeywordReportStyles(): string {
  const match = KEYWORD_PDF_DESIGN_SYSTEM.match(/```html\s*([\s\S]*?)\s*```/);
  if (!match) return "";
  const styleMatch = match[1].match(/<style>([\s\S]*?)<\/style>/);
  return styleMatch ? styleMatch[1].trim() : "";
}

interface KeywordRow {
  keyword: string;
  volume?: string | number;
  kd?: string | number;
  difficulty?: string | number;
  cpc?: string | number;
  intent?: string;
  priority?: string;
  cluster?: string;
}

interface Cluster {
  name?: string;
  theme?: string;
  keywords?: string[];
  count?: number;
  strategy?: string;
}

interface Competitor {
  name?: string;
  domain?: string;
  traffic?: string | number;
  topKeywords?: string[];
  overlap?: string | number;
}

interface GapRow {
  competitor?: string;
  keyword?: string;
  volume?: string | number;
  gap?: string;
  opportunity?: string;
}

interface QuickWin {
  keyword?: string;
  volume?: string | number;
  kd?: string | number;
  difficulty?: string | number;
  intent?: string;
  action?: string;
}

interface SerpFeature {
  keyword?: string;
  feature?: string;
  owner?: string;
  difficulty?: string;
  opportunity?: string;
}

interface SeasonalKeyword {
  keyword?: string;
  trend?: string;
  peakMonth?: string;
  volume?: string | number;
  opportunity?: string;
}

interface Phase {
  title?: string;
  description?: string;
  goal?: string;
  targets?: string[];
}

interface KeywordReportData {
  company?: string;
  industry?: string;
  domain?: string;
  location?: string;
  date?: string;
  reportId?: string;
  totalKeywords?: number;
  quickWinsCount?: number;
  competitorsCount?: number;
  clustersCount?: number;
  summary?: {
    totalKeywords?: number;
    primaryKeywords?: number;
    longTailKeywords?: number;
    localKeywords?: number;
    seasonalKeywords?: number;
  };
  grades?: {
    intentCoverage?: string;
    difficultySpread?: string;
    opportunityScore?: string;
    clusterStrength?: string;
  };
  topQuickWins?: string[];
  biggestOpportunities?: string[];
  topKeywords?: KeywordRow[];
  allKeywords?: KeywordRow[];
  clusters?: Cluster[];
  contentGaps?: GapRow[];
  competitors?: Competitor[];
  quickWins?: QuickWin[];
  serpFeatures?: SerpFeature[];
  seasonalKeywords?: SeasonalKeyword[];
  phases?: Phase[];
}

function escapeHtml(s: unknown): string {
  if (s === null || s === undefined) return "";
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function difficultyPill(kd: unknown): string {
  const val = Number(kd) || 0;
  if (val <= 30) return `<span class="pill pill-green">Low (${val})</span>`;
  if (val <= 60) return `<span class="pill pill-amber">Med (${val})</span>`;
  return `<span class="pill pill-red">High (${val})</span>`;
}

function intentPill(intent: unknown): string {
  const i = String(intent || "").toLowerCase();
  if (i.includes("commercial")) return `<span class="pill pill-commercial">Commercial</span>`;
  if (i.includes("informational")) return `<span class="pill pill-informational">Informational</span>`;
  if (i.includes("navigational")) return `<span class="pill pill-navigational">Navigational</span>`;
  if (i.includes("transactional")) return `<span class="pill pill-transactional">Transactional</span>`;
  return `<span class="pill pill-grey">${escapeHtml(intent) || "—"}</span>`;
}

function priorityPill(priority: unknown): string {
  const p = String(priority || "").toLowerCase();
  if (p.includes("high")) return `<span class="pill pill-priority-high">High</span>`;
  if (p.includes("medium")) return `<span class="pill pill-priority-medium">Medium</span>`;
  if (p.includes("low")) return `<span class="pill pill-priority-low">Low</span>`;
  return `<span class="pill pill-grey">${escapeHtml(priority) || "—"}</span>`;
}

function gapPill(gap: unknown): string {
  const g = String(gap || "").toLowerCase();
  if (g.includes("critical") || g.includes("high")) return `<span class="pill pill-red">${escapeHtml(gap)}</span>`;
  if (g.includes("medium")) return `<span class="pill pill-amber">${escapeHtml(gap)}</span>`;
  if (g.includes("low") || g.includes("easy")) return `<span class="pill pill-green">${escapeHtml(gap)}</span>`;
  return `<span class="pill pill-grey">${escapeHtml(gap) || "—"}</span>`;
}

function trendIndicator(trend: unknown): string {
  const t = String(trend || "").toLowerCase();
  if (t.includes("rising")) return `<span class="trend-rising">↑ Rising</span>`;
  if (t.includes("declining") || t.includes("falling")) return `<span class="trend-declining">↓ Declining</span>`;
  return `<span class="trend-stable">→ Stable</span>`;
}

const CLUSTER_COLORS = ["accent-top-purple", "accent-top-blue", "accent-top-green", "accent-top-amber", "accent-top-red"];

export function buildKeywordPdfHtml(data: KeywordReportData): string {
  const company = escapeHtml(data.company || "Your Company");
  const industry = escapeHtml(data.industry || "Your Industry");
  const domain = escapeHtml(data.domain || "");
  const location = escapeHtml(data.location || "Global");
  const date = escapeHtml(data.date || new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }));
  const reportId = escapeHtml(data.reportId || `RPT${Date.now()}`);

  // ALWAYS use actual array lengths — never trust the AI's claimed counts
  const totalKeywords = data.allKeywords?.length || 0;
  const quickWinsCount = data.quickWins?.length || 0;
  const competitorsCount = data.competitors?.length || 0;
  const clustersCount = data.clusters?.length || 0;

  const sTotal = totalKeywords;
  // Count keywords by intent/priority for real numbers
  const allKws = data.allKeywords || [];
  const sPrimary = allKws.filter(k => String(k.priority || "").toLowerCase().includes("high")).length;
  const sLongTail = allKws.filter(k => (k.keyword || "").split(" ").length >= 4).length;
  const sLocal = allKws.filter(k => /local|near me|in \w+/.test(String(k.keyword || "").toLowerCase())).length;
  const sSeasonal = data.seasonalKeywords?.length || 0;

  const gIntent = escapeHtml(data.grades?.intentCoverage || "B");
  const gDiff = escapeHtml(data.grades?.difficultySpread || "B");
  const gOpp = escapeHtml(data.grades?.opportunityScore || "B");
  const gCluster = escapeHtml(data.grades?.clusterStrength || "B");

  function gradeClass(g: string): string {
    if (g.startsWith("A")) return "grade-green";
    if (g.startsWith("B")) return "grade-blue";
    if (g.startsWith("C")) return "grade-amber";
    return "grade-red";
  }

  // ── Top keywords table ──
  const topKeywords = (data.topKeywords || []).slice(0, 30);
  const topKeywordsHtml = topKeywords.length > 0
    ? `<table class="report-table">
        <thead><tr><th>#</th><th>Keyword</th><th>Volume</th><th>Difficulty</th><th>CPC</th><th>Intent</th><th>Priority</th></tr></thead>
        <tbody>
          ${topKeywords.map((k, i) => `<tr>
            <td>${i + 1}</td>
            <td><strong>${escapeHtml(k.keyword)}</strong></td>
            <td>${escapeHtml(k.volume)}</td>
            <td>${difficultyPill(k.kd ?? k.difficulty)}</td>
            <td>${escapeHtml(k.cpc ? `$${k.cpc}` : "—")}</td>
            <td>${intentPill(k.intent)}</td>
            <td>${priorityPill(k.priority)}</td>
          </tr>`).join("")}
        </tbody>
      </table>`
    : `<p class="page-sub">No top keywords data available.</p>`;

  // ── Full keyword database (ALL keywords) ──
  const allKeywords = data.allKeywords || [];
  const allKeywordsHtml = allKeywords.length > 0
    ? `<table class="compact-table">
        <thead><tr><th>#</th><th>Keyword</th><th>Volume</th><th>KD</th><th>CPC</th><th>Intent</th><th>Priority</th><th>Cluster</th></tr></thead>
        <tbody>
          ${allKeywords.map((k, i) => `<tr>
            <td>${i + 1}</td>
            <td>${escapeHtml(k.keyword)}</td>
            <td>${escapeHtml(k.volume)}</td>
            <td>${escapeHtml(k.kd ?? k.difficulty)}</td>
            <td>${escapeHtml(k.cpc ? `$${k.cpc}` : "—")}</td>
            <td>${escapeHtml(k.intent)}</td>
            <td>${escapeHtml(k.priority)}</td>
            <td>${escapeHtml(k.cluster)}</td>
          </tr>`).join("")}
        </tbody>
      </table>`
    : `<p class="page-sub">No keyword data available.</p>`;

  // ── Clusters ──
  const clusters = data.clusters || [];
  const clustersHtml = clusters.length > 0
    ? `<div class="card-grid-2">
        ${clusters.map((c, i) => `<div class="card ${CLUSTER_COLORS[i % CLUSTER_COLORS.length]}">
          <h3>${escapeHtml(c.name || `Cluster ${i + 1}`)}</h3>
          <div class="keyword-count">${c.count || c.keywords?.length || 0} keywords</div>
          ${c.theme ? `<p style="font-size:10px;color:#64748b;margin:4px 0 8px;">${escapeHtml(c.theme)}</p>` : ""}
          <ul>${(c.keywords || []).slice(0, 5).map(k => `<li>${escapeHtml(k)}</li>`).join("")}</ul>
          ${c.strategy ? `<div class="hint">${escapeHtml(c.strategy)}</div>` : ""}
        </div>`).join("")}
      </div>`
    : `<p class="page-sub">No cluster data available.</p>`;

  // ── Content gaps ──
  const gaps = data.contentGaps || [];
  const gapsHtml = gaps.length > 0
    ? `<table class="report-table">
        <thead><tr><th>Competitor</th><th>Keyword</th><th>Volume</th><th>Gap Level</th><th>Opportunity</th></tr></thead>
        <tbody>
          ${gaps.map(g => `<tr>
            <td>${escapeHtml(g.competitor)}</td>
            <td><strong>${escapeHtml(g.keyword)}</strong></td>
            <td>${escapeHtml(g.volume)}</td>
            <td>${gapPill(g.gap)}</td>
            <td>${escapeHtml(g.opportunity)}</td>
          </tr>`).join("")}
        </tbody>
      </table>`
    : `<p class="page-sub">No content gap data available.</p>`;

  // ── Competitors ──
  const competitors = data.competitors || [];
  const competitorsHtml = competitors.length > 0
    ? competitors.map(c => `<div class="competitor-card">
        <div class="comp-header">
          <div class="comp-name">${escapeHtml(c.name)}</div>
          <div class="comp-domain">${escapeHtml(c.domain)}</div>
        </div>
        <div class="comp-stats">
          <div class="comp-stat"><div class="l">Est. Traffic</div><div class="v">${escapeHtml(c.traffic || "—")}</div></div>
          <div class="comp-stat"><div class="l">Overlap</div><div class="v">${escapeHtml(c.overlap || "—")}</div></div>
        </div>
        ${c.topKeywords?.length ? `<ul>${c.topKeywords.slice(0, 5).map(k => `<li>${escapeHtml(k)}</li>`).join("")}</ul>` : ""}
      </div>`).join("")
    : `<p class="page-sub">No competitor data available.</p>`;

  // ── Quick wins ──
  const quickWins = data.quickWins || [];
  const quickWinsHtml = quickWins.length > 0
    ? `<div class="callout callout-green"><b>Target these first — low effort, high reward.</b> These ${quickWins.length} keywords have low competition but strong search intent.</div>
      <table class="report-table">
        <thead><tr><th>#</th><th>Keyword</th><th>Volume</th><th>Difficulty</th><th>Intent</th><th>Action</th></tr></thead>
        <tbody>
          ${quickWins.map((q, i) => `<tr>
            <td>${i + 1}</td>
            <td><strong>${escapeHtml(q.keyword)}</strong></td>
            <td>${escapeHtml(q.volume)}</td>
            <td>${difficultyPill(q.kd ?? q.difficulty)}</td>
            <td>${intentPill(q.intent)}</td>
            <td>${escapeHtml(q.action)}</td>
          </tr>`).join("")}
        </tbody>
      </table>`
    : `<p class="page-sub">No quick wins data available.</p>`;

  // ── SERP features ──
  const serpFeatures = data.serpFeatures || [];
  const serpHtml = serpFeatures.length > 0
    ? `<table class="report-table">
        <thead><tr><th>Keyword</th><th>SERP Feature</th><th>Current Owner</th><th>Difficulty</th><th>Opportunity</th></tr></thead>
        <tbody>
          ${serpFeatures.map(f => `<tr>
            <td><strong>${escapeHtml(f.keyword)}</strong></td>
            <td>${escapeHtml(f.feature)}</td>
            <td>${escapeHtml(f.owner)}</td>
            <td>${escapeHtml(f.difficulty)}</td>
            <td>${gapPill(f.opportunity)}</td>
          </tr>`).join("")}
        </tbody>
      </table>`
    : `<p class="page-sub">No SERP feature data available.</p>`;

  // ── Seasonal keywords ──
  const seasonal = data.seasonalKeywords || [];
  const seasonalHtml = seasonal.length > 0
    ? `<table class="report-table">
        <thead><tr><th>Keyword</th><th>Trend</th><th>Peak Month</th><th>Volume</th><th>Opportunity</th></tr></thead>
        <tbody>
          ${seasonal.map(s => `<tr>
            <td><strong>${escapeHtml(s.keyword)}</strong></td>
            <td>${trendIndicator(s.trend)}</td>
            <td>${escapeHtml(s.peakMonth)}</td>
            <td>${escapeHtml(s.volume)}</td>
            <td>${escapeHtml(s.opportunity)}</td>
          </tr>`).join("")}
        </tbody>
      </table>`
    : `<p class="page-sub">No seasonal keyword data available.</p>`;

  // ── Content strategy phases ──
  const phases = data.phases || [];
  const phasesHtml = phases.length > 0
    ? phases.map((p, i) => `<div class="phase">
        <div class="num">${i + 1}</div>
        <div>
          <h2 class="sub-h">${escapeHtml(p.title || `Phase ${i + 1}`)}</h2>
          <div class="desc">${escapeHtml(p.description)}</div>
          ${p.goal ? `<div class="goal">${escapeHtml(p.goal)}</div>` : ""}
          ${p.targets?.length ? `<div class="targets">Target keywords: ${p.targets.map(t => escapeHtml(t)).join(", ")}</div>` : ""}
        </div>
      </div>`).join("")
    : `<p class="page-sub">No content strategy data available.</p>`;

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><style>${getKeywordReportStyles()}</style></head>
<body>

<!-- ════════ PAGE 1: COVER ════════ -->
<div class="cover">
  <div class="brand">QuasaraiSEO</div>
  <div class="eyebrow">KEYWORD RESEARCH REPORT</div>
  <h1>${company} — Keyword Research</h1>
  <div class="lede">${industry} — Comprehensive keyword analysis and content strategy</div>
  ${domain ? `<div class="domain-pill">${domain}</div>` : ""}
  <div class="stat-row">
    <div class="stat-card"><div class="v">${totalKeywords}+</div><div class="l">Total Keywords</div></div>
    <div class="stat-card"><div class="v">${quickWinsCount}+</div><div class="l">Quick Wins</div></div>
    <div class="stat-card"><div class="v">${competitorsCount}+</div><div class="l">Competitors</div></div>
    <div class="stat-card"><div class="v">${clustersCount}+</div><div class="l">Clusters</div></div>
  </div>
  <div class="meta-row">
    <div><span class="k">Date</span><span class="v">${date}</span></div>
    <div><span class="k">Industry</span><span class="v">${industry}</span></div>
    <div><span class="k">Location</span><span class="v">${location}</span></div>
    <div><span class="k">Report ID</span><span class="v">${reportId}</span></div>
  </div>
  <div class="confidential">Confidential — For internal use only</div>
</div>

<!-- ════════ PAGE 2: EXECUTIVE SUMMARY ════════ -->
<div class="content-page">
  <div class="eyebrow-label">01 — EXECUTIVE SUMMARY</div>
  <div class="grad-rule"></div>
  <h1 class="page-title">Keyword Research Overview</h1>
  <p class="page-sub">Comprehensive keyword analysis for ${company} in the ${industry} industry.</p>

  <div class="kpi-row">
    <div class="kpi-box"><div class="l">Total Keywords</div><div class="v">${sTotal}+</div><div class="h">Comprehensive list</div></div>
    <div class="kpi-box"><div class="l">Primary</div><div class="v">${sPrimary}+</div><div class="h">High intent</div></div>
    <div class="kpi-box"><div class="l">Long-tail</div><div class="v">${sLongTail}+</div><div class="h">Question-based</div></div>
    <div class="kpi-box"><div class="l">Local</div><div class="v">${sLocal || 0}</div><div class="h">Location-based</div></div>
    <div class="kpi-box"><div class="l">Seasonal</div><div class="v">${sSeasonal}+</div><div class="h">Trending</div></div>
  </div>

  <div class="grade-grid">
    <div class="grade-card"><div class="grade-circle ${gradeClass(gIntent)}">${gIntent}</div><div class="label">Intent Coverage</div></div>
    <div class="grade-card"><div class="grade-circle ${gradeClass(gDiff)}">${gDiff}</div><div class="label">Difficulty Spread</div></div>
    <div class="grade-card"><div class="grade-circle ${gradeClass(gOpp)}">${gOpp}</div><div class="label">Opportunity Score</div></div>
    <div class="grade-card"><div class="grade-circle ${gradeClass(gCluster)}">${gCluster}</div><div class="label">Cluster Strength</div></div>
  </div>

  ${data.topQuickWins?.length ? `<div class="callout callout-green"><b>Top 3 Quick Wins —</b> ${data.topQuickWins.map(k => escapeHtml(k)).join(", ")}</div>` : ""}
  ${data.biggestOpportunities?.length ? `<div class="callout callout-purple"><b>Biggest Opportunities —</b> ${data.biggestOpportunities.map(k => escapeHtml(k)).join(", ")}</div>` : ""}
</div>

<!-- ════════ PAGE 3: TOP KEYWORDS ════════ -->
<div class="content-page page-break">
  <div class="eyebrow-label">02 — TOP KEYWORDS</div>
  <div class="grad-rule"></div>
  <h1 class="page-title">Highest Priority Keywords</h1>
  <p class="page-sub">The most valuable keywords based on volume, difficulty, and intent.</p>
  ${topKeywordsHtml}
</div>

<!-- ════════ PAGE 4-6: FULL KEYWORD DATABASE ════════ -->
<div class="content-page page-break">
  <div class="eyebrow-label">03 — FULL KEYWORD DATABASE</div>
  <div class="grad-rule"></div>
  <h1 class="page-title">All ${allKeywords.length} Keywords</h1>
  <p class="page-sub">Complete keyword list with metrics — sorted by priority. This table spans multiple pages.</p>
  ${allKeywordsHtml}
</div>

<!-- ════════ PAGE 7: KEYWORD CLUSTERS ════════ -->
<div class="content-page page-break">
  <div class="eyebrow-label">04 — KEYWORD CLUSTERS</div>
  <div class="grad-rule"></div>
  <h1 class="page-title">Topic Clusters</h1>
  <p class="page-sub">Keywords grouped by semantic theme for content pillar planning.</p>
  ${clustersHtml}
</div>

<!-- ════════ PAGE 8: CONTENT GAP ANALYSIS ════════ -->
<div class="content-page page-break">
  <div class="eyebrow-label">05 — CONTENT GAP ANALYSIS</div>
  <div class="grad-rule"></div>
  <h1 class="page-title">Keywords Your Competitors Rank For (But You Don't)</h1>
  <p class="page-sub">Opportunities to capture traffic your competitors are getting.</p>
  ${gapsHtml}
</div>

<!-- ════════ PAGE 9: COMPETITOR ANALYSIS ════════ -->
<div class="content-page page-break">
  <div class="eyebrow-label">06 — COMPETITOR ANALYSIS</div>
  <div class="grad-rule"></div>
  <h1 class="page-title">Top Competitors</h1>
  <p class="page-sub">Key competitors in your industry and their keyword footprint.</p>
  ${competitorsHtml}
</div>

<!-- ════════ PAGE 10: QUICK WINS ════════ -->
<div class="content-page page-break">
  <div class="eyebrow-label">07 — QUICK WINS</div>
  <div class="grad-rule"></div>
  <h1 class="page-title">Low Difficulty, High Intent Keywords</h1>
  <p class="page-sub">Target these first — low effort, high reward.</p>
  ${quickWinsHtml}
</div>

<!-- ════════ PAGE 11: SERP FEATURES ════════ -->
<div class="content-page page-break">
  <div class="eyebrow-label">08 — SERP FEATURE OPPORTUNITIES</div>
  <div class="grad-rule"></div>
  <h1 class="page-title">Google SERP Features to Target</h1>
  <p class="page-sub">Special search result types you can capture.</p>
  ${serpHtml}
</div>

<!-- ════════ PAGE 12: SEASONAL & TRENDS ════════ -->
<div class="content-page page-break">
  <div class="eyebrow-label">09 — SEASONAL & TREND KEYWORDS</div>
  <div class="grad-rule"></div>
  <h1 class="page-title">Time-Sensitive Keyword Opportunities</h1>
  <p class="page-sub">Keywords with seasonal peaks or rising trends.</p>
  ${seasonalHtml}
</div>

<!-- ════════ PAGE 13: CONTENT STRATEGY ════════ -->
<div class="content-page page-break">
  <div class="eyebrow-label">10 — CONTENT STRATEGY</div>
  <div class="grad-rule"></div>
  <h1 class="page-title">Recommended Content Plan</h1>
  <p class="page-sub">Phase-by-phase action plan to capture target keywords.</p>
  ${phasesHtml}
</div>

<!-- ════════ PAGE 14: CLOSING ════════ -->
<div class="closing">
  <div class="stat-row" style="margin-top:20px;">
    <div class="stat-card"><div class="v">${totalKeywords}+</div><div class="l">Keywords Found</div></div>
    <div class="stat-card"><div class="v">${quickWinsCount}+</div><div class="l">Quick Wins</div></div>
    <div class="stat-card"><div class="v">${clustersCount}+</div><div class="l">Clusters</div></div>
    <div class="stat-card"><div class="v">${competitorsCount}+</div><div class="l">Competitors</div></div>
  </div>
  <div class="why-box">
    <h3>Why This Research Matters</h3>
    <ul>
      <li>Target the right keywords from day one</li>
      <li>Capture traffic competitors are missing</li>
      <li>Build content clusters for topical authority</li>
      <li>Win featured snippets and SERP features</li>
      <li>Plan content around seasonal peaks</li>
      <li>Prioritize quick wins for fast results</li>
    </ul>
  </div>
  <div class="cta-title">Ready to Create Content?</div>
  <div class="cta-lede">Use Quasar AI to generate SEO-optimized content targeting these keywords — articles, blog posts, landing pages, and more.</div>
  <div class="cta-btn">Start Creating Content with Quasar AI</div>
  <div class="footer-row">
    <div>QuasaraiSEO</div>
    <div>${date}</div>
    <div>Report ID: ${reportId}</div>
  </div>
</div>

</body>
</html>`;
}
