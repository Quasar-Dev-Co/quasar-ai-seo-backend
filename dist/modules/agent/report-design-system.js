export const SEO_AUDIT_PDF_DESIGN_SYSTEM = `
## MANDATORY design system for SEO audit report PDFs

When the user's request is an SEO audit report (or any "full report" / "download PDF" style
deliverable for a website), you MUST build the HTML for create_document using EXACTLY the CSS
and component patterns below — same colors, same class names, same page structure. Do not
invent new colors, fonts, or layouts. Only the text content and data values change per audit.
For unrelated document requests (spreadsheets, plain memos, etc.) this design system does not apply.

Copy this <style> block verbatim into the HTML you pass to create_document, then compose the
body using ONLY the component classes it defines:

\`\`\`html
<style>
  @page {
    size: A4;
    margin: 2cm 1.6cm 1.8cm;
    @bottom-left { content: "QuasaraiSEO · Full SEO Audit Report"; font-size: 8px; color: #94a3b8; }
    @bottom-right { content: "Page " counter(page); font-size: 8px; color: #94a3b8; }
  }
  @page cover { margin: 0; @bottom-left { content: ""; } @bottom-right { content: ""; } }
  @page closing { margin: 0; @bottom-left { content: ""; } @bottom-right { content: ""; } }

  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Arial, sans-serif; color: #1e293b; margin:0; }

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
  .cover .stat-card { flex: 1; min-width: 100px; background: rgba(255,255,255,.12); border-radius: 10px; padding: 12px; }
  .cover .stat-card .v { font-size: 20px; font-weight: 800; }
  .cover .stat-card .l { font-size: 8px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: #d8d5fb; margin-top: 3px; }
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

  /* ── Cards ── */
  .card { border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; background: #fff; }
  .card-grid-2 { display: flex; gap: 14px; margin: 10px 0; }
  .card-grid-2 > .card { flex: 1; }
  .card.accent-top-green { border-top: 3px solid #10b981; }
  .card.accent-top-red { border-top: 3px solid #ef4444; }
  .card h3 { font-size: 12px; font-weight: 800; margin: 0 0 8px; color: #0f172a; }
  .card ul { margin: 0; padding-left: 16px; font-size: 10.5px; line-height: 1.7; color: #334155; }
  .card .hint { margin-top: 8px; padding-top: 8px; border-top: 1px solid #f1f5f9; font-size: 9px; color: #94a3b8; }

  /* ── Grade circles (health-score grid) ── */
  .grade-grid { display: flex; flex-wrap: wrap; gap: 12px; margin: 14px 0; }
  .grade-card { flex: 1; min-width: 150px; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px 14px; text-align: center; }
  .grade-circle { width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 15px; color: #fff; margin: 0 auto 10px; }
  .grade-green { background: #16a34a; } .grade-amber { background: #d97706; } .grade-red { background: #dc2626; }
  .grade-card .label { font-size: 8px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: #64748b; }
  .grade-card .num { font-size: 20px; font-weight: 800; margin-top: 4px; }
  .num-green { color: #16a34a; } .num-amber { color: #d97706; } .num-red { color: #dc2626; }

  /* ── Callout boxes ── */
  .callout { border-radius: 10px; padding: 14px 16px; margin: 12px 0; font-size: 10.5px; line-height: 1.6; border-left: 4px solid; }
  .callout b { font-weight: 800; }
  .callout-red    { background: #fef2f2; border-color: #ef4444; color: #7f1d1d; }
  .callout-amber  { background: #fffbeb; border-color: #f59e0b; color: #78350f; }
  .callout-green  { background: #ecfdf5; border-color: #10b981; color: #065f46; }
  .callout-purple { background: #eef2ff; border-color: #6366f1; color: #312e81; }

  /* ── KPI mini stat cards (inline in a row) ── */
  .kpi-row { display: flex; gap: 10px; margin: 10px 0; }
  .kpi-box { flex: 1; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; background: #f8fafc; }
  .kpi-box .l { font-size: 8px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; color: #94a3b8; }
  .kpi-box .v { font-size: 18px; font-weight: 800; color: #0f172a; margin-top: 3px; }
  .kpi-box .h { font-size: 8.5px; color: #64748b; margin-top: 2px; }

  /* ── Tables ── */
  table.report-table { width: 100%; border-collapse: collapse; font-size: 9.5px; margin: 10px 0; }
  table.report-table thead th { text-align: left; font-size: 8px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; color: #94a3b8; padding: 7px 8px; border-bottom: 1px solid #e2e8f0; }
  table.report-table tbody td { padding: 8px; border-bottom: 1px solid #f1f5f9; color: #334155; }
  table.report-table tbody tr:nth-child(even) { background: #f8fafc; }
  .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 8.5px; font-weight: 700; }
  .pill-green { background: #dcfce7; color: #166534; } .pill-red { background: #fee2e2; color: #991b1b; }
  .pill-amber { background: #fef3c7; color: #92400e; } .pill-grey { background: #f1f5f9; color: #64748b; }

  /* ── Month / phase steps (action plan) ── */
  .phase { display: flex; gap: 12px; padding: 12px 0; border-bottom: 1px solid #f1f5f9; }
  .phase .num { width: 26px; height: 22px; border-radius: 6px; background: #5b4fea; color: #fff; font-weight: 800; font-size: 10px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .phase .goal { display: inline-block; margin-top: 6px; padding: 3px 8px; border-radius: 6px; background: #eef2ff; color: #4338ca; font-size: 8.5px; font-weight: 700; }

  .content-page { padding-top: 4px; }
  .page-break { break-before: page; }

  /* ── Closing / CTA page (full bleed, same gradient as cover) ── */
  .closing { page: closing; break-before: page; width: 21cm; height: 29.7cm; padding: 2.2cm 2cm; background: linear-gradient(150deg, #241d6b 0%, #3d2f9e 45%, #6a5cf5 100%); color: #fff; position: relative; }
  .closing table.report-table thead th { color: #c7c3f7; border-bottom-color: rgba(255,255,255,.25); }
  .closing table.report-table tbody td { color: #f1f0fd; border-bottom-color: rgba(255,255,255,.12); }
  .closing table.report-table tbody tr:nth-child(even) { background: rgba(255,255,255,.06); }
  .closing .why-box { background: rgba(255,255,255,.1); border-radius: 12px; padding: 16px; margin: 18px 0; }
  .closing .why-box h3 { font-size: 12px; margin: 0 0 8px; }
  .closing .why-box ul { columns: 2; margin: 0; padding-left: 16px; font-size: 9.5px; line-height: 1.8; }
  .closing .cta-title { text-align: center; font-size: 18px; font-weight: 800; margin: 30px 0 8px; }
  .closing .cta-lede { text-align: center; font-size: 10.5px; color: #d8d5fb; max-width: 13cm; margin: 0 auto 20px; line-height: 1.6; }
  .closing .cta-btn { display: block; width: fit-content; margin: 0 auto; padding: 12px 26px; border-radius: 999px; background: linear-gradient(90deg, #14b8a6, #3b82f6); color: #fff; font-weight: 800; font-size: 11px; }
  .closing .footer-row { position: absolute; bottom: 1.4cm; left: 2cm; right: 2cm; display: flex; justify-content: space-between; font-size: 8.5px; color: #a29ce0; border-top: 1px solid rgba(255,255,255,.15); padding-top: 10px; }
</style>
\`\`\`

### Standard section outline for a full audit (use these exact 13 sections in this order,
adapted to the actual site being audited):
1. Executive Summary & SEO Health Score — grade-grid of 6 category grades + core-conclusion callout + top-5 strengths/barriers card-grid-2
2. Methodology & data sources — data sources card + scope/assumptions card + score legend (A/B/C-D/E cards)
3. Visibility, traffic & ranking distribution — position distribution + key traffic KPI row + "leaky bucket" table
4. The Positioning Gap — Core Issue — "what Google ranks it for" vs "what it actually sells" card-grid-2 + red callout + causes/good-news card-grid-2
5. Full keyword analysis (all ranked positions) — report-table of every ranked keyword with theme + destination page
6. Keyword opportunities in the target niche — report-table of target keywords with volume/CPC/competition/priority + kpi-row + pillar/cluster content card-grid-2
7. Competitive Analysis — competitor report-table + "what this means"/"winning strategy" card-grid-2
8. Technical SEO & Core Web Vitals — 4 lighthouse score cards + Core Web Vitals report-table + causes/fixes card-grid-2
9. On-page, meta & content depth — strong/improve card-grid-2 + concrete title/meta rewrites card + schema markup card row
10. Local SEO & authority/backlinks — status/plan card-grid-2 + green callout (clearest quick win) + E-E-A-T 4-card row
11. Priority Matrix (impact × effort) — report-table ranked by impact/effort/when + purple callout + quick-wins/strategic card-grid-2
12. 6-month action plan (month by month) — 6 .phase rows (M1–M6) grouped into 3 phase-summary cards
13. KPIs, forecast & next steps — THIS IS THE .closing PAGE: kpi report-table (now/month3/month6) + why-box + cta-title/cta-lede/cta-btn + footer-row

Always start with the .cover page, then a Table-of-Contents content page (numbered list linking
to the 13 sections with page numbers), then the 13 sections above, ending on .closing. Give every
non-cover/closing content page an .eyebrow-label + .grad-rule + h1.page-title + p.page-sub header
block before its content, matching "0N — SECTION NAME" formatting (e.g. "01 — MANAGEMENT SUMMARY").
`;
//# sourceMappingURL=report-design-system.js.map