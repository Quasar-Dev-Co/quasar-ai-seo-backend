# Universal SEO Keyword Research Report Generator

A complete system for generating **professional-grade SEO keyword research reports** — a 12-tab Excel spreadsheet and a 16-slide PowerPoint presentation — from any niche, any industry, any location. Optionally emails the reports via Gmail API.

---

## What You Get

### Excel Report (12 Tabs)
| Tab | Contents |
|-----|----------|
| 1. Executive Summary | KPIs, key findings, market overview |
| 2. Primary Keywords | 15-25 high-intent money keywords with volume, KD, CPC, intent, priority |
| 3. Service/Product Keywords | 80-200 keywords organized by category (tab name adapts to industry) |
| 4. Location/Funnel Keywords | Location keywords (local) or funnel analysis (SaaS/e-commerce) |
| 5. Long-Tail & Questions | 40-80 question keywords with content type and title suggestions |
| 6. Competitor Analysis | 5+ competitors with strengths, weaknesses, opportunity gaps |
| 7. Content Strategy | 20-30 piece phased content roadmap |
| 8. Topic Clusters | 8-15 clusters with pillar + supporting keywords |
| 9. Quick Wins | Low-KD, high-volume opportunities you can rank for fast |
| 10. SERP Features | Feature Snippets, PAA, AI Overviews — how to win each |
| 11. Seasonality & Trends | Peak months, trend direction, YoY changes |
| 12. Volume Charts | Embedded bar and pie charts by category and intent |

### PowerPoint Presentation (16 Slides)
| Slide | Contents |
|-------|----------|
| 1 | Branded title slide |
| 2 | Executive summary KPI grid + key findings |
| 3 | Market overview with metrics |
| 4 | Top 15 keywords chart (color-coded by KD) |
| 5 | Search volume by category chart |
| 6 | CPC analysis by category chart |
| 7 | KD distribution + intent breakdown (dual chart) |
| 8 | Location opportunity or category distribution chart |
| 9 | Competitor landscape cards |
| 10 | Topic cluster strategy cards |
| 11 | Quick win scatter plot |
| 12 | SERP feature opportunity cards |
| 13 | Content strategy roadmap (phased timeline) |
| 14 | 6-month implementation timeline |
| 15 | Key recommendations (8 actionable items) |
| 16 | Thank you / summary slide |

### Email Delivery
Both files attached to a professional HTML email with KPI summary table, sent via Gmail API.

---

## Supported Industries

The system auto-adapts tab names, chart labels, slide titles, and clustering models based on industry:

| Industry | `industry_type` | Tab 3 Name | Tab 4 Name | Location Support |
|----------|----------------|------------|------------|-----------------|
| Local Service | `local_service` | Service Keywords | Location Keywords | Yes |
| SaaS | `saas` | Feature Keywords | Funnel Analysis | No |
| E-commerce | `ecommerce` | Product Keywords | Category Keywords | No |
| Blog / Publisher | `publisher` | Topic Keywords | Content Format Analysis | No |
| Agency | `agency` | Service Keywords | Industry Matrix | Yes |

---

## Quick Start (5 minutes)

### 1. Install Python Dependencies

```bash
cd keyword-research-template
pip install -r requirements.txt
```

Requires Python 3.9+.

### 2. Configure Your Settings

Edit `config.json`:

```json
{
  "email": {
    "recipient": "you@yourdomain.com",
    "gmail_credentials_path": "./credentials.json",
    "gmail_token_path": "./token.json"
  },
  "branding": {
    "company_name": "Your Company Name",
    "team_name": "Your SEO Team",
    "footer_text": "Powered by Your Company — SEO Report Generator"
  }
}
```

**Branding fields** appear in the Excel header, PowerPoint title/footer slides, and email signature. Change them to your company name.

### 3. Run with Example Data (No Email)

```bash
python generate_report.py --data example-data/example_keyword_data.json --no-email
```

This generates the Excel and PowerPoint files in the current directory using the included Portland dentist example data. No Gmail setup required.

### 4. Check the Output

Two files appear in the template directory:
- `Portland_OR_Dentist_SEO_Keywords_<timestamp>.xlsx`
- `Portland_OR_Dentist_SEO_Report_<timestamp>.pptx`

Open them to verify everything looks right.

---

## Gmail API Setup (For Email Delivery)

Email delivery is optional. If you just want the Excel + PowerPoint files, use `--no-email` and skip this section.

### Step 1: Create a Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project (or use an existing one)
3. Enable the **Gmail API**: APIs & Services → Library → search "Gmail API" → Enable

### Step 2: Create OAuth Credentials

1. APIs & Services → Credentials → Create Credentials → OAuth Client ID
2. Application type: **Desktop app**
3. Name it anything (e.g., "SEO Report Sender")
4. Download the JSON file → save as `credentials.json` in this folder

### Step 3: First-Time Authorization

Run a quick test to authorize:

```python
from google_auth_oauthlib.flow import InstalledAppFlow
flow = InstalledAppFlow.from_client_secrets_file(
    "credentials.json",
    ["https://www.googleapis.com/auth/gmail.send"]
)
creds = flow.run_local_server(port=0)
with open("token.json", "w") as f:
    f.write(creds.to_json())
print("Authorization complete! token.json created.")
```

Save that as `authorize.py`, run it once (`python authorize.py`), sign in with Google in the browser, and it creates `token.json`. After that, the report generator handles token refresh automatically.

### Step 4: Test Email Delivery

```bash
python generate_report.py --data example-data/example_keyword_data.json --email you@yourdomain.com
```

---

## Full Usage

### Command-Line Arguments

```
python generate_report.py --data <path> [options]

Required:
  --data PATH          Path to the JSON keyword data file

Optional:
  --email ADDRESS      Recipient email (overrides config.json)
  --no-email           Skip email delivery entirely
  --output-dir DIR     Output directory (defaults to script directory)
  --config PATH        Path to config.json (defaults to ./config.json)
```

### Examples

```bash
# Generate reports only (no email)
python generate_report.py --data my_keywords.json --no-email

# Generate + email to a specific address
python generate_report.py --data my_keywords.json --email client@example.com

# Output to a specific directory
python generate_report.py --data my_keywords.json --no-email --output-dir ./output

# Use a different config file
python generate_report.py --data my_keywords.json --config /path/to/my-config.json
```

---

## Using with Claude Code

This system is designed to work with [Claude Code](https://claude.ai/claude-code). The full workflow:

1. **You tell Claude** what niche/location you want to research (e.g., "do keyword research for a dentist in Portland, OR")
2. **Claude researches 500+ keywords** using web search, AI estimation, or DataForSEO MCP tools
3. **Claude assembles the JSON** data file matching the schema
4. **Claude runs the Python script** which generates Excel + PowerPoint + sends the email
5. **You receive** the complete report in your inbox

### How to Set It Up in Claude Code

1. Copy this entire `keyword-research-template/` folder into your Claude Code project
2. Edit `config.json` with your email and branding
3. Place your Gmail `credentials.json` in the folder (if using email)
4. Run `pip install -r requirements.txt`
5. Tell Claude: "I want to do keyword research for [niche] in [location]. Generate the report."

Claude reads the `skills/SKILL.md` file for instructions, performs the research, and runs the generator.

### DataForSEO MCP Integration (Optional)

For **real search volume data** instead of AI estimates, set up the DataForSEO MCP server:

1. Get a DataForSEO API account at [dataforseo.com](https://dataforseo.com)
2. Add the DataForSEO MCP server to your Claude Code configuration
3. Claude will automatically use live data when the MCP tools are available

Without DataForSEO, Claude uses web search + AI estimation as a fallback (still produces accurate, realistic reports).

---

## JSON Data Schema

The report generator takes a single JSON file as input. The schema is defined in `keyword_report_schema.json`.

### Required Top-Level Fields

| Field | Type | Description |
|-------|------|-------------|
| `meta` | object | Niche, location, industry_type, totals, top opportunity, highest CPC |
| `primary_keywords` | array | 15-25 high-intent money keywords |
| `service_keywords` | array | 80-200 keywords organized by service/product/feature category |
| `location_keywords` | array | 80-120 location keywords (empty array for non-local industries) |
| `longtail_keywords` | array | 40-80 long-tail and question keywords |
| `competitors` | array | 5+ competitor profiles |
| `content_strategy` | array | 20-30 content pieces in phased roadmap |
| `topic_clusters` | array | 8-15 topic clusters with pillar + supporting keywords |
| `quick_wins` | array | 15-30 quick win opportunities |
| `serp_features` | array | 8+ SERP feature opportunity types |
| `seasonality` | array | 10-20 keywords with seasonal patterns |
| `kpi_summary` | object | Roll-up KPIs and key findings |

### Keyword Object Structure

Every keyword in `primary_keywords`, `service_keywords`, `location_keywords`, and `longtail_keywords` must have:

```json
{
  "keyword": "dentist portland or",
  "volume": 2400,
  "kd": 38,
  "cpc": 12.50,
  "intent": "Local/Transactional",
  "priority": "Critical"
}
```

Priority must be one of: `"Critical"`, `"High"`, `"Medium"`, `"Low"`.

See `keyword_report_schema.json` for the complete schema with all fields and validation rules.

See `example-data/example_keyword_data.json` for a full 527-keyword example (Portland dentist).

---

## File Structure

```
keyword-research-template/
  README.md                              ← You are here
  config.json                            ← Your email + branding settings
  generate_report.py                     ← The report generator (Excel + PPTX + email)
  requirements.txt                       ← Python dependencies
  keyword_report_schema.json             ← JSON data contract / validation schema
  example-data/
    example_keyword_data.json            ← Full 527-keyword example (Portland dentist)
  skills/
    SKILL.md                             ← Claude Code skill definition (routing + phases)
    AGENT.md                             ← Claude Code agent definition (execution steps)
  references/
    keyword-research-framework.md        ← Methodology, scoring, intent classification
    keyword-metrics-guide.md             ← Metric definitions, KD/volume/CPC thresholds
    keyword-industry-templates.md        ← Industry-specific seeds, modifiers, page types
```

---

## Customization

### Change Branding

Edit `config.json` → `branding` section. These values appear in:
- Excel: header row ("Prepared by {company_name} SEO")
- PowerPoint: title slide, footer slide
- Email: subject line, signature, footer

### Change Color Scheme

In `generate_report.py`, find the color constants near the top of each generator function:
- **Excel**: `HEADER_FILL`, `TITLE_FONT`, priority fills (`CRITICAL_FILL`, etc.)
- **PowerPoint**: `DARK_BLUE`, `ACCENT_BLUE`, `GREEN`, `RED`, `ORANGE`
- **Charts**: matplotlib colors in `generate_charts()`

### Add/Remove Tabs or Slides

Each tab and slide is a self-contained section in the code:
- Excel tabs: search for `# ─── Tab N:` comments in `generate_excel()`
- PowerPoint slides: search for `# ─── Slide N:` comments in `generate_pptx()`

### Create Your Own Data

You can create keyword data JSON files manually or with any tool — the generator doesn't care where the data comes from. Just match the schema in `keyword_report_schema.json`.

---

## Troubleshooting

### "No valid Gmail API token"
Run the authorization flow (see Gmail API Setup → Step 3 above). If you previously authorized and it expired, delete `token.json` and re-run authorization.

### "Missing required key: X"
Your JSON data file is missing a required section. Check it against `keyword_report_schema.json`. All 11 top-level fields are required.

### "Unknown industry_type"
The `meta.industry_type` must be exactly one of: `local_service`, `saas`, `ecommerce`, `publisher`, `agency`.

### Charts Not Appearing in PowerPoint
Matplotlib generates PNG chart images in a `charts/` subfolder. If the folder doesn't exist or has permission issues, the slides will be empty but the rest of the report still works.

### Email Sent But Not Received
Check spam/junk folder. Gmail API emails sometimes trigger spam filters on first send. Also verify the recipient address in your `config.json` or `--email` argument.

### Reports Look Good But Want Different Styling
See the Customization section above. All colors, fonts, and layouts are defined as constants at the top of each generator function.

---

## License

This system is provided as-is for SEO professionals and agencies. Use it freely for client work, internal reporting, or as a foundation for your own tools.
