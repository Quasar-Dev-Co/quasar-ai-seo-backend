"""
Universal SEO Keyword Research Report Generator
================================================
Generates: Excel Spreadsheet (12 tabs) + PowerPoint Presentation (16 slides) + Email

Input:  JSON data file (produced by Claude orchestration layer)
Output: .xlsx + .pptx files, optional email delivery via Gmail API

Usage:
    python generate_report.py --data keyword_data.json --email user@example.com
    python generate_report.py --data keyword_data.json --no-email
    python generate_report.py --data keyword_data.json --output-dir ./output
    python generate_report.py --data keyword_data.json --config config.json
"""

import argparse
import base64
import json
import os
import sys
from datetime import datetime
from email.mime.multipart import MIMEMultipart
from email.mime.base import MIMEBase
from email.mime.text import MIMEText
from email import encoders

# ═══════════════════════════════════════════════════════════════════════════════
#  CONFIGURATION LOADING
# ═══════════════════════════════════════════════════════════════════════════════

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))

def load_config(config_path=None):
    """Load user configuration from config.json."""
    if config_path is None:
        config_path = os.path.join(SCRIPT_DIR, "config.json")
    if not os.path.exists(config_path):
        print(f"  WARNING: Config file not found at {config_path}")
        print("  Using default placeholder values. Copy config.json and fill in your settings.")
        return {
            "email": {
                "recipient": "your-email@example.com",
                "gmail_credentials_path": os.path.join(SCRIPT_DIR, "credentials.json"),
                "gmail_token_path": os.path.join(SCRIPT_DIR, "token.json"),
            },
            "branding": {
                "company_name": "Your Company Name",
                "team_name": "Your SEO Team",
                "footer_text": "Powered by Your Company — SEO Report Generator",
            },
        }
    with open(config_path, "r", encoding="utf-8") as f:
        cfg = json.load(f)
    # Resolve relative paths for credentials
    email_cfg = cfg.get("email", {})
    for key in ("gmail_credentials_path", "gmail_token_path"):
        path = email_cfg.get(key, "")
        if path and not os.path.isabs(path):
            email_cfg[key] = os.path.join(SCRIPT_DIR, path)
    return cfg


# Global config — loaded once at startup, overridable via --config
USER_CONFIG = {}

SCOPES = ["https://www.googleapis.com/auth/gmail.send"]

# ═══════════════════════════════════════════════════════════════════════════════
#  CONSTANTS & INDUSTRY CONFIGURATION
# ═══════════════════════════════════════════════════════════════════════════════

INDUSTRY_CONFIG = {
    "local_service": {
        "tab3_name": "Service Keywords",
        "tab4_name": "Location Keywords",
        "slide8_title": "Location & Neighborhood Opportunity",
        "has_locations": True,
        "category_label": "Service Category",
        "url_pattern": "/services/{slug}/",
        "location_url_pattern": "/locations/{slug}/",
        "industry_label": "Local Service",
    },
    "saas": {
        "tab3_name": "Feature Keywords",
        "tab4_name": "Funnel Analysis",
        "slide8_title": "Funnel Stage Breakdown",
        "has_locations": False,
        "category_label": "Feature / Product Area",
        "url_pattern": "/features/{slug}/",
        "location_url_pattern": None,
        "industry_label": "SaaS",
    },
    "ecommerce": {
        "tab3_name": "Product Keywords",
        "tab4_name": "Category Keywords",
        "slide8_title": "Product Category Analysis",
        "has_locations": False,
        "category_label": "Product Category",
        "url_pattern": "/products/{slug}/",
        "location_url_pattern": None,
        "industry_label": "E-commerce",
    },
    "publisher": {
        "tab3_name": "Topic Keywords",
        "tab4_name": "Content Format Analysis",
        "slide8_title": "Topical Authority Map",
        "has_locations": False,
        "category_label": "Topic Area",
        "url_pattern": "/blog/{slug}/",
        "location_url_pattern": None,
        "industry_label": "Publisher / Blog",
    },
    "agency": {
        "tab3_name": "Service Keywords",
        "tab4_name": "Industry Matrix",
        "slide8_title": "Service x Industry Opportunity",
        "has_locations": True,
        "category_label": "Service Vertical",
        "url_pattern": "/services/{slug}/",
        "location_url_pattern": "/locations/{slug}/",
        "industry_label": "Agency",
    },
}


# ═══════════════════════════════════════════════════════════════════════════════
#  DATA LOADING
# ═══════════════════════════════════════════════════════════════════════════════

def load_data(filepath):
    """Load and validate JSON data file."""
    with open(filepath, "r", encoding="utf-8") as f:
        data = json.load(f)

    required = ["meta", "primary_keywords", "service_keywords", "longtail_keywords",
                 "competitors", "content_strategy", "topic_clusters", "quick_wins",
                 "serp_features", "seasonality", "kpi_summary"]
    for key in required:
        if key not in data:
            raise ValueError(f"Missing required key: {key}")

    meta = data["meta"]
    for key in ["niche", "industry_type", "total_keywords", "total_monthly_volume"]:
        if key not in meta:
            raise ValueError(f"Missing required meta key: {key}")

    if meta["industry_type"] not in INDUSTRY_CONFIG:
        raise ValueError(f"Unknown industry_type: {meta['industry_type']}. Must be one of: {list(INDUSTRY_CONFIG.keys())}")

    # Ensure location_keywords exists (empty for non-local)
    if "location_keywords" not in data:
        data["location_keywords"] = []

    return data


def get_config(data):
    """Get industry-specific configuration."""
    return INDUSTRY_CONFIG[data["meta"]["industry_type"]]


# ═══════════════════════════════════════════════════════════════════════════════
#  EXCEL GENERATION
# ═══════════════════════════════════════════════════════════════════════════════

def generate_excel(data, output_path):
    """Generate comprehensive Excel keyword report with 12 tabs."""
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side, numbers
    from openpyxl.utils import get_column_letter
    from openpyxl.chart import BarChart, PieChart, Reference

    cfg = get_config(data)
    meta = data["meta"]
    branding = USER_CONFIG.get("branding", {})
    company_name = branding.get("company_name", "Your Company")
    wb = Workbook()

    # ─── Color Scheme ─────────────────────────────────────────────────────────
    HEADER_FILL = PatternFill(start_color="1B365D", end_color="1B365D", fill_type="solid")
    HEADER_FONT = Font(name="Calibri", bold=True, color="FFFFFF", size=11)
    TITLE_FONT = Font(name="Calibri", bold=True, size=16, color="1B365D")
    SUBTITLE_FONT = Font(name="Calibri", bold=True, size=12, color="4A90D9")
    CRITICAL_FILL = PatternFill(start_color="FFE0E0", end_color="FFE0E0", fill_type="solid")
    HIGH_FILL = PatternFill(start_color="FFF3E0", end_color="FFF3E0", fill_type="solid")
    MEDIUM_FILL = PatternFill(start_color="E8F5E9", end_color="E8F5E9", fill_type="solid")
    LOW_FILL = PatternFill(start_color="F5F5F5", end_color="F5F5F5", fill_type="solid")
    BORDER = Border(
        left=Side(style="thin", color="D0D0D0"),
        right=Side(style="thin", color="D0D0D0"),
        top=Side(style="thin", color="D0D0D0"),
        bottom=Side(style="thin", color="D0D0D0"),
    )

    PRIORITY_FILLS = {"Critical": CRITICAL_FILL, "High": HIGH_FILL, "Medium": MEDIUM_FILL, "Low": LOW_FILL}

    def style_header(ws, row, cols):
        for c in range(1, cols + 1):
            cell = ws.cell(row=row, column=c)
            cell.fill = HEADER_FILL
            cell.font = HEADER_FONT
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            cell.border = BORDER

    def style_data(ws, start_row, end_row, cols, priority_col=None):
        for r in range(start_row, end_row + 1):
            fill = None
            if priority_col:
                pval = ws.cell(row=r, column=priority_col).value
                fill = PRIORITY_FILLS.get(pval)
            for c in range(1, cols + 1):
                cell = ws.cell(row=r, column=c)
                cell.border = BORDER
                cell.alignment = Alignment(vertical="center", wrap_text=True)
                if fill:
                    cell.fill = fill

    def auto_width(ws, cols, max_w=45):
        for c in range(1, cols + 1):
            max_len = 0
            for row in ws.iter_rows(min_col=c, max_col=c, values_only=False):
                for cell in row:
                    if cell.value:
                        max_len = max(max_len, len(str(cell.value)))
            ws.column_dimensions[get_column_letter(c)].width = min(max_len + 4, max_w)

    def write_table(ws, headers, rows, start_row=1, priority_col=None, tab_color=None):
        if tab_color:
            ws.sheet_properties.tabColor = tab_color
        for i, h in enumerate(headers, 1):
            ws.cell(row=start_row, column=i, value=h)
        style_header(ws, start_row, len(headers))
        for row_idx, row_data in enumerate(rows, start_row + 1):
            for col_idx, val in enumerate(row_data, 1):
                ws.cell(row=row_idx, column=col_idx, value=val)
        if rows:
            style_data(ws, start_row + 1, start_row + len(rows), len(headers), priority_col=priority_col)
        auto_width(ws, len(headers))

    # Build report title
    location_str = f" IN {meta['location'].upper()}" if meta.get("location") else ""
    niche_upper = meta["niche"].upper()
    report_title = f"{cfg['industry_label'].upper()} SEO KEYWORD REPORT — {niche_upper}{location_str}"

    # ─── Tab 1: Executive Summary ────────────────────────────────────────────
    ws1 = wb.active
    ws1.title = "Executive Summary"
    ws1.sheet_properties.tabColor = "1B365D"

    ws1.merge_cells("A1:H1")
    ws1["A1"] = report_title
    ws1["A1"].font = TITLE_FONT
    ws1["A1"].alignment = Alignment(horizontal="center")

    ws1.merge_cells("A2:H2")
    ws1["A2"] = f"Generated: {datetime.now().strftime('%B %d, %Y')} | Prepared by {company_name} SEO"
    ws1["A2"].font = Font(italic=True, color="888888", size=10)
    ws1["A2"].alignment = Alignment(horizontal="center")

    # Data source disclaimer
    if meta.get("data_source") in ("websearch+ai", "ai_estimation"):
        ws1.merge_cells("A3:H3")
        ws1["A3"] = f"Data Source: {meta['data_source'].replace('+', ' + ').title()} — Metrics are estimates based on industry benchmarks"
        ws1["A3"].font = Font(italic=True, color="CC0000", size=9)
        ws1["A3"].alignment = Alignment(horizontal="center")

    kpi = data["kpi_summary"]
    opp = meta.get("top_opportunity", {})
    hcpc = meta.get("highest_cpc", {})

    summary_rows = [
        ("Total Keywords Researched", f"{meta['total_keywords']:,}"),
        ("Total Monthly Search Volume", f"{meta['total_monthly_volume']:,}"),
        ("Average CPC", f"${meta['avg_cpc']:.2f}"),
        (f"{cfg['category_label']}s Covered", f"{kpi['categories_count']} categories"),
        ("Quick Win Opportunities", f"{kpi['quick_win_count']} keywords"),
        ("Content Pieces Planned", f"{kpi['content_pieces_planned']} pieces"),
        ("Top Opportunity Keyword", f"{opp.get('keyword', 'N/A')} — {opp.get('volume', 0):,}/mo"),
        ("Highest CPC Keyword", f"{hcpc.get('keyword', 'N/A')} — ${hcpc.get('cpc', 0):.2f}"),
        ("Competitors Analyzed", f"{meta['competitor_count']}"),
        ("Industry Type", cfg["industry_label"]),
        ("Target Market", meta.get("location", "Global / Online")),
    ]
    if meta.get("market_population"):
        summary_rows.append(("Market Population", f"{meta['market_population']:,}"))
    if meta["has_location_data"]:
        summary_rows.append(("Locations/Areas Covered", f"{meta.get('location_count', 0)}"))
    if kpi.get("estimated_traffic_12mo"):
        summary_rows.append(("Est. Organic Traffic (12mo)", kpi["estimated_traffic_12mo"]))
    if kpi.get("estimated_leads_12mo"):
        summary_rows.append(("Est. Leads/Conversions (12mo)", kpi["estimated_leads_12mo"]))
    if kpi.get("estimated_investment"):
        summary_rows.append(("PPC Equivalent Investment", kpi["estimated_investment"]))

    # Write summary table
    r = 5
    ws1.cell(row=r, column=1, value="METRIC")
    ws1.cell(row=r, column=2, value="VALUE")
    style_header(ws1, r, 2)
    for i, (metric, value) in enumerate(summary_rows):
        ws1.cell(row=r + 1 + i, column=1, value=metric).font = Font(bold=True, size=10)
        ws1.cell(row=r + 1 + i, column=1).border = BORDER
        ws1.cell(row=r + 1 + i, column=2, value=value).border = BORDER

    # Key findings
    findings = kpi.get("key_findings", [])
    if findings:
        findings_start = r + len(summary_rows) + 3
        ws1.cell(row=findings_start, column=1, value="KEY FINDINGS").font = SUBTITLE_FONT
        for i, finding in enumerate(findings):
            ws1.cell(row=findings_start + 1 + i, column=1, value=f"  {i+1}. {finding}")
            ws1.cell(row=findings_start + 1 + i, column=1).font = Font(size=10)

    auto_width(ws1, 2, 80)

    # ─── Tab 2: Primary Keywords ─────────────────────────────────────────────
    ws2 = wb.create_sheet("Primary Keywords")
    headers2 = ["#", "Keyword", "Monthly Volume", "Keyword Difficulty", "CPC ($)",
                 "Traffic Potential", "Search Intent", "Priority", "SERP Features", "Recommended Page"]
    rows2 = []
    for idx, kw in enumerate(data["primary_keywords"], 1):
        serp = ", ".join(kw.get("serp_features", [])) or "—"
        rows2.append([
            idx, kw["keyword"], kw["volume"], kw["kd"], kw["cpc"],
            kw.get("traffic_potential") or "—", kw["intent"], kw["priority"],
            serp, kw.get("recommended_page", "—")
        ])
    write_table(ws2, headers2, rows2, priority_col=8, tab_color="E74C3C")

    # ─── Tab 3: Service/Product/Feature Keywords (industry-adaptive) ─────────
    ws3 = wb.create_sheet(cfg["tab3_name"])
    headers3 = ["#", cfg["category_label"], "Keyword", "Monthly Volume", "KD",
                 "CPC ($)", "Intent", "Priority", "Page URL Suggestion"]
    rows3 = []
    for idx, kw in enumerate(data["service_keywords"], 1):
        rows3.append([
            idx, kw["category"], kw["keyword"], kw["volume"], kw["kd"],
            kw["cpc"], kw["intent"], kw["priority"],
            kw.get("page_url_suggestion", "—")
        ])
    write_table(ws3, headers3, rows3, priority_col=8, tab_color="3498DB")

    # ─── Tab 4: Location Keywords / Funnel Analysis (conditional) ────────────
    ws4 = wb.create_sheet(cfg["tab4_name"])
    if cfg["has_locations"] and data["location_keywords"]:
        headers4 = ["#", "Location / Area", "Keyword", "Monthly Volume", "KD",
                     "CPC ($)", "Intent", "Priority", "Landing Page URL"]
        rows4 = []
        for idx, kw in enumerate(data["location_keywords"], 1):
            rows4.append([
                idx, kw["location"], kw["keyword"], kw["volume"], kw["kd"],
                kw["cpc"], kw["intent"], kw["priority"],
                kw.get("landing_page_url", "—")
            ])
        write_table(ws4, headers4, rows4, priority_col=8, tab_color="27AE60")
    else:
        # Non-local: use service_keywords grouped differently or show funnel/category data
        headers4 = ["#", cfg["tab4_name"] + " Category", "Keyword", "Monthly Volume",
                     "KD", "CPC ($)", "Intent", "Priority"]
        rows4 = []
        seen_cats = {}
        for kw in data["service_keywords"]:
            cat = kw["category"]
            if cat not in seen_cats:
                seen_cats[cat] = 0
            seen_cats[cat] += 1
        idx = 0
        for kw in data["service_keywords"]:
            idx += 1
            rows4.append([
                idx, kw["category"], kw["keyword"], kw["volume"],
                kw["kd"], kw["cpc"], kw["intent"], kw["priority"]
            ])
        write_table(ws4, headers4, rows4, priority_col=8, tab_color="27AE60")

    # ─── Tab 5: Long-Tail & Questions ────────────────────────────────────────
    ws5 = wb.create_sheet("Long-Tail & Questions")
    headers5 = ["#", "Keyword", "Monthly Volume", "KD", "CPC ($)", "Intent",
                 "Priority", "Content Type", "Blog/Page Title Suggestion"]
    rows5 = []
    for idx, kw in enumerate(data["longtail_keywords"], 1):
        rows5.append([
            idx, kw["keyword"], kw["volume"], kw["kd"], kw["cpc"],
            kw["intent"], kw["priority"], kw.get("content_type", "Blog"),
            kw.get("title_suggestion", "—")
        ])
    write_table(ws5, headers5, rows5, priority_col=7, tab_color="9B59B6")

    # ─── Tab 6: Competitor Analysis ──────────────────────────────────────────
    ws6 = wb.create_sheet("Competitor Analysis")
    headers6 = ["#", "Competitor Name", "Domain", "Reviews / Authority",
                 "Rating / DR", "Est. Traffic", "Strengths", "Weaknesses",
                 "Opportunity Gap", "Top Keywords"]
    rows6 = []
    for idx, comp in enumerate(data["competitors"], 1):
        top_kws = ", ".join(comp.get("top_keywords", [])[:5]) or "—"
        rows6.append([
            idx, comp["name"], comp.get("domain", "—"),
            comp.get("reviews") or comp.get("domain_rating") or "—",
            comp.get("rating") or "—",
            f"{comp['estimated_traffic']:,}" if comp.get("estimated_traffic") else "—",
            comp["strengths"], comp["weaknesses"], comp["opportunity"], top_kws
        ])
    write_table(ws6, headers6, rows6, tab_color="F39C12")

    # ─── Tab 7: Content Strategy ─────────────────────────────────────────────
    ws7 = wb.create_sheet("Content Strategy")
    headers7 = ["Priority Phase", "Content Type", "Target Keyword(s)",
                 "Estimated Volume", "Page / URL", "Status"]
    rows7 = []
    for item in data["content_strategy"]:
        rows7.append([
            item["priority_phase"], item["content_type"], item["target_keywords"],
            item["est_volume"], item["page_url"], item.get("status", "To Do")
        ])
    write_table(ws7, headers7, rows7, tab_color="1ABC9C")

    # ─── Tab 8: Topic Clusters ───────────────────────────────────────────────
    ws8 = wb.create_sheet("Topic Clusters")
    headers8 = ["#", "Cluster Name", "Pillar Keyword", "Pillar Volume",
                 "Supporting Keywords", "Total Cluster Volume", "Avg KD",
                 "Page Type", "Content Gap"]
    rows8 = []
    for idx, cl in enumerate(data["topic_clusters"], 1):
        supporting = ", ".join(cl["supporting_keywords"][:8])
        if len(cl["supporting_keywords"]) > 8:
            supporting += f" (+{len(cl['supporting_keywords']) - 8} more)"
        rows8.append([
            idx, cl["cluster_name"], cl["pillar_keyword"],
            cl.get("pillar_volume", "—"), supporting, cl["total_volume"],
            cl["avg_kd"], cl["page_type"], cl.get("content_gap", "—")
        ])
    write_table(ws8, headers8, rows8, tab_color="2C3E50")

    # ─── Tab 9: Quick Wins ───────────────────────────────────────────────────
    ws9 = wb.create_sheet("Quick Wins")
    headers9 = ["#", "Keyword", "Monthly Volume", "KD", "CPC ($)",
                 "Est. Current Position", "Action Required",
                 "Expected Impact", "Target Page"]
    rows9 = []
    for idx, qw in enumerate(data["quick_wins"], 1):
        rows9.append([
            idx, qw["keyword"], qw["volume"], qw["kd"],
            qw.get("cpc", "—"),
            qw.get("current_position_est", "Not ranking"),
            qw["action"], qw["expected_impact"],
            qw.get("target_page", "—")
        ])
    write_table(ws9, headers9, rows9, tab_color="27AE60")

    # ─── Tab 10: SERP Features ───────────────────────────────────────────────
    ws10 = wb.create_sheet("SERP Features")
    headers10 = ["#", "SERP Feature", "Keyword Count", "Example Keywords",
                  "How to Win", "Opportunity Level"]
    rows10 = []
    for idx, sf in enumerate(data["serp_features"], 1):
        examples = ", ".join(sf["example_keywords"][:5])
        rows10.append([
            idx, sf["feature"], sf["keyword_count"], examples,
            sf["how_to_win"], sf["opportunity_level"]
        ])
    write_table(ws10, headers10, rows10, tab_color="8E44AD")

    # ─── Tab 11: Seasonality & Trends ────────────────────────────────────────
    ws11 = wb.create_sheet("Seasonality & Trends")
    headers11 = ["#", "Keyword", "Monthly Volume", "Peak Months", "Low Months",
                  "Trend Direction", "YoY Change"]
    rows11 = []
    for idx, s in enumerate(data["seasonality"], 1):
        rows11.append([
            idx, s["keyword"], s.get("volume", "—"),
            ", ".join(s["peak_months"]), ", ".join(s["low_months"]),
            s["trend_direction"].title(), s.get("yoy_change", "—")
        ])
    write_table(ws11, headers11, rows11, tab_color="D35400")

    # ─── Tab 12: Volume Charts ───────────────────────────────────────────────
    ws12 = wb.create_sheet("Volume Charts")
    ws12.sheet_properties.tabColor = "8E44AD"

    # Aggregate volume by category
    cat_volumes = {}
    for kw in data["service_keywords"]:
        cat = kw["category"]
        cat_volumes[cat] = cat_volumes.get(cat, 0) + kw["volume"]
    sorted_cats = sorted(cat_volumes.items(), key=lambda x: x[1], reverse=True)

    ws12.cell(row=1, column=1, value=cfg["category_label"])
    ws12.cell(row=1, column=2, value="Total Monthly Volume")
    ws12.cell(row=1, column=3, value="# Keywords")
    ws12.cell(row=1, column=4, value="Avg CPC ($)")
    style_header(ws12, 1, 4)

    for i, (cat, vol) in enumerate(sorted_cats, 2):
        cat_kws = [k for k in data["service_keywords"] if k["category"] == cat]
        avg_cpc = sum(k["cpc"] for k in cat_kws) / len(cat_kws) if cat_kws else 0
        ws12.cell(row=i, column=1, value=cat)
        ws12.cell(row=i, column=2, value=vol)
        ws12.cell(row=i, column=3, value=len(cat_kws))
        ws12.cell(row=i, column=4, value=round(avg_cpc, 2))

    if sorted_cats:
        style_data(ws12, 2, len(sorted_cats) + 1, 4)
    auto_width(ws12, 4)

    # Add bar chart
    if sorted_cats:
        chart = BarChart()
        chart.type = "col"
        chart.title = f"Monthly Search Volume by {cfg['category_label']}"
        chart.y_axis.title = "Monthly Searches"
        chart.x_axis.title = cfg["category_label"]
        chart.style = 10
        chart.width = 28
        chart.height = 16
        chart_data = Reference(ws12, min_col=2, min_row=1, max_row=len(sorted_cats) + 1)
        cats_ref = Reference(ws12, min_col=1, min_row=2, max_row=len(sorted_cats) + 1)
        chart.add_data(chart_data, titles_from_data=True)
        chart.set_categories(cats_ref)
        chart.shape = 4
        ws12.add_chart(chart, "F2")

    # Intent distribution data table (starting at column 8)
    intents = {}
    all_kws = data["primary_keywords"] + data["service_keywords"] + data["longtail_keywords"]
    for kw in all_kws:
        intent = kw["intent"].split("/")[0].strip()
        intents[intent] = intents.get(intent, 0) + kw["volume"]
    sorted_intents = sorted(intents.items(), key=lambda x: x[1], reverse=True)

    ws12.cell(row=1, column=8, value="Search Intent")
    ws12.cell(row=1, column=9, value="Total Volume")
    style_header(ws12, 1, 9)
    for c in [8, 9]:
        cell = ws12.cell(row=1, column=c)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = BORDER

    for i, (intent, vol) in enumerate(sorted_intents, 2):
        ws12.cell(row=i, column=8, value=intent).border = BORDER
        ws12.cell(row=i, column=9, value=vol).border = BORDER

    # Add pie chart for intent
    if sorted_intents:
        pie = PieChart()
        pie.title = "Search Volume by Intent Type"
        pie.style = 10
        pie.width = 18
        pie.height = 14
        pie_data = Reference(ws12, min_col=9, min_row=1, max_row=len(sorted_intents) + 1)
        pie_cats = Reference(ws12, min_col=8, min_row=2, max_row=len(sorted_intents) + 1)
        pie.add_data(pie_data, titles_from_data=True)
        pie.set_categories(pie_cats)
        ws12.add_chart(pie, "F20")

    wb.save(output_path)
    print(f"  Excel saved: {output_path}")
    return output_path


# ═══════════════════════════════════════════════════════════════════════════════
#  CHART GENERATION (matplotlib -> PNG)
# ═══════════════════════════════════════════════════════════════════════════════

def generate_charts(data, chart_dir):
    """Generate 8 matplotlib charts as PNGs for the PowerPoint."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    import matplotlib.ticker as ticker

    cfg = get_config(data)
    meta = data["meta"]
    os.makedirs(chart_dir, exist_ok=True)
    chart_paths = {}

    # ─── Chart 1: Volume by Category (horizontal bar) ────────────────────────
    cat_volumes = {}
    for kw in data["service_keywords"]:
        cat = kw["category"]
        cat_volumes[cat] = cat_volumes.get(cat, 0) + kw["volume"]
    sorted_cats = sorted(cat_volumes.items(), key=lambda x: x[1], reverse=True)

    if sorted_cats:
        fig, ax = plt.subplots(figsize=(12, max(6, len(sorted_cats) * 0.5)))
        names = [s[0] for s in sorted_cats]
        vols = [s[1] for s in sorted_cats]
        colors = plt.cm.Blues([(v / max(vols)) * 0.7 + 0.3 for v in vols])
        bars = ax.barh(names[::-1], vols[::-1], color=colors[::-1], edgecolor="white", height=0.6)
        ax.set_xlabel("Monthly Search Volume", fontsize=12, fontweight="bold")
        ax.set_title(f"Search Volume by {cfg['category_label']}", fontsize=14, fontweight="bold", pad=15)
        for bar, vol in zip(bars, vols[::-1]):
            ax.text(bar.get_width() + max(vols) * 0.01, bar.get_y() + bar.get_height() / 2,
                    f"{vol:,}", va="center", fontsize=10)
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        plt.tight_layout()
        chart_paths["category_volume"] = os.path.join(chart_dir, "category_volume.png")
        plt.savefig(chart_paths["category_volume"], dpi=150, bbox_inches="tight")
        plt.close()

    # ─── Chart 2: Top 15 Keywords by Volume ──────────────────────────────────
    all_kws = sorted(data["primary_keywords"] + data["service_keywords"],
                     key=lambda x: x["volume"], reverse=True)[:15]
    if all_kws:
        fig, ax = plt.subplots(figsize=(12, 7))
        kw_names = [k["keyword"][:45] for k in all_kws]
        kw_vols = [k["volume"] for k in all_kws]
        kw_kds = [k["kd"] for k in all_kws]
        bar_cols = ["#E74C3C" if kd > 40 else "#F39C12" if kd > 25 else "#27AE60" for kd in kw_kds]
        bars = ax.barh(kw_names[::-1], kw_vols[::-1], color=bar_cols[::-1], edgecolor="white", height=0.6)
        ax.set_xlabel("Monthly Search Volume", fontsize=12, fontweight="bold")
        ax.set_title("Top 15 Keywords by Search Volume", fontsize=14, fontweight="bold", pad=15)
        for bar, vol in zip(bars, kw_vols[::-1]):
            ax.text(bar.get_width() + max(kw_vols) * 0.01, bar.get_y() + bar.get_height() / 2,
                    f"{vol:,}", va="center", fontsize=9)
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        from matplotlib.patches import Patch
        legend_elements = [
            Patch(facecolor="#27AE60", label="Easy KD (0-25)"),
            Patch(facecolor="#F39C12", label="Medium KD (26-40)"),
            Patch(facecolor="#E74C3C", label="Hard KD (41+)"),
        ]
        ax.legend(handles=legend_elements, loc="lower right", fontsize=9)
        plt.tight_layout()
        chart_paths["top15"] = os.path.join(chart_dir, "top15_keywords.png")
        plt.savefig(chart_paths["top15"], dpi=150, bbox_inches="tight")
        plt.close()

    # ─── Chart 3: KD Distribution (pie) ──────────────────────────────────────
    all_kds = [k["kd"] for k in data["primary_keywords"] + data["service_keywords"] + data["longtail_keywords"]]
    if all_kds:
        buckets = {"Easy (0-20)": 0, "Medium (21-35)": 0, "Hard (36-50)": 0, "Very Hard (51+)": 0}
        for kd in all_kds:
            if kd <= 20: buckets["Easy (0-20)"] += 1
            elif kd <= 35: buckets["Medium (21-35)"] += 1
            elif kd <= 50: buckets["Hard (36-50)"] += 1
            else: buckets["Very Hard (51+)"] += 1

        fig, ax = plt.subplots(figsize=(8, 8))
        pie_colors = ["#27AE60", "#F39C12", "#E74C3C", "#8E44AD"]
        non_zero = {k: v for k, v in buckets.items() if v > 0}
        colors_filtered = [pie_colors[list(buckets.keys()).index(k)] for k in non_zero.keys()]
        wedges, texts, autotexts = ax.pie(
            non_zero.values(), labels=non_zero.keys(), autopct="%1.0f%%",
            colors=colors_filtered, startangle=90, textprops={"fontsize": 12}
        )
        for at in autotexts:
            at.set_fontweight("bold")
            at.set_color("white")
        ax.set_title("Keyword Difficulty Distribution", fontsize=14, fontweight="bold", pad=20)
        plt.tight_layout()
        chart_paths["kd_dist"] = os.path.join(chart_dir, "kd_distribution.png")
        plt.savefig(chart_paths["kd_dist"], dpi=150, bbox_inches="tight")
        plt.close()

    # ─── Chart 4: Intent Breakdown (pie) ─────────────────────────────────────
    intents = {}
    for kw in data["primary_keywords"] + data["service_keywords"] + data["longtail_keywords"]:
        intent = kw["intent"].split("/")[0].strip()
        intents[intent] = intents.get(intent, 0) + kw["volume"]

    if intents:
        sorted_intents = sorted(intents.items(), key=lambda x: x[1], reverse=True)
        intent_colors = {
            "Local": "#1B365D", "Transactional": "#27AE60", "Commercial": "#F39C12",
            "Informational": "#4A90D9", "Urgent": "#E74C3C", "Navigational": "#9B59B6",
        }
        fig, ax = plt.subplots(figsize=(8, 8))
        i_labels = [f"{k}\n({v:,})" for k, v in sorted_intents]
        i_vals = [v for _, v in sorted_intents]
        i_cols = [intent_colors.get(k, "#888888") for k, _ in sorted_intents]
        wedges, texts, autotexts = ax.pie(
            i_vals, labels=i_labels, autopct="%1.0f%%", colors=i_cols,
            startangle=90, textprops={"fontsize": 11}
        )
        for at in autotexts:
            at.set_fontweight("bold")
            at.set_color("white")
        ax.set_title("Search Volume by Intent Type", fontsize=14, fontweight="bold", pad=20)
        plt.tight_layout()
        chart_paths["intent"] = os.path.join(chart_dir, "intent_breakdown.png")
        plt.savefig(chart_paths["intent"], dpi=150, bbox_inches="tight")
        plt.close()

    # ─── Chart 5: CPC by Category ────────────────────────────────────────────
    cat_cpcs = {}
    for kw in data["service_keywords"]:
        cat = kw["category"]
        if cat not in cat_cpcs:
            cat_cpcs[cat] = []
        cat_cpcs[cat].append(kw["cpc"])
    avg_cpcs = {cat: sum(cpcs) / len(cpcs) for cat, cpcs in cat_cpcs.items()}
    sorted_cpcs = sorted(avg_cpcs.items(), key=lambda x: x[1], reverse=True)

    if sorted_cpcs:
        fig, ax = plt.subplots(figsize=(12, max(6, len(sorted_cpcs) * 0.5)))
        svc_names = [s[0] for s in sorted_cpcs]
        cpc_vals = [s[1] for s in sorted_cpcs]
        cpc_colors = ["#E74C3C" if c > 15 else "#F39C12" if c > 10 else "#27AE60" for c in cpc_vals]
        bars = ax.barh(svc_names[::-1], cpc_vals[::-1], color=cpc_colors[::-1], edgecolor="white", height=0.6)
        ax.set_xlabel("Average CPC ($)", fontsize=12, fontweight="bold")
        ax.set_title(f"Average Cost Per Click by {cfg['category_label']}", fontsize=14, fontweight="bold", pad=15)
        for bar, val in zip(bars, cpc_vals[::-1]):
            ax.text(bar.get_width() + max(cpc_vals) * 0.02, bar.get_y() + bar.get_height() / 2,
                    f"${val:.2f}", va="center", fontsize=10)
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        from matplotlib.patches import Patch
        legend_elements = [
            Patch(facecolor="#27AE60", label="< $10"),
            Patch(facecolor="#F39C12", label="$10-15"),
            Patch(facecolor="#E74C3C", label="> $15"),
        ]
        ax.legend(handles=legend_elements, loc="lower right", fontsize=9)
        plt.tight_layout()
        chart_paths["cpc"] = os.path.join(chart_dir, "cpc_by_category.png")
        plt.savefig(chart_paths["cpc"], dpi=150, bbox_inches="tight")
        plt.close()

    # ─── Chart 6: Location / Funnel Opportunity ──────────────────────────────
    if cfg["has_locations"] and data["location_keywords"]:
        loc_volumes = {}
        for kw in data["location_keywords"]:
            loc = kw["location"]
            loc_volumes[loc] = loc_volumes.get(loc, 0) + kw["volume"]
        sorted_locs = sorted(loc_volumes.items(), key=lambda x: x[1], reverse=True)[:15]

        if sorted_locs:
            fig, ax = plt.subplots(figsize=(12, max(6, len(sorted_locs) * 0.5)))
            loc_names = [s[0] for s in sorted_locs]
            loc_vols = [s[1] for s in sorted_locs]
            colors = plt.cm.Greens([(v / max(loc_vols)) * 0.7 + 0.3 for v in loc_vols])
            bars = ax.barh(loc_names[::-1], loc_vols[::-1], color=colors[::-1], edgecolor="white", height=0.6)
            ax.set_xlabel("Monthly Search Volume", fontsize=12, fontweight="bold")
            ax.set_title("Search Volume by Location / Neighborhood", fontsize=14, fontweight="bold", pad=15)
            for bar, vol in zip(bars, loc_vols[::-1]):
                ax.text(bar.get_width() + max(loc_vols) * 0.01, bar.get_y() + bar.get_height() / 2,
                        f"{vol:,}", va="center", fontsize=10)
            ax.spines["top"].set_visible(False)
            ax.spines["right"].set_visible(False)
            plt.tight_layout()
            chart_paths["location"] = os.path.join(chart_dir, "location_opportunity.png")
            plt.savefig(chart_paths["location"], dpi=150, bbox_inches="tight")
            plt.close()
    else:
        # Non-local: category keyword distribution as alternative
        if sorted_cats:
            fig, ax = plt.subplots(figsize=(10, 10))
            cat_names = [s[0] for s in sorted_cats[:10]]
            cat_vols = [s[1] for s in sorted_cats[:10]]
            cat_colors = plt.cm.Set3([i / len(cat_names) for i in range(len(cat_names))])
            wedges, texts, autotexts = ax.pie(
                cat_vols, labels=cat_names, autopct="%1.0f%%",
                colors=cat_colors, startangle=90, textprops={"fontsize": 10}
            )
            for at in autotexts:
                at.set_fontweight("bold")
            ax.set_title(f"{cfg['category_label']} Distribution", fontsize=14, fontweight="bold", pad=20)
            plt.tight_layout()
            chart_paths["location"] = os.path.join(chart_dir, "category_distribution.png")
            plt.savefig(chart_paths["location"], dpi=150, bbox_inches="tight")
            plt.close()

    # ─── Chart 7: Quick Wins Scatter ─────────────────────────────────────────
    qw = data["quick_wins"]
    if qw:
        fig, ax = plt.subplots(figsize=(10, 7))
        qw_vols = [k["volume"] for k in qw]
        qw_kds = [k["kd"] for k in qw]
        qw_cpcs = [k.get("cpc", 5) for k in qw]
        scatter = ax.scatter(qw_kds, qw_vols, s=[c * 15 for c in qw_cpcs],
                            c=qw_kds, cmap="RdYlGn_r", alpha=0.7, edgecolors="white", linewidth=1)
        ax.set_xlabel("Keyword Difficulty", fontsize=12, fontweight="bold")
        ax.set_ylabel("Monthly Volume", fontsize=12, fontweight="bold")
        ax.set_title("Quick Win Opportunities (size = CPC value)", fontsize=14, fontweight="bold", pad=15)
        top5 = sorted(qw, key=lambda x: x["volume"], reverse=True)[:5]
        for k in top5:
            ax.annotate(k["keyword"][:30], (k["kd"], k["volume"]),
                       fontsize=8, ha="left", va="bottom",
                       xytext=(5, 5), textcoords="offset points")
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        plt.colorbar(scatter, label="Keyword Difficulty", shrink=0.8)
        plt.tight_layout()
        chart_paths["quick_wins"] = os.path.join(chart_dir, "quick_wins.png")
        plt.savefig(chart_paths["quick_wins"], dpi=150, bbox_inches="tight")
        plt.close()

    # ─── Chart 8: Priority Distribution (bar) ────────────────────────────────
    all_keywords = (data["primary_keywords"] + data["service_keywords"] +
                    data["longtail_keywords"] + data.get("location_keywords", []))
    priority_counts = {"Critical": 0, "High": 0, "Medium": 0, "Low": 0}
    for kw in all_keywords:
        p = kw.get("priority", "Medium")
        if p in priority_counts:
            priority_counts[p] += 1

    if any(priority_counts.values()):
        fig, ax = plt.subplots(figsize=(8, 5))
        p_names = list(priority_counts.keys())
        p_vals = list(priority_counts.values())
        p_colors = ["#E74C3C", "#F39C12", "#27AE60", "#95A5A6"]
        bars = ax.bar(p_names, p_vals, color=p_colors, edgecolor="white", width=0.6)
        ax.set_ylabel("Number of Keywords", fontsize=12, fontweight="bold")
        ax.set_title("Keyword Priority Distribution", fontsize=14, fontweight="bold", pad=15)
        for bar, val in zip(bars, p_vals):
            ax.text(bar.get_x() + bar.get_width() / 2, bar.get_height() + max(p_vals) * 0.02,
                    str(val), ha="center", fontsize=12, fontweight="bold")
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        plt.tight_layout()
        chart_paths["priority"] = os.path.join(chart_dir, "priority_distribution.png")
        plt.savefig(chart_paths["priority"], dpi=150, bbox_inches="tight")
        plt.close()

    print(f"  Charts saved: {len(chart_paths)} PNGs in {chart_dir}")
    return chart_paths


# ═══════════════════════════════════════════════════════════════════════════════
#  POWERPOINT GENERATION
# ═══════════════════════════════════════════════════════════════════════════════

def generate_pptx(data, chart_paths, output_path):
    """Generate professional 16-slide PowerPoint presentation."""
    from pptx import Presentation
    from pptx.util import Inches, Pt, Emu
    from pptx.dml.color import RGBColor
    from pptx.enum.text import PP_ALIGN, MSO_ANCHOR

    cfg = get_config(data)
    meta = data["meta"]
    branding = USER_CONFIG.get("branding", {})
    company_name = branding.get("company_name", "Your Company")
    footer_text = branding.get("footer_text", "Powered by Your Company — SEO Report Generator")

    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)

    # Colors
    DARK_BLUE = RGBColor(0x1B, 0x36, 0x5D)
    ACCENT_BLUE = RGBColor(0x4A, 0x90, 0xD9)
    WHITE = RGBColor(0xFF, 0xFF, 0xFF)
    DARK_GRAY = RGBColor(0x33, 0x33, 0x33)
    LIGHT_GRAY = RGBColor(0xF5, 0xF5, 0xF5)
    RED = RGBColor(0xE7, 0x4C, 0x3C)
    GREEN = RGBColor(0x27, 0xAE, 0x60)
    ORANGE = RGBColor(0xF3, 0x9C, 0x12)

    def add_bg(slide, color=DARK_BLUE):
        bg = slide.background
        fill = bg.fill
        fill.solid()
        fill.fore_color.rgb = color

    def add_text_box(slide, left, top, width, height, text, font_size=18,
                     bold=False, color=DARK_GRAY, align=PP_ALIGN.LEFT, font_name="Calibri"):
        txBox = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(height))
        tf = txBox.text_frame
        tf.word_wrap = True
        p = tf.paragraphs[0]
        p.text = text
        p.font.size = Pt(font_size)
        p.font.bold = bold
        p.font.color.rgb = color
        p.font.name = font_name
        p.alignment = align
        return txBox

    def add_bullet_list(slide, left, top, width, height, items, font_size=14,
                        color=DARK_GRAY, spacing=1.2):
        txBox = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(height))
        tf = txBox.text_frame
        tf.word_wrap = True
        for i, item in enumerate(items):
            if i == 0:
                p = tf.paragraphs[0]
            else:
                p = tf.add_paragraph()
            p.text = item
            p.font.size = Pt(font_size)
            p.font.color.rgb = color
            p.font.name = "Calibri"
            p.space_after = Pt(font_size * spacing * 0.4)
        return txBox

    def add_chart_image(slide, chart_key, left=0.5, top=1.2, width=12.3, height=5.8):
        path = chart_paths.get(chart_key)
        if path and os.path.exists(path):
            slide.shapes.add_picture(path, Inches(left), Inches(top), Inches(width), Inches(height))
            return True
        return False

    # Build strings
    location_str = f" — {meta.get('location', '')}" if meta.get("location") else ""
    niche_title = meta["niche"].title()
    report_title = f"{cfg['industry_label'].upper()} SEO KEYWORD REPORT"

    # ─── Slide 1: Branded Title ──────────────────────────────────────────────
    slide1 = prs.slides.add_slide(prs.slide_layouts[6])  # Blank
    add_bg(slide1, DARK_BLUE)
    add_text_box(slide1, 1, 1.5, 11.3, 1, report_title,
                 font_size=36, bold=True, color=WHITE, align=PP_ALIGN.CENTER)
    add_text_box(slide1, 1, 2.8, 11.3, 0.8, f"{niche_title}{location_str}",
                 font_size=24, color=ACCENT_BLUE, align=PP_ALIGN.CENTER)
    add_text_box(slide1, 1, 3.8, 11.3, 0.6, "Comprehensive Keyword Research & Strategy",
                 font_size=18, color=WHITE, align=PP_ALIGN.CENTER)
    if meta.get("market_description"):
        add_text_box(slide1, 1, 4.6, 11.3, 0.5, meta["market_description"],
                     font_size=14, color=ACCENT_BLUE, align=PP_ALIGN.CENTER)
    add_text_box(slide1, 1, 6.2, 11.3, 0.5,
                 f"Prepared by {company_name} SEO | {datetime.now().strftime('%B %Y')}",
                 font_size=12, color=WHITE, align=PP_ALIGN.CENTER)

    # ─── Slide 2: Executive Summary KPIs ─────────────────────────────────────
    slide2 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide2, 0.5, 0.3, 12.3, 0.7, "Executive Summary",
                 font_size=28, bold=True, color=DARK_BLUE)

    kpi = data["kpi_summary"]
    kpi_items = [
        ("Total Keywords", f"{meta['total_keywords']:,}"),
        ("Monthly Searches", f"{meta['total_monthly_volume']:,}"),
        (f"{cfg['category_label']}s", f"{kpi['categories_count']}"),
        ("Quick Wins", f"{kpi['quick_win_count']}"),
        ("Content Planned", f"{kpi['content_pieces_planned']}"),
        ("Avg CPC", f"${meta['avg_cpc']:.2f}"),
    ]

    # 3x2 KPI grid
    for i, (label, value) in enumerate(kpi_items):
        col = i % 3
        row = i // 3
        left = 0.8 + col * 4.0
        top = 1.3 + row * 1.6

        shape = slide2.shapes.add_shape(
            1, Inches(left), Inches(top), Inches(3.5), Inches(1.3)
        )
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(0xF8, 0xF9, 0xFA)
        shape.line.fill.background()

        add_text_box(slide2, left + 0.2, top + 0.15, 3.1, 0.5, value,
                     font_size=28, bold=True, color=DARK_BLUE, align=PP_ALIGN.CENTER)
        add_text_box(slide2, left + 0.2, top + 0.75, 3.1, 0.4, label,
                     font_size=13, color=RGBColor(0x66, 0x66, 0x66), align=PP_ALIGN.CENTER)

    # Key findings
    findings = kpi.get("key_findings", [])[:5]
    if findings:
        add_text_box(slide2, 0.8, 4.8, 11.5, 0.5, "Key Findings",
                     font_size=18, bold=True, color=DARK_BLUE)
        add_bullet_list(slide2, 0.8, 5.3, 11.5, 2.0, findings, font_size=13, color=DARK_GRAY)

    # ─── Slide 3: Market Overview ────────────────────────────────────────────
    slide3 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide3, 0.5, 0.3, 12.3, 0.7, "Market Overview",
                 font_size=28, bold=True, color=DARK_BLUE)

    market_items = [
        f"Target Market: {meta.get('location', 'Global / Online')}",
        f"Industry: {cfg['industry_label']} — {niche_title}",
        f"Total Addressable Search Volume: {kpi['total_addressable_volume']:,} monthly searches",
        f"Top Opportunity: \"{meta['top_opportunity']['keyword']}\" ({meta['top_opportunity']['volume']:,}/mo)",
        f"Highest CPC: \"{meta['highest_cpc']['keyword']}\" (${meta['highest_cpc']['cpc']:.2f})",
        f"Competitors Analyzed: {meta['competitor_count']}",
    ]
    if meta.get("market_population"):
        market_items.insert(1, f"Market Population: {meta['market_population']:,}")
    if kpi.get("estimated_traffic_12mo"):
        market_items.append(f"Estimated Organic Traffic (12mo): {kpi['estimated_traffic_12mo']}")
    if kpi.get("estimated_investment"):
        market_items.append(f"PPC Equivalent: {kpi['estimated_investment']}/month")

    add_bullet_list(slide3, 0.8, 1.3, 11.5, 5.5, market_items, font_size=16, color=DARK_GRAY, spacing=1.8)

    # ─── Slide 4: Top 15 Keywords ────────────────────────────────────────────
    slide4 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide4, 0.5, 0.2, 12.3, 0.6, "Top 15 Keywords by Search Volume",
                 font_size=24, bold=True, color=DARK_BLUE)
    add_chart_image(slide4, "top15")

    # ─── Slide 5: Volume by Category ─────────────────────────────────────────
    slide5 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide5, 0.5, 0.2, 12.3, 0.6, f"Search Volume by {cfg['category_label']}",
                 font_size=24, bold=True, color=DARK_BLUE)
    add_chart_image(slide5, "category_volume")

    # ─── Slide 6: CPC Analysis ───────────────────────────────────────────────
    slide6 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide6, 0.5, 0.2, 12.3, 0.6, f"Cost Per Click Analysis by {cfg['category_label']}",
                 font_size=24, bold=True, color=DARK_BLUE)
    add_chart_image(slide6, "cpc")

    # ─── Slide 7: KD + Intent (dual chart) ──────────────────────────────────
    slide7 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide7, 0.5, 0.2, 12.3, 0.6, "Keyword Difficulty & Intent Distribution",
                 font_size=24, bold=True, color=DARK_BLUE)
    kd_path = chart_paths.get("kd_dist")
    intent_path = chart_paths.get("intent")
    if kd_path and os.path.exists(kd_path):
        slide7.shapes.add_picture(kd_path, Inches(0.3), Inches(1.0), Inches(6.2), Inches(6.0))
    if intent_path and os.path.exists(intent_path):
        slide7.shapes.add_picture(intent_path, Inches(6.8), Inches(1.0), Inches(6.2), Inches(6.0))

    # ─── Slide 8: Location/Funnel Opportunity ────────────────────────────────
    slide8 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide8, 0.5, 0.2, 12.3, 0.6, cfg["slide8_title"],
                 font_size=24, bold=True, color=DARK_BLUE)
    add_chart_image(slide8, "location")

    # ─── Slide 9: Competitor Landscape ───────────────────────────────────────
    slide9 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide9, 0.5, 0.2, 12.3, 0.6, "Competitor Landscape",
                 font_size=24, bold=True, color=DARK_BLUE)

    competitors = data["competitors"][:5]
    for i, comp in enumerate(competitors):
        left = 0.5 + (i % 3) * 4.2
        top = 1.2 + (i // 3) * 3.0

        shape = slide9.shapes.add_shape(
            1, Inches(left), Inches(top), Inches(3.8), Inches(2.7)
        )
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(0xF8, 0xF9, 0xFA)
        shape.line.fill.background()

        add_text_box(slide9, left + 0.2, top + 0.1, 3.4, 0.4, comp["name"],
                     font_size=14, bold=True, color=DARK_BLUE)

        info_lines = []
        if comp.get("rating"):
            info_lines.append(f"Rating: {comp['rating']}")
        if comp.get("reviews"):
            info_lines.append(f"Reviews: {comp['reviews']:,}")
        if comp.get("domain_rating"):
            info_lines.append(f"DR: {comp['domain_rating']}")

        add_text_box(slide9, left + 0.2, top + 0.5, 3.4, 0.3,
                     " | ".join(info_lines) if info_lines else "",
                     font_size=10, color=ACCENT_BLUE)
        add_text_box(slide9, left + 0.2, top + 0.9, 3.4, 0.5,
                     f"Strengths: {comp['strengths'][:80]}",
                     font_size=9, color=GREEN)
        add_text_box(slide9, left + 0.2, top + 1.4, 3.4, 0.5,
                     f"Weaknesses: {comp['weaknesses'][:80]}",
                     font_size=9, color=RED)
        add_text_box(slide9, left + 0.2, top + 1.9, 3.4, 0.6,
                     f"Opportunity: {comp['opportunity'][:100]}",
                     font_size=9, color=DARK_GRAY)

    # ─── Slide 10: Topic Clusters ────────────────────────────────────────────
    slide10 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide10, 0.5, 0.2, 12.3, 0.6, "Topic Cluster Strategy",
                 font_size=24, bold=True, color=DARK_BLUE)

    clusters = data["topic_clusters"][:8]
    for i, cl in enumerate(clusters):
        col = i % 4
        row = i // 4
        left = 0.4 + col * 3.2
        top = 1.1 + row * 3.0

        shape = slide10.shapes.add_shape(
            1, Inches(left), Inches(top), Inches(3.0), Inches(2.7)
        )
        shape.fill.solid()
        shape.fill.fore_color.rgb = DARK_BLUE
        shape.line.fill.background()

        add_text_box(slide10, left + 0.15, top + 0.1, 2.7, 0.35, cl["cluster_name"],
                     font_size=12, bold=True, color=WHITE)
        add_text_box(slide10, left + 0.15, top + 0.45, 2.7, 0.3,
                     f"Pillar: {cl['pillar_keyword']}", font_size=9, color=ACCENT_BLUE)
        add_text_box(slide10, left + 0.15, top + 0.8, 2.7, 0.3,
                     f"Volume: {cl['total_volume']:,} | KD: {cl['avg_kd']}",
                     font_size=9, color=WHITE)

        supporting = cl["supporting_keywords"][:4]
        for j, kw in enumerate(supporting):
            add_text_box(slide10, left + 0.15, top + 1.15 + j * 0.3, 2.7, 0.25,
                         f"  {kw[:35]}", font_size=8, color=RGBColor(0xBB, 0xBB, 0xBB))

        remaining = len(cl["supporting_keywords"]) - 4
        if remaining > 0:
            add_text_box(slide10, left + 0.15, top + 2.35, 2.7, 0.25,
                         f"  +{remaining} more keywords", font_size=8, color=ACCENT_BLUE)

    # ─── Slide 11: Quick Wins ────────────────────────────────────────────────
    slide11 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide11, 0.5, 0.2, 12.3, 0.6, "Quick Win Opportunities",
                 font_size=24, bold=True, color=DARK_BLUE)
    add_chart_image(slide11, "quick_wins", top=1.0, height=6.0)

    # ─── Slide 12: SERP Features ─────────────────────────────────────────────
    slide12 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide12, 0.5, 0.2, 12.3, 0.6, "SERP Feature Opportunities",
                 font_size=24, bold=True, color=DARK_BLUE)

    serp = data["serp_features"][:8]
    for i, sf in enumerate(serp):
        col = i % 4
        row = i // 4
        left = 0.4 + col * 3.2
        top = 1.1 + row * 3.0

        opp_color = {"Very High": GREEN, "High": ACCENT_BLUE, "Medium": ORANGE, "Low": RGBColor(0x95, 0xA5, 0xA6)}

        shape = slide12.shapes.add_shape(
            1, Inches(left), Inches(top), Inches(3.0), Inches(2.7)
        )
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(0xF8, 0xF9, 0xFA)
        shape.line.fill.background()

        add_text_box(slide12, left + 0.15, top + 0.1, 2.7, 0.35, sf["feature"],
                     font_size=13, bold=True, color=DARK_BLUE)
        add_text_box(slide12, left + 0.15, top + 0.45, 2.7, 0.3,
                     f"{sf['keyword_count']} keywords | {sf['opportunity_level']}",
                     font_size=10, color=opp_color.get(sf["opportunity_level"], DARK_GRAY))
        add_text_box(slide12, left + 0.15, top + 0.85, 2.7, 0.8,
                     sf["how_to_win"][:150], font_size=9, color=DARK_GRAY)

        examples = sf["example_keywords"][:3]
        for j, ex in enumerate(examples):
            add_text_box(slide12, left + 0.15, top + 1.7 + j * 0.25, 2.7, 0.2,
                         f'  "{ex[:30]}"', font_size=8, color=RGBColor(0x88, 0x88, 0x88))

    # ─── Slide 13: Content Roadmap ───────────────────────────────────────────
    slide13 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide13, 0.5, 0.2, 12.3, 0.6, "Content Strategy Roadmap",
                 font_size=24, bold=True, color=DARK_BLUE)

    phases = {}
    for item in data["content_strategy"]:
        phase = item["priority_phase"]
        if phase not in phases:
            phases[phase] = []
        phases[phase].append(item)

    phase_list = list(phases.items())[:5]
    phase_colors = [
        RGBColor(0xE7, 0x4C, 0x3C), RGBColor(0xF3, 0x9C, 0x12),
        RGBColor(0x27, 0xAE, 0x60), RGBColor(0x4A, 0x90, 0xD9),
        RGBColor(0x9B, 0x59, 0xB6),
    ]

    for i, (phase_name, items) in enumerate(phase_list):
        left = 0.3 + i * 2.55
        color = phase_colors[i] if i < len(phase_colors) else DARK_GRAY

        shape = slide13.shapes.add_shape(
            1, Inches(left), Inches(1.1), Inches(2.4), Inches(0.5)
        )
        shape.fill.solid()
        shape.fill.fore_color.rgb = color
        shape.line.fill.background()
        add_text_box(slide13, left + 0.1, 1.15, 2.2, 0.4, phase_name,
                     font_size=11, bold=True, color=WHITE, align=PP_ALIGN.CENTER)

        for j, item in enumerate(items[:5]):
            add_text_box(slide13, left + 0.1, 1.75 + j * 0.9, 2.2, 0.8,
                         f"{item['content_type']}\n{item['target_keywords'][:40]}\n~{item['est_volume']} vol",
                         font_size=8, color=DARK_GRAY)

    # ─── Slide 14: Implementation Timeline ───────────────────────────────────
    slide14 = prs.slides.add_slide(prs.slide_layouts[6])
    add_text_box(slide14, 0.5, 0.2, 12.3, 0.6, "6-Month Implementation Timeline",
                 font_size=24, bold=True, color=DARK_BLUE)

    months = ["Month 1", "Month 2", "Month 3", "Month 4", "Month 5", "Month 6"]
    milestones = [
        "Foundation\n- Homepage optimization\n- GBP/profile setup\n- Top 5 service pages",
        "Core Pages\n- Remaining service pages\n- Top competitor gaps\n- Technical fixes",
        "Expansion\n- Location pages (top 5)\n- Blog content starts\n- Link building",
        "Content Scale\n- Blog cadence (4/mo)\n- Remaining locations\n- Schema markup",
        "Optimization\n- Refresh underperforming\n- A/B test titles/metas\n- Internal linking",
        "Authority\n- Guest posting\n- Digital PR\n- Advanced schema\n- Performance review",
    ]

    for i, (month, milestone) in enumerate(zip(months, milestones)):
        left = 0.3 + i * 2.15

        shape = slide14.shapes.add_shape(
            1, Inches(left), Inches(1.2), Inches(2.0), Inches(0.5)
        )
        shape.fill.solid()
        shape.fill.fore_color.rgb = DARK_BLUE
        shape.line.fill.background()
        add_text_box(slide14, left + 0.1, 1.25, 1.8, 0.4, month,
                     font_size=12, bold=True, color=WHITE, align=PP_ALIGN.CENTER)

        add_text_box(slide14, left + 0.1, 1.9, 1.8, 4.5, milestone,
                     font_size=9, color=DARK_GRAY)

    # ─── Slide 15: Key Recommendations ───────────────────────────────────────
    slide15 = prs.slides.add_slide(prs.slide_layouts[6])
    add_bg(slide15, DARK_BLUE)
    add_text_box(slide15, 0.5, 0.3, 12.3, 0.7, "Key Recommendations",
                 font_size=28, bold=True, color=WHITE)

    opp = meta["top_opportunity"]
    recommendations = [
        f'1. Target "{opp["keyword"]}" ({opp["volume"]:,}/mo) as primary keyword — optimize homepage and core landing page',
        f"2. Create {kpi['content_pieces_planned']} content pieces following the phased roadmap over 6 months",
        f"3. Prioritize {kpi['quick_win_count']} quick-win keywords (KD < 30) for fastest ranking improvements",
    ]

    if meta["has_location_data"] and meta.get("location_count", 0) > 0:
        recommendations.append(f"4. Build {min(meta['location_count'], 15)} location-specific landing pages with 60%+ unique content")
    else:
        recommendations.append("4. Build topic cluster content around pillar pages for topical authority")

    recommendations.extend([
        "5. Implement schema markup (LocalBusiness/Organization + FAQ) for enhanced SERP visibility",
        "6. Monitor competitor movements monthly and target their ranking gaps",
        "7. Optimize for AI Overviews — structure content with clear answers, statistics, and citations",
        "8. Track rankings weekly and refresh content quarterly based on performance data",
    ])

    add_bullet_list(slide15, 0.8, 1.3, 11.5, 5.5, recommendations,
                    font_size=15, color=WHITE, spacing=1.5)

    # ─── Slide 16: Thank You ─────────────────────────────────────────────────
    slide16 = prs.slides.add_slide(prs.slide_layouts[6])
    add_bg(slide16, DARK_BLUE)
    add_text_box(slide16, 1, 2.0, 11.3, 1, "Thank You",
                 font_size=40, bold=True, color=WHITE, align=PP_ALIGN.CENTER)
    add_text_box(slide16, 1, 3.2, 11.3, 0.7,
                 f"{niche_title}{location_str} — SEO Keyword Research Report",
                 font_size=20, color=ACCENT_BLUE, align=PP_ALIGN.CENTER)
    add_text_box(slide16, 1, 4.2, 11.3, 0.5,
                 f"{meta['total_keywords']:,} Keywords | {meta['total_monthly_volume']:,} Monthly Searches | {kpi['content_pieces_planned']} Content Pieces",
                 font_size=14, color=WHITE, align=PP_ALIGN.CENTER)
    add_text_box(slide16, 1, 5.5, 11.3, 0.5,
                 footer_text,
                 font_size=14, color=RGBColor(0x88, 0x88, 0x88), align=PP_ALIGN.CENTER)
    add_text_box(slide16, 1, 6.2, 11.3, 0.5,
                 datetime.now().strftime("%B %Y"),
                 font_size=12, color=RGBColor(0x66, 0x66, 0x66), align=PP_ALIGN.CENTER)

    prs.save(output_path)
    print(f"  PowerPoint saved: {output_path}")
    return output_path


# ═══════════════════════════════════════════════════════════════════════════════
#  EMAIL SENDING (Gmail API OAuth)
# ═══════════════════════════════════════════════════════════════════════════════

def send_email(xlsx_path, pptx_path, data, recipient):
    """Send report files via Gmail API using existing OAuth credentials."""
    from google.oauth2.credentials import Credentials
    from google.auth.transport.requests import Request
    from googleapiclient.discovery import build

    meta = data["meta"]
    cfg = get_config(data)
    kpi = data["kpi_summary"]
    branding = USER_CONFIG.get("branding", {})
    company_name = branding.get("company_name", "Your Company")
    team_name = branding.get("team_name", "Your SEO Team")
    footer_text = branding.get("footer_text", "Powered by Your Company — SEO Report Generator")

    email_cfg = USER_CONFIG.get("email", {})
    credentials_file = email_cfg.get("gmail_credentials_path", os.path.join(SCRIPT_DIR, "credentials.json"))
    token_file = email_cfg.get("gmail_token_path", os.path.join(SCRIPT_DIR, "token.json"))

    # Authenticate
    creds = None
    if os.path.exists(token_file):
        creds = Credentials.from_authorized_user_file(token_file, SCOPES)
    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            print("  Refreshing expired token...")
            creds.refresh(Request())
            with open(token_file, "w") as f:
                f.write(creds.to_json())
        else:
            raise RuntimeError(
                "No valid Gmail API token. Run the OAuth flow first.\n"
                "  See README.md → 'Gmail API Setup' for instructions."
            )

    service = build("gmail", "v1", credentials=creds)

    # Build email
    location_str = f"{meta.get('location', '')} " if meta.get("location") else ""
    niche_title = meta["niche"].title()
    today = datetime.now().strftime("%B %d, %Y")

    subject = f"{location_str}{niche_title} — Complete SEO Keyword Report | {company_name}"

    opp = meta.get("top_opportunity", {})

    html_body = f"""\
<html>
<body style="font-family: 'Segoe UI', Arial, sans-serif; color: #333; max-width: 700px; margin: 0 auto;">
    <div style="background: #1B365D; padding: 30px; text-align: center; border-radius: 8px 8px 0 0;">
        <h1 style="color: #FFFFFF; margin: 0; font-size: 24px;">{cfg['industry_label']} SEO Keyword Report</h1>
        <p style="color: #4A90D9; margin: 8px 0 0 0; font-size: 16px;">{niche_title}{f' — {meta["location"]}' if meta.get("location") else ''}</p>
    </div>
    <div style="padding: 30px; background: #f9f9f9; border: 1px solid #e0e0e0;">
        <p>Hi there,</p>
        <p>Please find attached your <strong>comprehensive SEO Keyword Research Report</strong> for {niche_title}{f' in {meta["location"]}' if meta.get("location") else ''}.</p>

        <table style="width: 100%; border-collapse: collapse; margin: 20px 0;">
            <tr style="background: #1B365D; color: white;">
                <td style="padding: 10px; font-weight: bold;">Metric</td>
                <td style="padding: 10px; font-weight: bold; text-align: right;">Value</td>
            </tr>
            <tr style="background: white;">
                <td style="padding: 10px; border-bottom: 1px solid #eee;">Total Keywords Researched</td>
                <td style="padding: 10px; border-bottom: 1px solid #eee; text-align: right; font-weight: bold;">{meta['total_keywords']:,}</td>
            </tr>
            <tr style="background: #f5f5f5;">
                <td style="padding: 10px; border-bottom: 1px solid #eee;">Total Monthly Search Volume</td>
                <td style="padding: 10px; border-bottom: 1px solid #eee; text-align: right; font-weight: bold;">{meta['total_monthly_volume']:,}</td>
            </tr>
            <tr style="background: white;">
                <td style="padding: 10px; border-bottom: 1px solid #eee;">{cfg['category_label']}s Covered</td>
                <td style="padding: 10px; border-bottom: 1px solid #eee; text-align: right; font-weight: bold;">{kpi['categories_count']}</td>
            </tr>
            <tr style="background: #f5f5f5;">
                <td style="padding: 10px; border-bottom: 1px solid #eee;">Quick Win Opportunities</td>
                <td style="padding: 10px; border-bottom: 1px solid #eee; text-align: right; font-weight: bold;">{kpi['quick_win_count']}</td>
            </tr>
            <tr style="background: white;">
                <td style="padding: 10px; border-bottom: 1px solid #eee;">Content Pieces Planned</td>
                <td style="padding: 10px; border-bottom: 1px solid #eee; text-align: right; font-weight: bold;">{kpi['content_pieces_planned']}</td>
            </tr>
            <tr style="background: #f5f5f5;">
                <td style="padding: 10px; border-bottom: 1px solid #eee;">Competitors Analyzed</td>
                <td style="padding: 10px; border-bottom: 1px solid #eee; text-align: right; font-weight: bold;">{meta['competitor_count']}</td>
            </tr>
        </table>

        <h3 style="color: #1B365D;">Attached Files:</h3>
        <ul style="line-height: 1.8;">
            <li><strong>Excel Spreadsheet (.xlsx)</strong> — 12-tab keyword database: Executive Summary, Primary Keywords, {cfg['tab3_name']}, {cfg['tab4_name']}, Long-Tail Keywords, Competitor Analysis, Content Strategy, Topic Clusters, Quick Wins, SERP Features, Seasonality, Volume Charts</li>
            <li><strong>PowerPoint Presentation (.pptx)</strong> — 16-slide professional deck with charts, competitor analysis, content roadmap, and implementation timeline</li>
        </ul>

        <div style="background: #E8F5E9; border-left: 4px solid #27AE60; padding: 15px; margin: 20px 0; border-radius: 4px;">
            <strong style="color: #27AE60;">Top Opportunity:</strong> "{opp.get('keyword', 'N/A')}" has {opp.get('volume', 0):,} monthly searches. Ranking #1 could drive significant organic traffic.
        </div>

        <p>Best regards,<br>
        <strong>{team_name}</strong></p>
    </div>
    <div style="background: #1B365D; padding: 15px; text-align: center; border-radius: 0 0 8px 8px;">
        <p style="color: #888; font-size: 12px; margin: 0;">{footer_text} | {today}</p>
    </div>
</body>
</html>
"""

    msg = MIMEMultipart()
    msg["To"] = recipient
    msg["Subject"] = subject
    msg.attach(MIMEText(html_body, "html"))

    # Attach files
    for filepath in [xlsx_path, pptx_path]:
        if filepath and os.path.exists(filepath):
            filename = os.path.basename(filepath)
            with open(filepath, "rb") as f:
                part = MIMEBase("application", "octet-stream")
                part.set_payload(f.read())
            encoders.encode_base64(part)
            part.add_header("Content-Disposition", f"attachment; filename={filename}")
            msg.attach(part)
            print(f"  Attached: {filename}")

    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode("utf-8")
    result = service.users().messages().send(userId="me", body={"raw": raw}).execute()

    print(f"  Email sent to {recipient} (Message ID: {result.get('id', 'N/A')})")
    return result


# ═══════════════════════════════════════════════════════════════════════════════
#  CLI ENTRY POINT
# ═══════════════════════════════════════════════════════════════════════════════

def main():
    global USER_CONFIG

    parser = argparse.ArgumentParser(
        description="Universal SEO Keyword Research Report Generator"
    )
    parser.add_argument("--data", required=True, help="Path to JSON data file")
    parser.add_argument("--email", default=None,
                        help="Recipient email address (overrides config.json)")
    parser.add_argument("--no-email", action="store_true",
                        help="Skip email delivery")
    parser.add_argument("--output-dir", default=None,
                        help="Output directory (defaults to script directory)")
    parser.add_argument("--config", default=None,
                        help="Path to config.json (defaults to ./config.json)")
    args = parser.parse_args()

    # Load configuration
    USER_CONFIG = load_config(args.config)
    email_cfg = USER_CONFIG.get("email", {})
    recipient = args.email or email_cfg.get("recipient", "your-email@example.com")

    # Load data
    print("=" * 60)
    print("  Universal SEO Keyword Research Report Generator")
    print("=" * 60)

    data = load_data(args.data)
    meta = data["meta"]
    cfg = get_config(data)

    print(f"  Niche: {meta['niche']}")
    print(f"  Location: {meta.get('location', 'Global / Online')}")
    print(f"  Industry: {cfg['industry_label']}")
    print(f"  Keywords: {meta['total_keywords']:,}")
    print(f"  Data Source: {meta.get('data_source', 'unknown')}")
    print()

    # Output paths
    output_dir = args.output_dir or SCRIPT_DIR
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    niche_slug = meta["niche"].replace(" ", "_").title()
    location_slug = meta.get("location", "Global").replace(" ", "_").replace(",", "")

    xlsx_name = f"{location_slug}_{niche_slug}_SEO_Keywords_{timestamp}.xlsx"
    pptx_name = f"{location_slug}_{niche_slug}_SEO_Report_{timestamp}.pptx"
    xlsx_path = os.path.join(output_dir, xlsx_name)
    pptx_path = os.path.join(output_dir, pptx_name)
    chart_dir = os.path.join(output_dir, "charts")

    # Generate reports
    print("  [1/4] Generating Excel report...")
    generate_excel(data, xlsx_path)

    print("  [2/4] Generating charts...")
    chart_paths = generate_charts(data, chart_dir)

    print("  [3/4] Generating PowerPoint presentation...")
    generate_pptx(data, chart_paths, pptx_path)

    if not args.no_email:
        print(f"  [4/4] Sending email to {recipient}...")
        try:
            send_email(xlsx_path, pptx_path, data, recipient)
        except Exception as e:
            print(f"  WARNING: Email failed: {e}")
            print("  Reports were generated successfully. Send manually.")
    else:
        print("  [4/4] Email skipped (--no-email)")

    print()
    print("  DONE!")
    print(f"  Excel: {xlsx_path}")
    print(f"  PowerPoint: {pptx_path}")
    print("=" * 60)

    # Output JSON summary for Claude to parse
    result = {
        "status": "success",
        "xlsx_path": xlsx_path,
        "pptx_path": pptx_path,
        "total_keywords": meta["total_keywords"],
        "email_sent": not args.no_email,
        "email_recipient": recipient if not args.no_email else None,
    }
    print(json.dumps(result))


if __name__ == "__main__":
    main()
