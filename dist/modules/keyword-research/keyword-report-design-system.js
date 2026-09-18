export const KEYWORD_PDF_DESIGN_SYSTEM = `
## MANDATORY VISUAL STYLING for Keyword Research PDF — THIS CONTROLS APPEARANCE ONLY

This section dictates ONLY how the report LOOKS. It does NOT dictate what the report contains.
The keyword data comes from your research — this styling makes it look professional.

### RULE 1 — ALL KEYWORDS MUST BE IN THE PDF (most important rule)
The PDF MUST contain every single keyword you found — ALL 200+ keywords.
NEVER summarise, NEVER truncate, NEVER show only the top 10.
The full keyword table is the core of this report — it must be complete.

FORBIDDEN:
- Saying "200+ keywords" but only listing 10
- Truncating the keyword table to "save space"
- Replacing real keyword data with generic placeholders
- Skipping sections (clusters, competitors, quick wins, SERP features)

REQUIRED:
- Full keyword table with ALL 200+ keywords (keyword, volume, kd, cpc, intent, priority)
- 8+ keyword clusters with their member keywords
- 5+ competitor analysis entries
- 15+ quick win keywords
- 8+ SERP feature opportunities
- 10+ seasonal/trend keywords
- Content strategy recommendations

### RULE 2 — Use this exact visual language
Same colors, same class names, same fonts as below. Do not invent new colors or layouts.
Copy this <style> block verbatim into the HTML you pass to generate_pdf, then render
your content using its classes.

\`\`\`html
<style>
  @page {
    size: A4;
    margin: 2cm 1.6cm 1.8cm;
    @bottom-left { content: "QuasaraiSEO · Keyword Research Report"; font-size: 8px; color: #94a3b8; }
    @bottom-right { content: "Page " counter(page); font-size: 8px; color: #94a3b8; }
  }
  @page cover { margin: 0; @bottom-left { content: ""; } @bottom-right { content: ""; } }
  @page closing { margin: 0; @bottom-left { content: ""; } @bottom-right { content: ""; } }

  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Arial, sans-serif; color: #1e293b; margin: 0; }

  /* ── Cover page (full bleed, dark indigo→violet gradient) ── */
  .cover {
    page: cover; break-after: page;
    width: 21cm; height: 29.7cm; padding: 2.4cm 2cm;
    background: linear-gradient(150deg, #241d6b 0%, #3d2f9e 45%, #6a5cf5 100%);
    color: #ffffff; position: relative;
  }
  .cover .brand { font-size: 12px; font-weight: 800; letter-spacing: .08em; }
  .cover .brand::before { content: "●"; color: #a78bfa; margin-right: 8px; }
  .cover .eyebrow { margin-top: 4.5cm; font-size: 10px; font-weight: 700; letter-spacing: .14em; color: #c7c3f7; text-transform: uppercase; }
  .cover h1 { font-size: 34px; font-weight: 800; line-height: 1.15; margin: 10px 0 14px; }
  .cover .lede { font-size: 13px; line-height: 1.6; color: #d8d5fb; max-width: 15cm; }
  .cover .domain-pill { display: inline-block; margin-top: 22px; padding: 9px 18px; border-radius: 999px; background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.35); font-weight: 700; font-size: 12px; }
  .cover .domain-pill::before { content: "● "; color: #a78bfa; }
  .cover .stat-row { display: flex; gap: 10px; margin-top: 28px; flex-wrap: wrap; }
  .cover .stat-card { flex: 1; min-width: 100px; background: rgba(255,255,255,.12); border-radius: 10px; padding: 14px; }
  .cover .stat-card .v { font-size: 24px; font-weight: 800; }
  .cover .stat-card .l { font-size: 8px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: #d8d5fb; margin-top: 4px; }
  .cover .meta-row { position: absolute; bottom: 2cm; left: 2cm; right: 2cm; display: flex; gap: 24px; border-top: 1px solid rgba(255,255,255,.2); padding-top: 12px; }
  .cover .meta-row div { font-size: 10px; }
  .cover .meta-row .k { font-weight: 700; color: #ffffff; display: block; }
  .cover .meta-row .v { color: #c7c3f7; margin-top: 2px; }
  .cover .confidential { position: absolute; bottom: .9cm; left: 2cm; right: 2cm; font-size: 8px; color: #a29ce0; border-top: 1px solid rgba(255,255,255,.12); padding-top: 8px; }

  /* ── Section header pattern (every content page) ── */
  .eyebrow-label { font-size: 9px; font-weight: 800; letter-spacing: .12em; color: #5b4fea; text-transform: uppercase; }
  .grad-rule { width: 46px; height: 3px; margin: 6px 0 14px; border-radius: 2px; background: linear-gradient(90deg, #14b8a6, #7c3aed); }
  h1.page-title { font-size: 22px; font-weight: 800; color: #0f172a; margin: 0 0 8px; }
  p.page-sub { font-size: 11px; color: #64748b; line-height: 1.6; max-width: 15.5cm; margin: 0 0 18px; }
  h2.sub-h { font-size: 13px; font-weight: 800; color: #0f172a; margin: 18px 0 8px; }

  /* ── KPI mini stat cards ── */
  .kpi-row { display: flex; gap: 10px; margin: 10px 0; }
  .kpi-box { flex: 1; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; background: #f8fafc; }
  .kpi-box .l { font-size: 8px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; color: #94a3b8; }
  .kpi-box .v { font-size: 20px; font-weight: 800; color: #0f172a; margin-top: 4px; }
  .kpi-box .h { font-size: 8.5px; color: #64748b; margin-top: 2px; }

  /* ── Grade circles (opportunity scores) ── */
  .grade-grid { display: flex; flex-wrap: wrap; gap: 12px; margin: 14px 0; }
  .grade-card { flex: 1; min-width: 140px; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px 14px; text-align: center; }
  .grade-circle { width: 44px; height: 44px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 16px; color: #fff; margin: 0 auto 10px; }
  .grade-green { background: #16a34a; } .grade-amber { background: #d97706; } .grade-red { background: #dc2626; } .grade-blue { background: #2563eb; }
  .grade-card .label { font-size: 8px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: #64748b; }
  .grade-card .num { font-size: 20px; font-weight: 800; margin-top: 4px; }
  .num-green { color: #16a34a; } .num-amber { color: #d97706; } .num-red { color: #dc2626; } .num-blue { color: #2563eb; }

  /* ── Callout boxes ── */
  .callout { border-radius: 10px; padding: 14px 16px; margin: 12px 0; font-size: 10.5px; line-height: 1.6; border-left: 4px solid; }
  .callout b { font-weight: 800; }
  .callout-red    { background: #fef2f2; border-color: #ef4444; color: #7f1d1d; }
  .callout-amber  { background: #fffbeb; border-color: #f59e0b; color: #78350f; }
  .callout-green  { background: #ecfdf5; border-color: #10b981; color: #065f46; }
  .callout-purple { background: #eef2ff; border-color: #6366f1; color: #312e81; }
  .callout-blue   { background: #eff6ff; border-color: #3b82f6; color: #1e3a5f; }

  /* ── Cards ── */
  .card { border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; background: #fff; }
  .card-grid-2 { display: flex; gap: 14px; margin: 10px 0; flex-wrap: wrap; }
  .card-grid-2 > .card { flex: 1; min-width: 250px; }
  .card-grid-3 { display: flex; gap: 12px; margin: 10px 0; flex-wrap: wrap; }
  .card-grid-3 > .card { flex: 1; min-width: 180px; }
  .card.accent-top-green { border-top: 3px solid #10b981; }
  .card.accent-top-red { border-top: 3px solid #ef4444; }
  .card.accent-top-blue { border-top: 3px solid #3b82f6; }
  .card.accent-top-purple { border-top: 3px solid #7c3aed; }
  .card.accent-top-amber { border-top: 3px solid #f59e0b; }
  .card h3 { font-size: 12px; font-weight: 800; margin: 0 0 8px; color: #0f172a; }
  .card .keyword-count { font-size: 9px; font-weight: 700; color: #6366f1; margin-bottom: 6px; }
  .card ul { margin: 0; padding-left: 16px; font-size: 10px; line-height: 1.7; color: #334155; }
  .card .hint { margin-top: 8px; padding-top: 8px; border-top: 1px solid #f1f5f9; font-size: 9px; color: #94a3b8; }

  /* ── Tables ── */
  table.report-table { width: 100%; border-collapse: collapse; font-size: 9.5px; margin: 10px 0; }
  table.report-table thead th { text-align: left; font-size: 8px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; color: #94a3b8; padding: 7px 8px; border-bottom: 2px solid #e2e8f0; }
  table.report-table tbody td { padding: 7px 8px; border-bottom: 1px solid #f1f5f9; color: #334155; }
  table.report-table tbody tr:nth-child(even) { background: #f8fafc; }
  table.report-table tbody tr:hover { background: #eef2ff; }

  /* Compact table for 200+ keywords */
  table.compact-table { width: 100%; border-collapse: collapse; font-size: 8px; margin: 8px 0; }
  table.compact-table thead th { text-align: left; font-size: 7px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: #94a3b8; padding: 5px 6px; border-bottom: 2px solid #e2e8f0; }
  table.compact-table tbody td { padding: 4px 6px; border-bottom: 1px solid #f1f5f9; color: #334155; }
  table.compact-table tbody tr:nth-child(even) { background: #f8fafc; }

  /* ── Pills (status badges) ── */
  .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 8.5px; font-weight: 700; white-space: nowrap; }
  .pill-green { background: #dcfce7; color: #166534; }
  .pill-red { background: #fee2e2; color: #991b1b; }
  .pill-amber { background: #fef3c7; color: #92400e; }
  .pill-grey { background: #f1f5f9; color: #64748b; }
  .pill-blue { background: #dbeafe; color: #1e40af; }
  .pill-purple { background: #ede9fe; color: #5b21b6; }
  .pill-teal { background: #ccfbf1; color: #115e59; }

  /* Intent pills */
  .pill-commercial { background: #dbeafe; color: #1e40af; }
  .pill-informational { background: #f0fdf4; color: #166534; }
  .pill-navigational { background: #fef3c7; color: #92400e; }
  .pill-transactional { background: #fce7f3; color: #9f1239; }

  /* Priority pills */
  .pill-priority-high { background: #fee2e2; color: #991b1b; }
  .pill-priority-medium { background: #fef3c7; color: #92400e; }
  .pill-priority-low { background: #f1f5f9; color: #64748b; }

  /* ── Phase steps (content strategy) ── */
  .phase { display: flex; gap: 12px; padding: 14px 0; border-bottom: 1px solid #f1f5f9; }
  .phase .num { width: 28px; height: 24px; border-radius: 6px; background: #5b4fea; color: #fff; font-weight: 800; font-size: 10px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .phase .goal { display: inline-block; margin-top: 6px; padding: 3px 8px; border-radius: 6px; background: #eef2ff; color: #4338ca; font-size: 8.5px; font-weight: 700; }
  .phase .desc { font-size: 10px; color: #334155; line-height: 1.6; }
  .phase .targets { font-size: 9px; color: #6366f1; margin-top: 4px; font-weight: 600; }

  /* ── Trend indicators ── */
  .trend-rising { color: #16a34a; font-weight: 700; }
  .trend-stable { color: #64748b; font-weight: 700; }
  .trend-declining { color: #dc2626; font-weight: 700; }

  /* ── Competitor card ── */
  .competitor-card { border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 10px 0; background: #fff; }
  .competitor-card .comp-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  .competitor-card .comp-name { font-size: 13px; font-weight: 800; color: #0f172a; }
  .competitor-card .comp-domain { font-size: 10px; color: #6366f1; }
  .competitor-card .comp-stats { display: flex; gap: 16px; margin: 8px 0; }
  .competitor-card .comp-stat { font-size: 9px; }
  .competitor-card .comp-stat .l { font-weight: 700; color: #94a3b8; text-transform: uppercase; font-size: 7px; letter-spacing: .05em; }
  .competitor-card .comp-stat .v { font-size: 14px; font-weight: 800; color: #0f172a; }

  .content-page { padding-top: 4px; }
  .page-break { break-before: page; }

  /* ── Closing / CTA page (full bleed, same gradient as cover) ── */
  .closing { page: closing; break-before: page; width: 21cm; height: 29.7cm; padding: 2.2cm 2cm; background: linear-gradient(150deg, #241d6b 0%, #3d2f9e 45%, #6a5cf5 100%); color: #fff; position: relative; }
  .closing table.report-table thead th { color: #c7c3f7; border-bottom-color: rgba(255,255,255,.25); }
  .closing table.report-table tbody td { color: #f1f0fd; border-bottom-color: rgba(255,255,255,.12); }
  .closing table.report-table tbody tr:nth-child(even) { background: rgba(255,255,255,.06); }
  .closing .why-box { background: rgba(255,255,255,.1); border-radius: 12px; padding: 18px; margin: 20px 0; }
  .closing .why-box h3 { font-size: 13px; margin: 0 0 10px; }
  .closing .why-box ul { columns: 2; margin: 0; padding-left: 16px; font-size: 10px; line-height: 1.8; }
  .closing .cta-title { text-align: center; font-size: 20px; font-weight: 800; margin: 36px 0 10px; }
  .closing .cta-lede { text-align: center; font-size: 11px; color: #d8d5fb; max-width: 13cm; margin: 0 auto 24px; line-height: 1.6; }
  .closing .cta-btn { display: block; width: fit-content; margin: 0 auto; padding: 14px 30px; border-radius: 999px; background: linear-gradient(90deg, #14b8a6, #3b82f6); color: #fff; font-weight: 800; font-size: 12px; }
  .closing .footer-row { position: absolute; bottom: 1.4cm; left: 2cm; right: 2cm; display: flex; justify-content: space-between; font-size: 8.5px; color: #a29ce0; border-top: 1px solid rgba(255,255,255,.15); padding-top: 10px; }
</style>
\`\`\`

### PAGE STRUCTURE — Build these pages in order

#### PAGE 1 — Cover Page (.cover)
Open with the cover page. Include:
- Brand: "QuasaraiSEO"
- Eyebrow: "KEYWORD RESEARCH REPORT"
- H1: "[Company Name] — Keyword Research"
- Lede: One-line description of the industry/niche
- Domain pill: The website domain
- Stat row: 4 stat cards — Total Keywords (200+), Quick Wins (15+), Competitors (5+), Clusters (8+)
- Meta row: Date | Industry | Location | Report ID
- Confidential footer

#### PAGE 2 — Executive Summary (.content-page)
- Eyebrow: "01 — EXECUTIVE SUMMARY"
- Page title: "Keyword Research Overview"
- KPI row: Total Keywords | Primary Keywords | Long-tail Keywords | Local Keywords | Seasonal Keywords
- Grade grid: 4 grade cards — Intent Coverage (A/B/C/D), Difficulty Spread (A/B/C/D), Opportunity Score (A/B/C/D), Cluster Strength (A/B/C/D)
- Green callout: "Top 3 Quick Wins — [keyword1], [keyword2], [keyword3]"
- Purple callout: "Biggest Opportunities — [keyword1], [keyword2], [keyword3]"

#### PAGE 3 — Top Keywords (.content-page .page-break)
- Eyebrow: "02 — TOP KEYWORDS"
- Page title: "Highest Priority Keywords"
- Page sub: "The most valuable keywords for your business based on volume, difficulty, and intent"
- Full report-table with top 25-30 keywords
- Columns: # | Keyword | Volume | Difficulty | CPC | Intent (pill) | Priority (pill)
- Use pill-green for low KD, pill-amber for medium, pill-red for high
- Use pill-commercial, pill-informational, pill-navigational, pill-transactional for intent
- Use pill-priority-high, pill-priority-medium, pill-priority-low for priority

#### PAGE 4-6 — Full Keyword Database (.content-page .page-break)
- Eyebrow: "03 — FULL KEYWORD DATABASE"
- Page title: "All [N] Keywords"
- Page sub: "Complete keyword list with metrics — sorted by priority"
- Use table.compact-table for ALL 200+ keywords
- Columns: # | Keyword | Volume | KD | CPC | Intent | Priority | Cluster
- This section WILL span multiple pages — that is expected and correct
- NEVER truncate this table — every keyword must appear here

#### PAGE 7 — Keyword Clusters (.content-page .page-break)
- Eyebrow: "04 — KEYWORD CLUSTERS"
- Page title: "Topic Clusters"
- Page sub: "Keywords grouped by semantic theme for content pillar planning"
- Card grid (card-grid-2): 8+ cards, one per cluster
- Each card: accent-top color, h3 with cluster name, keyword-count, ul with top 5 keywords, hint with strategy note

#### PAGE 8 — Content Gap Analysis (.content-page .page-break)
- Eyebrow: "05 — CONTENT GAP ANALYSIS"
- Page title: "Keywords Your Competitors Rank For (But You Don't)"
- Page sub: "Opportunities to capture traffic your competitors are getting"
- report-table: Competitor | Their Keyword | Search Volume | Gap Level (pill) | Opportunity
- Red callout: "Critical Gaps — [list 3-5 critical gaps]"
- Green callout: "Easy Wins — [list 3-5 easy gap opportunities]"

#### PAGE 9 — Competitor Analysis (.content-page .page-break)
- Eyebrow: "06 — COMPETITOR ANALYSIS"
- Page title: "Top Competitors"
- Page sub: "Key competitors in your industry and their keyword footprint"
- 5+ competitor-card blocks
- Each: comp-header (name + domain), comp-stats (est. traffic, top keywords, overlap %), ul with their top 5 keywords

#### PAGE 10 — Quick Wins (.content-page .page-break)
- Eyebrow: "07 — QUICK WINS"
- Page title: "Low Difficulty, High Intent Keywords"
- Page sub: "Target these first — low effort, high reward"
- Green callout: "These 15+ keywords have low competition but strong search intent. Create content for these first."
- report-table: # | Keyword | Volume | KD (pill) | Intent (pill) | Recommended Action

#### PAGE 11 — SERP Feature Opportunities (.content-page .page-break)
- Eyebrow: "08 — SERP FEATURE OPPORTUNITIES"
- Page title: "Google SERP Features to Target"
- Page sub: "Special search result types you can capture"
- report-table: Keyword | SERP Feature | Current Owner | Difficulty | Opportunity (pill)
- Features: Featured Snippet, People Also Ask, Image Pack, Video Carousel, Local Pack, Site Links, Top Stories

#### PAGE 12 — Seasonal & Trend Keywords (.content-page .page-break)
- Eyebrow: "09 — SEASONAL & TREND KEYWORDS"
- Page title: "Time-Sensitive Keyword Opportunities"
- Page sub: "Keywords with seasonal peaks or rising trends"
- report-table: Keyword | Trend (rising/stable/declining) | Peak Month | Volume | Opportunity
- Use trend-rising (green ↑), trend-stable (grey →), trend-declining (red ↓)

#### PAGE 13 — Content Strategy Recommendations (.content-page .page-break)
- Eyebrow: "10 — CONTENT STRATEGY"
- Page title: "Recommended Content Plan"
- Page sub: "Phase-by-phase action plan to capture target keywords"
- 4-6 phase rows:
  - Phase 1: Foundation — target quick win keywords
  - Phase 2: Cluster Building — create pillar pages for top clusters
  - Phase 3: Long-tail Capture — answer questions, create guides
  - Phase 4: Competitive Gap — target competitor gap keywords
  - Phase 5: Seasonal Push — time content for seasonal peaks
  - Phase 6: Monitoring & Adjustment — track rankings, refine
- Each phase: num, desc, goal pill, targets (target keywords)

#### PAGE 14 — Closing Page (.closing)
- Closing page with same gradient as cover
- Summary stat row (4 stat cards)
- Why-box: "Why This Research Matters" with bullet points
- CTA title: "Ready to Create Content?"
- CTA lede: "Use Quasar AI to generate SEO-optimized content targeting these keywords"
- CTA button: "Start Creating Content with Quasar AI"
- Footer row: QuasaraiSEO | date | report ID

### CRITICAL REMINDERS
1. The <style> block above MUST be copied verbatim into your HTML
2. ALL 200+ keywords MUST appear in the Full Keyword Database section
3. Use the compact-table class for the full keyword list (smaller font for density)
4. Use the report-table class for top keywords and other sections
5. Every page (except cover and closing) starts with eyebrow-label + grad-rule + page-title + page-sub
6. Use .page-break before each new major section
7. The cover and closing pages use the gradient background — all other pages are white
8. NEVER say "200+ keywords" in the cover stats if you don't have 200+ in the database
9. Use colored pills for difficulty, intent, and priority — they make the tables scannable
10. The PDF should be 12-15+ pages — this is expected and correct for a full keyword report
`;
//# sourceMappingURL=keyword-report-design-system.js.map