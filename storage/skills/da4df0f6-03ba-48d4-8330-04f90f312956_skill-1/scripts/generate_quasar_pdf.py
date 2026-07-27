#!/usr/bin/env python3
"""Generate a professionally styled PDF audit report for QuasarAISEO."""

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_JUSTIFY
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
    PageBreak, HRFlowable, ListFlowable, ListItem
)
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
import os

# ─── Colors ──────────────────────────────────────────────────────────────────
DARK = HexColor("#0d1b2a")
ACCENT = HexColor("#e026a3")    # Quasar pink
ACCENT2 = HexColor("#8236e0")   # Quasar purple
LIGHT_BG = HexColor("#f4f6f9")
TABLE_HEADER = HexColor("#1b2838")
TABLE_ALT = HexColor("#edf2f7")
RED = HexColor("#c0392b")
GREEN = HexColor("#27ae60")
AMBER = HexColor("#e67e22")
BLUE = HexColor("#2980b9")
GREY = HexColor("#7f8c8d")
DARK_TEXT = HexColor("#0d1b2a")
WHITE = colors.white

OUTPUT_PATH = "/Users/jhakash/Downloads/essheo-ai-visibility/QuasarAISEO-Audit-Report.pdf"

# ─── Styles ──────────────────────────────────────────────────────────────────
styles = getSampleStyleSheet()

style_title = ParagraphStyle(
    "CustomTitle", parent=styles["Title"],
    fontName="Helvetica-Bold", fontSize=28, textColor=WHITE,
    alignment=TA_CENTER, leading=34, spaceAfter=6
)
style_subtitle = ParagraphStyle(
    "CustomSubtitle", parent=styles["Normal"],
    fontName="Helvetica", fontSize=13, textColor=WHITE,
    alignment=TA_CENTER, leading=18
)
style_h1 = ParagraphStyle(
    "H1", parent=styles["Heading1"],
    fontName="Helvetica-Bold", fontSize=16, textColor=DARK,
    spaceBefore=18, spaceAfter=8, leading=20
)
style_h2 = ParagraphStyle(
    "H2", parent=styles["Heading2"],
    fontName="Helvetica-Bold", fontSize=13, textColor=ACCENT,
    spaceBefore=12, spaceAfter=6, leading=16
)
style_h3 = ParagraphStyle(
    "H3", parent=styles["Heading3"],
    fontName="Helvetica-Bold", fontSize=11, textColor=DARK,
    spaceBefore=8, spaceAfter=4, leading=14
)
style_body = ParagraphStyle(
    "Body", parent=styles["Normal"],
    fontName="Helvetica", fontSize=9.5, textColor=DARK_TEXT,
    alignment=TA_JUSTIFY, leading=14, spaceAfter=6
)
style_body_left = ParagraphStyle(
    "BodyLeft", parent=style_body, alignment=TA_LEFT
)
style_small = ParagraphStyle(
    "Small", parent=styles["Normal"],
    fontName="Helvetica", fontSize=8, textColor=GREY, leading=11
)
style_bullet = ParagraphStyle(
    "Bullet", parent=style_body, leftIndent=14, bulletIndent=4, spaceAfter=3
)
style_cell = ParagraphStyle(
    "Cell", parent=styles["Normal"],
    fontName="Helvetica", fontSize=8.5, textColor=DARK_TEXT, leading=12
)
style_cell_white = ParagraphStyle(
    "CellWhite", parent=style_cell, fontName="Helvetica-Bold", textColor=WHITE
)
style_cell_center = ParagraphStyle(
    "CellCenter", parent=style_cell, alignment=TA_CENTER
)

def p(text, style=style_body):
    return Paragraph(text, style)

def make_table(data, col_widths, header=True, zebra=True):
    wrapped = []
    for ri, row in enumerate(data):
        wrapped_row = []
        for ci, cell in enumerate(row):
            if ri == 0 and header:
                wrapped_row.append(Paragraph(str(cell), style_cell_white))
            else:
                wrapped_row.append(Paragraph(str(cell), style_cell))
        wrapped.append(wrapped_row)
    t = Table(wrapped, colWidths=col_widths, repeatRows=1 if header else 0)
    cmds = [
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("GRID", (0, 0), (-1, -1), 0.4, HexColor("#d0d4da")),
    ]
    if header:
        cmds.append(("BACKGROUND", (0, 0), (-1, 0), TABLE_HEADER))
    if zebra:
        start = 1 if header else 0
        for i in range(start, len(data)):
            if (i - start) % 2 == 1:
                cmds.append(("BACKGROUND", (0, i), (-1, i), TABLE_ALT))
    t.setStyle(TableStyle(cmds))
    return t

def hr():
    return HRFlowable(width="100%", thickness=0.5, color=HexColor("#d0d4da"),
                      spaceBefore=4, spaceAfter=4)

def score_badge(score):
    pct = score / 100
    if pct >= 0.8: return f'<font color="{GREEN.hexval()}">{score}/100</font>'
    elif pct >= 0.6: return f'<font color="{AMBER.hexval()}">{score}/100</font>'
    else: return f'<font color="{RED.hexval()}">{score}/100</font>'

# ─── Page decoration ─────────────────────────────────────────────────────────
def cover_page(canv, doc):
    canv.saveState()
    w, h = A4
    canv.setFillColor(DARK)
    canv.rect(0, 0, w, h, fill=1, stroke=0)
    # Pink-purple gradient accent bar
    canv.setFillColor(ACCENT)
    canv.rect(0, h - 8 * cm, w, 0.6 * cm, fill=1, stroke=0)
    canv.setFillColor(ACCENT2)
    canv.rect(0, 2 * cm, w, 0.3 * cm, fill=1, stroke=0)
    canv.restoreState()

def header_footer(canv, doc):
    if doc.page == 1:
        cover_page(canv, doc)
        return
    canv.saveState()
    w, h = A4
    # Top bar with gradient feel
    canv.setFillColor(DARK)
    canv.rect(0, h - 1.2 * cm, w, 1.2 * cm, fill=1, stroke=0)
    canv.setFillColor(ACCENT)
    canv.rect(0, h - 1.25 * cm, w, 0.08 * cm, fill=1, stroke=0)
    canv.setFillColor(WHITE)
    canv.setFont("Helvetica-Bold", 8)
    canv.drawString(2 * cm, h - 0.8 * cm, "QUASARAISEO — Website Audit Report")
    canv.setFont("Helvetica", 8)
    canv.drawRightString(w - 2 * cm, h - 0.8 * cm, f"Page {doc.page - 1}")
    # Footer
    canv.setFillColor(DARK)
    canv.rect(0, 0, w, 0.9 * cm, fill=1, stroke=0)
    canv.setFillColor(WHITE)
    canv.setFont("Helvetica", 7.5)
    canv.drawString(2 * cm, 0.35 * cm, "Confidential Audit Report — Generated 2026-06-22")
    canv.drawRightString(w - 2 * cm, 0.35 * cm, "opencode automated audit")
    canv.restoreState()

# ─── Build Story ─────────────────────────────────────────────────────────────
story = []

# ═══ COVER PAGE ═══════════════════════════════════════════════════════════════
story.append(Spacer(1, 5 * cm))
story.append(Paragraph("Website Audit Report", style_title))
story.append(Spacer(1, 0.5 * cm))
story.append(Paragraph("QuasarAISEO", style_subtitle))
story.append(Paragraph("https://www.quasaraiseo.com/", style_subtitle))
story.append(Spacer(1, 4 * cm))

score_data = [
    ["Content Quality", "44/100", "D"],
    ["SEO Optimization", "42/100", "D"],
    ["E-E-A-T Signals", "22/100", "F"],
    ["Technical Elements", "55/100", "C"],
    ["AI Citation Readiness", "38/100", "F"],
    ["OVERALL SCORE", "40/100", "F"],
]
score_table = Table(
    [[Paragraph(f'<font color="white">{r[0]}</font>', style_cell),
      Paragraph(f'<font color="white"><b>{r[1]}</b></font>', style_cell_center),
      Paragraph(f'<font color="white"><b>{r[2]}</b></font>', style_cell_center)]
     for r in score_data],
    colWidths=[7 * cm, 3 * cm, 2 * cm]
)
score_table.setStyle(TableStyle([
    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ("ALIGN", (1, 0), (-1, -1), "CENTER"),
    ("LEFTPADDING", (0, 0), (-1, -1), 8),
    ("RIGHTPADDING", (0, 0), (-1, -1), 8),
    ("TOPPADDING", (0, 0), (-1, -1), 6),
    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ("BACKGROUND", (0, 0), (-1, -1), HexColor("#1b2838")),
    ("LINEBELOW", (0, 0), (-1, -2), 0.5, HexColor("#0d1b2a")),
    ("BACKGROUND", (0, -1), (-1, -1), ACCENT2),
]))
story.append(score_table)
story.append(Spacer(1, 3 * cm))
story.append(Paragraph("Audit Date: June 22, 2026", style_subtitle))
story.append(Paragraph("Prepared by: opencode automated audit engine", style_subtitle))
story.append(Paragraph("Platform: WordPress 7.0 + Elementor 4.1.3 + Elementor Pro 3.32.2", style_subtitle))
story.append(PageBreak())

# ═══ TABLE OF CONTENTS ═══════════════════════════════════════════════════════
story.append(Paragraph("Table of Contents", style_h1))
story.append(hr())
toc = [
    "1. Executive Summary",
    "2. Site Structure & Pages",
    "3. Content Quality Analysis",
    "4. SEO Optimization",
    "5. E-E-A-T Signals",
    "6. Technical Elements",
    "7. AI Citation Readiness (GEO / AEO)",
    "8. Topic Cannibalization",
    "9. Orphan Page Detection",
    "10. Stale Content Detection",
    "11. Prioritized Action Queue",
    "12. Competitor Content Gaps",
    "13. Summary of Critical Findings",
    "14. Appendix — Schema Inventory",
]
for t in toc:
    story.append(Paragraph(t, style_body_left))
story.append(PageBreak())

# ═══ 1. EXECUTIVE SUMMARY ═════════════════════════════════════════════════════
story.append(Paragraph("1. Executive Summary", style_h1))
story.append(hr())
story.append(p(
    "This report presents a comprehensive audit of <b>https://www.quasaraiseo.com/</b>, "
    "the website for QuasarAISEO — a Dutch company offering an AI-powered SEO plugin and "
    "managed service. The audit covers content quality, SEO optimization, E-E-A-T signals, "
    "technical elements, and AI citation readiness (GEO/AEO)."
))
story.append(p(
    "QuasarAISEO sells AI-powered SEO services but its own website suffers from "
    "foundational SEO problems. Critical issues include a 20-character title tag, a "
    "22-character meta description, a missing About page (404 error), use of Gmail for "
    "business communication, duplicate content on the homepage, no GDPR cookie consent, "
    "and incorrect language tagging (Dutch content marked as English)."
))
story.append(p(
    f"The overall score is <b>{score_badge(40)} (Grade F)</b>, reflecting a visually "
    "polished site that paradoxically neglects the very SEO and trust fundamentals it "
    "claims to optimize for clients. The site's AI-optimization features (LLM context, "
    "Google AI Overview readiness) are ironic given the absence of FAQPage schema, blog "
    "content, and cited statistics."
))

story.append(Spacer(1, 0.3 * cm))
story.append(Paragraph("Top 5 Critical Issues", style_h3))
critical = [
    "<b>Title tag too short</b> — \"HOME - QuasarAISEO\" is only 20 characters (target: 50-60). Shrinks search snippet visibility.",
    "<b>Meta description too short</b> — \"✨ De Toekomst van SEO\" is only 22 characters (target: 150-160). Fails to describe page content.",
    "<b>Language tag wrong</b> — Dutch content tagged lang=\"en\" and og:locale=\"en_US\" instead of \"nl\" and \"nl_NL\".",
    "<b>About page returns 404</b> — A company selling SEO expertise has no /about/ page. Severely damages E-E-A-T trust.",
    "<b>Gmail for business</b> — team.quasara@gmail.com is used as the business email. Extremely unprofessional for a B2B tech service.",
]
story.append(ListFlowable(
    [ListItem(Paragraph(c, style_body)) for c in critical],
    bulletType="1", bulletFormat="%s.", leftIndent=20
))
story.append(PageBreak())

# ═══ 2. SITE STRUCTURE ═══════════════════════════════════════════════════════
story.append(Paragraph("2. Site Structure &amp; Pages", style_h1))
story.append(hr())

struct_data = [
    ["Page", "URL", "Purpose"],
    ["Home (single-page)", "/", "Hero, Features, How-It-Works, Reviews, FAQ, CTA"],
    ["Plan Demo", "/plan-demo/", "Contact form for demo booking"],
    ["About", "/about/", "404 — PAGE DOES NOT EXIST"],
]
story.append(make_table(struct_data, [4 * cm, 3.5 * cm, 8 * cm]))

story.append(Spacer(1, 0.3 * cm))
story.append(Paragraph("Findings:", style_h3))
findings = [
    "Only 1.5 pages exist (Home is a single-page layout, Plan Demo is a contact form).",
    "/about/ returns a 404 error — this is critical for a service business.",
    "No blog, no case studies, no privacy/terms pages.",
    "Single-page design means all content loads on one URL, limiting SEO potential.",
    "Anchor links (#feature, #review, #faq) are used for same-page navigation but these sections are not individually indexable.",
]
story.append(ListFlowable(
    [ListItem(Paragraph(f, style_bullet)) for f in findings],
    bulletType="bullet", bulletChar="\u2022", leftIndent=16
))
story.append(PageBreak())

# ═══ 3. CONTENT QUALITY ══════════════════════════════════════════════════════
story.append(Paragraph("3. Content Quality Analysis", style_h1))
story.append(hr())

story.append(Paragraph("3.1 Home Page", style_h2))
home_mets = [
    ["Metric", "Value", "Assessment"],
    ["Content format", "Single-page, 5 sections", "Good organization"],
    ["Word count", "~1200 words", "Thin for a money page"],
    ["Duplicate content", "\"Kernfuncties\" section repeated twice", "Negative SEO impact"],
    ["Hero headline", "Domineer de Zoekresultaten met AI-Gedreven SEO", "Good, keyword-rich"],
    ["CTA buttons", "Plan een demo / Download Blauwdruk", "Clear but PPTX download is risky"],
    ["Stats section", "10K+/500%/AI-First/24/7", "All unsubstantiated"],
]
story.append(make_table(home_mets, [3.5 * cm, 6 * cm, 6 * cm]))

story.append(Paragraph("3.2 How-It-Works", style_h2))
story.append(p("4-step process (Consultatie, Setup, Content Generatie, Monitoren) — well-structured. However, explains building a \"separate subdomain site\" without clearly explaining the SEO authority transfer mechanism."))

story.append(Paragraph("3.3 Reviews Section", style_h2))
story.append(p(
    "3 text testimonials + 2 YouTube video embeds. Client names and websites are provided "
    "(slszonwering.nl, justinroofs.nl, devrachtpatser.nl) — verifiable. However, no "
    "Review schema markup and no dates on testimonials."
))

story.append(Paragraph("3.4 FAQ Section", style_h2))
story.append(p("7 questions covering differentiation, compatibility, page count, AI models, support, setup time, skills required. Good content, but <b>no FAQPage schema markup</b>."))

story.append(Spacer(1, 0.3 * cm))
story.append(Paragraph("3.5 Content Quality Scorecard", style_h2))
sc_data = [
    ["Metric", "Target", "Status"],
    ["Paragraph length", "40-80 words", "Within range"],
    ["Sentence length", "15-20 words", "Compliant"],
    ["Heading hierarchy", "H1 > H2 > H3", "Correct structure"],
    ["Readability (Flesch)", "60-70 target", "~55 (adequate for Dutch B2B)"],
    ["Spelling/grammar", "0 errors", "Good; \"Get Start\" typo on Plan Demo"],
    ["Sourced statistics", "All claims cited", "None cited — all unsubstantiated"],
    ["FAQ section", "Present on key pages", "Present but no schema markup"],
    ["Duplicate content", "None", "\"Kernfuncties\" appears twice on Home"],
    ["Word count", "1500+ ideal", "~1200 words — below target"],
]
story.append(make_table(sc_data, [4.5 * cm, 4 * cm, 7 * cm]))
story.append(PageBreak())

# ═══ 4. SEO OPTIMIZATION ═════════════════════════════════════════════════════
story.append(Paragraph("4. SEO Optimization", style_h1))
story.append(hr())

story.append(Paragraph("4.1 Title Tags &amp; Meta Descriptions", style_h2))
title_data = [
    ["Page", "Title", "Length", "Issue"],
    ["Home", "HOME - QuasarAISEO", "20 chars", "CRITICALLY short. Target 50-60 chars"],
    ["Plan Demo", "Get Start - QuasarAISEO", "23 chars", "Too short; typo \"Get Start\""],
]
story.append(make_table(title_data, [3 * cm, 5 * cm, 2.5 * cm, 5 * cm]))
story.append(Spacer(1, 0.2 * cm))
story.append(p(
    '<b>Meta description (Home):</b> "✨ De Toekomst van SEO" — only <b>22 characters</b> '
    "out of a recommended 150-160. This is extremely poor and fails to describe the page "
    "content or include target keywords."
))

story.append(Paragraph("4.2 Heading Structure", style_h2))
h_findings = [
    "H1: \"Domineer de Zoekresultaten met AI-Gedreven SEO\" — good, keyword-rich.",
    "H2: Kernfuncties, Hoe Het Werkt, Reviews, FAQ — correct use.",
    "H3: Feature cards and step titles — correct.",
    "<b>Issue:</b> Duplicate H2 \"Kernfuncties & Voordelen\" appears twice (duplicate section).",
]
story.append(ListFlowable(
    [ListItem(Paragraph(f, style_bullet)) for f in h_findings],
    bulletType="bullet", bulletChar="\u2022", leftIndent=16
))

story.append(Paragraph("4.3 Image Alt Text", style_h2))
alt_issues = [
    "Logo (Colow.png) — alt is empty.",
    "Hero image — uses title attribute as alt fallback (\"HOME 1\").",
    "Feature cards (6 images) — alt text is \"HOME 2\" through \"HOME 7\". Not descriptive.",
    "Review images — alt text is \"Review van SLS Zonwering\", etc. — acceptable.",
    "Broken image fallback uses placehold.co with JS onerror handler — not ideal.",
]
story.append(ListFlowable(
    [ListItem(Paragraph(a, style_bullet)) for a in alt_issues],
    bulletType="bullet", bulletChar="\u2022", leftIndent=16
))

story.append(Paragraph("4.4 URL Structure", style_h2))
url_issues = [
    "Home: / (clean).",
    "Plan Demo: /plan-demo/ (clean, descriptive).",
    "Anchor links: #feature, #review, #faq — not indexable as separate pages.",
]
story.append(ListFlowable(
    [ListItem(Paragraph(u, style_bullet)) for u in url_issues],
    bulletType="bullet", bulletChar="\u2022", leftIndent=16
))

story.append(Paragraph("4.5 Internal Linking", style_h2))
link_issues = [
    "Nav: Startpagina, Functies (#feature), Beoordelingen (#review), FAQ (#faq).",
    "Footer links missing Beoordelingen and FAQ — incomplete navigation.",
    "Plan Demo page not linked in footer — hard to find on mobile.",
]
story.append(ListFlowable(
    [ListItem(Paragraph(l, style_bullet)) for l in link_issues],
    bulletType="bullet", bulletChar="\u2022", leftIndent=16
))

story.append(Paragraph("4.6 Canonical &amp; Robots", style_h2))
robots_data = [
    ["Element", "Value", "Status"],
    ["Canonical", "https://www.quasaraiseo.com/", "Correct"],
    ["Robots", "follow, index, max-snippet:-1, max-video-preview:-1, max-image-preview:large", "Correct"],
    ["robots.txt", "Not verified", "Needs checking"],
    ["sitemap.xml", "Not referenced in head", "Needs checking"],
]
story.append(make_table(robots_data, [3 * cm, 8 * cm, 4 * cm]))
story.append(PageBreak())

# ═══ 5. E-E-A-T ═══════════════════════════════════════════════════════════════
story.append(Paragraph("5. E-E-A-T Signals", style_h1))
story.append(hr())
story.append(p(
    "<b>E-E-A-T Score: 22/100 (Critical)</b>"
))
story.append(p(
    "QuasarAISEO sells SEO expertise and AI optimization services — a field that "
    "requires high trust and demonstrated authority. The site's E-E-A-T signals are "
    "dangerously weak for a B2B service provider."
))

story.append(Paragraph("5.1 NAP &amp; Business Identity", style_h2))
nap_data = [
    ["Field", "Schema Value", "Page Display", "Verdict"],
    ["Business Name", "QuasarAISEO", "QuasarAISEO", "OK"],
    ["Phone", "+06 33338943", "Not displayed on page", "Wrong format (+06 → +316)"],
    ["Email", "team.quasara@gmail.com", "Not displayed on page", "Gmail is unprofessional"],
    ["Address", "\"Netherlands\" only", "Not displayed", "Too vague for trust"],
]
story.append(make_table(nap_data, [2.5 * cm, 4.5 * cm, 4.5 * cm, 3.5 * cm]))

story.append(Paragraph("5.2 Trust Signal Gaps", style_h2))
trust_data = [
    ["Signal", "Status"],
    ["Physical address (full)", "MISSING — \"Netherlands\" only"],
    ["Phone visible on page", "NOT DISPLAYED"],
    ["Professional email", "MISSING — uses Gmail"],
    ["KVK (Chamber of Commerce)", "MISSING"],
    ["VAT number", "MISSING"],
    ["About page", "404 — DOES NOT EXIST"],
    ["Team/author identity", "Anonymous \"Quasara\""],
    ["Privacy policy", "MISSING (GDPR violation)"],
    ["Terms & conditions", "MISSING"],
    ["Cookie consent", "NOT VISIBLE (GDPR violation)"],
    ["Testimonial dates", "MISSING"],
    ["Business methodology", "NOT EXPLAINED"],
]
story.append(make_table(trust_data, [7 * cm, 8 * cm]))

story.append(Paragraph("5.3 Assessment", style_h2))
story.append(p(
    "For a company selling AI SEO optimization, having no About page, no team identity, "
    "a Gmail address, and no business registration details is extremely damaging to "
    "conversion trust. This is the lowest E-E-A-T score in a B2B audit and requires "
    "immediate attention."
))
story.append(PageBreak())

# ═══ 6. TECHNICAL ═════════════════════════════════════════════════════════════
story.append(Paragraph("6. Technical Elements", style_h1))
story.append(hr())

story.append(Paragraph("6.1 Schema Markup (JSON-LD)", style_h2))
schema_present = [
    ["Schema", "Present", "Issues"],
    ["Organization/Person (combined)", "Yes", "Should be separate; bad practice"],
    ["WebSite", "Yes", "SearchAction present (OK)"],
    ["ImageObject", "Yes", "URL is placehold.co fallback — not meaningful"],
    ["AboutPage", "Yes", "WRONG TYPE for Home page (should be WebPage)"],
    ["LocalBusiness", "No", "Missing — has address/phone but no schema"],
    ["FAQPage", "No", "Missing despite 7 FAQ Q&A pairs"],
    ["Review / aggregateRating", "No", "Missing despite testimonials"],
    ["Product / Service", "No", "Missing"],
    ["BreadcrumbList", "No", "Missing"],
]
story.append(make_table(schema_present, [4.5 * cm, 1.5 * cm, 9.5 * cm]))

story.append(Paragraph("6.2 Performance", style_h2))
perf_data = [
    ["Signal", "Status"],
    ["Lazy loading", "Not detected"],
    ["CSS/JS optimization", "Not detected (no caching plugin)"],
    ["jQuery", "3.7.1 (loaded)"],
    ["Google Analytics", "Active (GT-WKTCX2RN)"],
    ["Google Tag Manager", "Active (GTM-5LX89WDP)"],
    ["Inline CSS", "Heavy - multiple custom HTML widgets with embedded style blocks"],
    ["Google Fonts", "Roboto, Roboto Slab"],
]
story.append(make_table(perf_data, [5 * cm, 10 * cm]))

story.append(Paragraph("6.3 Mobile &amp; Accessibility", style_h2))
mobile_data = [
    ["Check", "Status"],
    ["Viewport meta", "Present"],
    ["Skip-to-content link", "Present"],
    ["Hamburger menu", "Present (Elementor)"],
    ["lang attribute", "WRONG — en instead of nl"],
    ["og:locale", "WRONG — en_US instead of nl_NL"],
    ["ARIA labels", "Partial (menu toggle only)"],
    ["Form labels", "Not verified"],
]
story.append(make_table(mobile_data, [5 * cm, 10 * cm]))

story.append(Paragraph("6.4 Security", style_h2))
sec_data = [
    ["Check", "Status"],
    ["HTTPS", "Valid"],
    ["WordPress version", "7.0 (bleeding edge)"],
    ["xmlrpc.php", "Exposed"],
    ["REST API", "Exposed"],
]
story.append(make_table(sec_data, [5 * cm, 10 * cm]))
story.append(PageBreak())

# ═══ 7. AI CITATION ══════════════════════════════════════════════════════════
story.append(Paragraph("7. AI Citation Readiness (GEO / AEO)", style_h1))
story.append(hr())
story.append(p(f"<b>AI Citation Readiness Score: {score_badge(38)}</b>"))

story.append(p(
    "<b>The irony:</b> QuasarAISEO sells \"Google AI Overview Ready\" and "
    "\"LLM.chat Geoptimaliseerde Context\" as core product features — yet its own "
    "website has no FAQPage schema, no blog content for AI to cite, no cited statistics, "
    "and no answer-first formatting."
))

ai_data = [
    ["Factor", "Status", "Impact"],
    ["FAQ section (7 Q&A)", "Present, good content", "Positive foundation"],
    ["FAQPage schema", "MISSING", "Schema-less FAQ won't appear in featured snippets"],
    ["Answer-first formatting", "Not used", "AI can't extract concise answers"],
    ["Statistical sources", "Uncited", "Low authority for AI citation"],
    ["Blog / educational content", "Absent", "No content for AI to reference"],
    ["Passage-level citability", "Not optimized", "No 120-180 word citable blocks"],
    ["Comparison tables", "Absent", "Misses comparison queries"],
    ["How-to content", "Absent", "Misses instructional queries"],
]
story.append(make_table(ai_data, [5 * cm, 2.5 * cm, 7.5 * cm]))

ai_recs = [
    "Add FAQPage schema markup to the existing FAQ section immediately.",
    "Create a blog with: \"Hoe werkt AI SEO?\", \"Google AI Overview optimalisatie gids\".",
    "Add case studies with before/after data from actual clients.",
    "Add comparison pages: \"QuasarAISEO vs Rank Math vs Yoast\".",
    "Add answer-first paragraphs (40-60 words) at the top of each section.",
]
story.append(ListFlowable(
    [ListItem(Paragraph(r, style_bullet)) for r in ai_recs],
    bulletType="bullet", bulletChar="\u2022", leftIndent=16
))
story.append(PageBreak())

# ═══ 8. CANNIBALIZATION ═══════════════════════════════════════════════════════
story.append(Paragraph("8. Topic Cannibalization", style_h1))
story.append(hr())
story.append(p(
    "Not applicable — the site has only 1.5 pages. However, the duplicate "
    "\"Kernfuncties & Voordelen\" heading on the same page creates internal "
    "duplication that may confuse search engines. Recommendation: Remove the "
    "duplicate section immediately."
))

# ═══ 9. ORPHAN PAGES ══════════════════════════════════════════════════════════
story.append(Paragraph("9. Orphan Page Detection", style_h1))
story.append(hr())
story.append(p(
    "/plan-demo/ is only linked from the desktop header CTA and in-content buttons. "
    "There is no footer link to it. On mobile, the header CTA disappears entirely, "
    "making the page harder to find. Recommendation: Add /plan-demo/ to the footer "
    "navigation."
))

# ═══ 10. STALE CONTENT ════════════════════════════════════════════════════════
story.append(Paragraph("10. Stale Content Detection", style_h1))
story.append(hr())
stale_data = [
    ["Element", "Details", "Status"],
    ["Home last modified", "2026-06-17", "Fresh (~5 days ago)"],
    ["Footer copyright", "© 2025", "STALE — should be 2026"],
    ["Testimonial dates", "None", "No freshness signal for social proof"],
]
story.append(make_table(stale_data, [4 * cm, 6 * cm, 5 * cm]))
story.append(p("Recommendation: Update footer copyright to 2026 and add dates to testimonials."))
story.append(PageBreak())

# ═══ 11. ACTION QUEUE ════════════════════════════════════════════════════════
story.append(Paragraph("11. Prioritized Action Queue", style_h1))
story.append(hr())

action_data = [
    ["#", "Pri.", "Issue", "Category", "Recommended Action", "Effort"],
    ["1", "Crit.", "Title tag too short (20 chars)", "SEO", "Rewrite to 50-60 chars with keywords", "15 min"],
    ["2", "Crit.", "Meta description too short (22 chars)", "SEO", "Write 150-160 char description", "15 min"],
    ["3", "Crit.", "Language tag wrong (en→nl)", "Technical", "Change lang + og:locale", "10 min"],
    ["4", "Crit.", "Duplicate Kernfuncties section", "Content", "Remove second instance", "15 min"],
    ["5", "High", "About page returns 404", "E-E-A-T", "Create /about/ page with team", "4 hrs"],
    ["6", "High", "Gmail for business", "Trust", "Set up professional email", "2 hrs"],
    ["7", "High", "Missing FAQPage schema", "Technical", "Add FAQs to Rank Math schema", "30 min"],
    ["8", "High", "No GDPR cookie consent", "Legal", "Add cookie banner + privacy policy", "4 hrs"],
    ["9", "High", "Footer copyright 2025", "Content", "Update to 2026", "5 min"],
    ["10", "High", "Empty alt text on logo", "Access", "Alt: \"QuasarAISEO logo\"", "5 min"],
    ["11", "Med.", "Poor image alt text (\"HOME 2\")", "SEO", "Descriptive Dutch alt text (6 images)", "30 min"],
    ["12", "Med.", "Organization/Person combined", "Schema", "Split into separate schemas", "15 min"],
    ["13", "Med.", "AboutPage schema on Home", "Schema", "Change to WebPage type", "10 min"],
    ["14", "Med.", "No Review schema", "SEO/Trust", "Add Review markup for testimonials", "1 hr"],
    ["15", "Med.", "No privacy/terms pages", "Legal", "Create privacy, terms, cookies", "3 hrs"],
    ["16", "Med.", "Stats unsubstantiated", "Trust", "Add sources or methodology", "1 day"],
    ["17", "Med.", "No blog / content marketing", "SEO/AI", "Start blog with 5-8 articles", "Ongoing"],
    ["18", "Low", "Phone format wrong (+06)", "Data", "Fix to +316 33338943", "10 min"],
    ["19", "Low", "/plan-demo/ not in footer", "UX/SEO", "Add footer link", "15 min"],
    ["20", "Low", "No lazy loading", "Perf.", "Enable WP lazy loading", "30 min"],
    ["21", "Low", "\"Get Start\" typo", "Content", "Fix → \"Get Started\"", "10 min"],
    ["22", "Low", "Missing sameAs in schema", "Schema", "Add YouTube/FB/LI URLs", "10 min"],
]

action_wrapped = []
for ri, row in enumerate(action_data):
    wrapped_row = []
    for ci, cell in enumerate(row):
        if ri == 0:
            wrapped_row.append(Paragraph(str(cell), style_cell_white))
        elif ci == 1:
            pri = str(cell)
            if "Crit" in pri: color = RED.hexval()
            elif "High" in pri: color = AMBER.hexval()
            elif "Med" in pri: color = BLUE.hexval()
            else: color = GREEN.hexval()
            wrapped_row.append(Paragraph(f'<font color="{color}"><b>{pri}</b></font>', style_cell_center))
        else:
            wrapped_row.append(Paragraph(str(cell), style_cell))
    action_wrapped.append(wrapped_row)

action_table = Table(action_wrapped, colWidths=[0.7*cm, 1.3*cm, 4.5*cm, 2*cm, 5.5*cm, 1.5*cm], repeatRows=1)
action_table.setStyle(TableStyle([
    ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ("LEFTPADDING", (0, 0), (-1, -1), 3),
    ("RIGHTPADDING", (0, 0), (-1, -1), 3),
    ("TOPPADDING", (0, 0), (-1, -1), 3),
    ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ("GRID", (0, 0), (-1, -1), 0.4, HexColor("#d0d4da")),
    ("BACKGROUND", (0, 0), (-1, 0), TABLE_HEADER),
]))
for i in range(1, len(action_data)):
    if i % 2 == 0:
        action_table.setStyle(TableStyle([("BACKGROUND", (0, i), (-1, i), TABLE_ALT)]))
story.append(action_table)
story.append(PageBreak())

# ═══ 12. CONTENT GAPS ════════════════════════════════════════════════════════
story.append(Paragraph("12. Competitor Content Gaps — Recommended New Pages", style_h1))
story.append(hr())

gaps_data = [
    ["#", "Type", "Title", "Keyword", "Intent", "Pri."],
    ["1", "Blog", "AI SEO: Wat is het en hoe werkt het?", "AI SEO uitleg", "Info", "High"],
    ["2", "Blog", "Google AI Overview optimalisatie gids 2026", "AI Overview optimaliseren", "Info", "High"],
    ["3", "Blog", "SEO in 2026: Waarom traditionele SEO niet meer werkt", "SEO 2026 trends", "Info", "Med."],
    ["4", "Case Study", "Hoe SLS Zonwering 20+ steden veroverde", "AI SEO case study", "Comm.", "High"],
    ["5", "Compare", "QuasarAISEO vs Rank Math vs Yoast", "QuasarAISEO vergelijken", "Comm.", "High"],
    ["6", "FAQ", "Veelgestelde vragen over AI SEO (uitgebreid)", "AI SEO vragen", "Info", "Med."],
    ["7", "Service", "AI SEO voor lokale bedrijven", "lokale AI SEO", "Comm.", "Med."],
    ["8", "About", "Over QuasarAISEO — Team & Missie", "over ons", "Trust", "High"],
]
story.append(make_table(gaps_data, [0.7*cm, 2*cm, 6*cm, 3.5*cm, 1.5*cm, 1*cm]))
story.append(PageBreak())

# ═══ 13. SUMMARY ══════════════════════════════════════════════════════════════
story.append(Paragraph("13. Summary of Critical Findings", style_h1))
story.append(hr())

story.append(Paragraph("Immediate Fixes (Today)", style_h2))
immediate = [
    "Rewrite title tag and meta description (20 → 55 / 22 → 155 chars).",
    "Correct lang=\"en\" to lang=\"nl\" and og:locale to nl_NL.",
    "Remove duplicate \"Kernfuncties\" section from homepage.",
    'Fix "Get Start" typo to "Get Started" on Plan Demo page.',
    "Update footer copyright from 2025 to 2026.",
]
story.append(ListFlowable(
    [ListItem(Paragraph(t, style_body)) for t in immediate],
    bulletType="1", bulletFormat="%s.", leftIndent=20
))

story.append(Paragraph("Short-Term (This Week)", style_h2))
short_term = [
    "Create /about/ page with team bio and company story.",
    "Add FAQPage schema markup (7 existing Q&A pairs).",
    "Fix phone format: +06 → +316 in schema.",
    "Add descriptive alt text to all 7+ images.",
    "Replace Gmail with professional email (info@quasaraiseo.com).",
    "Add /plan-demo/ to footer navigation.",
]
story.append(ListFlowable(
    [ListItem(Paragraph(t, style_body)) for t in short_term],
    bulletType="1", bulletFormat="%s.", leftIndent=20
))

story.append(Paragraph("Medium-Term (This Month)", style_h2))
medium_term = [
    "Add GDPR cookie consent banner + privacy policy + terms.",
    "Split combined Organization/Person schema.",
    "Add Review schema for testimonials.",
    "Add sameAs social links to Organization schema.",
    "Enable lazy loading for images.",
]
story.append(ListFlowable(
    [ListItem(Paragraph(t, style_body)) for t in medium_term],
    bulletType="1", bulletFormat="%s.", leftIndent=20
))

story.append(Paragraph("Long-Term (Next Quarter)", style_h2))
long_term = [
    "Launch blog with 5-8 cornerstone articles about AI SEO.",
    "Create case study pages with verifiable before/after data.",
    "Build comparison pages vs. competitors.",
    "Implement 90-day content freshness schedule.",
]
story.append(ListFlowable(
    [ListItem(Paragraph(t, style_body)) for t in long_term],
    bulletType="1", bulletFormat="%s.", leftIndent=20
))
story.append(PageBreak())

# ═══ 14. APPENDIX ════════════════════════════════════════════════════════════
story.append(Paragraph("14. Appendix — Schema Inventory", style_h1))
story.append(hr())

inv_data = [
    ["#", "Type", "Key Fields", "Issues"],
    ["1", "Org/Person (combined)", "name: QuasarAISEO; email: Gmail; phone: +06; logo: asdasasdfasdf.png", "Combined schema (bad practice); Gmail; vague address; ugly logo filename"],
    ["2", "WebSite", "name: QuasarAISEO; SearchAction", "OK"],
    ["3", "ImageObject", "url: placehold.co/600x400?...", "Broken image fallback in schema"],
    ["4", "AboutPage", "name: HOME - QuasarAISEO; dates: 2025-11-01 / 2026-06-17", "WRONG type (should be WebPage)"],
]
story.append(make_table(inv_data, [0.7*cm, 3.5*cm, 6.5*cm, 4.3*cm]))

story.append(Spacer(1, 0.5 * cm))
story.append(hr())
story.append(Spacer(1, 0.3 * cm))
story.append(Paragraph("Report Metadata", style_h3))
meta_data = [
    ["Field", "Value"],
    ["Report Title", "Website Audit Report — QuasarAISEO"],
    ["URL Audited", "https://www.quasaraiseo.com/"],
    ["Audit Date", "June 22, 2026"],
    ["Platform", "WordPress 7.0 + Elementor 4.1.3 + Elementor Pro 3.32.2"],
    ["Tools Used", "opencode automated audit"],
    ["Pages Analyzed", "Home (full single-page), Plan Demo"],
    ["Overall Score", "40/100 (Grade F)"],
    ["Critical Issues", "4"],
    ["High Priority Issues", "6"],
    ["Medium Priority Issues", "7"],
    ["Low Priority Issues", "5"],
    ["Total Issues Found", "22"],
]
story.append(make_table(meta_data, [5 * cm, 10 * cm]))

story.append(Spacer(1, 1 * cm))
story.append(Paragraph(
    "<b>Disclaimer:</b> This report was generated by an automated audit system. "
    "Some checks (e.g., Core Web Vitals, PageSpeed, mobile rendering, color "
    "contrast) require browser-based tools and were not fully verified. "
    "Recommend running Google PageSpeed Insights and Lighthouse for complete "
    "performance data.", style_small
))

# ─── Build PDF ───────────────────────────────────────────────────────────────
doc = SimpleDocTemplate(
    OUTPUT_PATH, pagesize=A4,
    rightMargin=2*cm, leftMargin=2*cm,
    topMargin=1.8*cm, bottomMargin=1.5*cm,
    title="Website Audit Report — QuasarAISEO",
    author="opencode automated audit",
    subject="Website SEO, E-E-A-T, and AI Citation Readiness Audit",
)
doc.build(story, onFirstPage=header_footer, onLaterPages=header_footer)
print(f"PDF generated: {OUTPUT_PATH}")
print(f"Size: {os.path.getsize(OUTPUT_PATH) / 1024:.1f} KB")
