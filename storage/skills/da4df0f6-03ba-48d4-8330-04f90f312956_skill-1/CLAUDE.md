# QuasarAISEO Audit by Team Quasara

## Project Overview

**QuasarAISEO Audit** is the ultimate combined SEO & AI Visibility audit tool by Team Quasara.
It merges two powerful codebases — a comprehensive SEO analysis suite (25 core SEO sub-skills,
18 sub-agents, 50 Python scripts) and a specialized AI visibility plugin (19 AEO/GEO skills) —
into a single unified tool. It follows the Agent Skills open standard and the 3-layer
architecture (directive, orchestration, execution). 44 sub-skills and 18 sub-agents cover
technical SEO, content quality (E-E-A-T), schema markup, image optimization, sitemap
architecture, AI search optimization (GEO/AEO), AI citation tracking, local SEO (GBP,
citations, reviews, map pack), maps intelligence, semantic topic clustering, search
experience optimization (SXO), SEO drift monitoring, e-commerce SEO, and international
SEO with cultural adaptation profiles.

### Optional Live Data Enrichment

- **DataForSEO MCP**: Live SERP data, keyword research, backlinks, AI visibility checks, LLM mention tracking
- **Apify MCP**: Web scraping, SERP scraping, social media data, Google Maps data, Amazon data
- **Google APIs**: PageSpeed Insights, CrUX, Search Console, GA4, Indexing API, Keyword Planner
- **Other MCPs**: Firecrawl, Ahrefs, SE Ranking, Profound, Bing Webmaster, Unlighthouse

## Architecture

```
quasaraiseo-audit/
  CLAUDE.md                          # Project instructions (this file)
  AGENTS.md                          # Multi-platform agent instructions (Cursor, Antigravity)
  .claude-plugin/
    plugin.json                    # Plugin manifest (v1.0.0)
    marketplace.json               # Marketplace catalog for distribution
  commands/
    bootstrap.md                   # One-time AI visibility onboarding interview
  skills/                            # 44 sub-skills (auto-discovered)
    seo/                           # Main orchestrator skill
      SKILL.md                     # Entry point, routing table, core rules
      references/                  # On-demand knowledge files (12 files)
    seo-audit/SKILL.md            # Full site audit with parallel agents
    seo-page/SKILL.md            # Deep single-page analysis
    seo-technical/SKILL.md       # Technical SEO (9 categories)
    seo-content/SKILL.md         # E-E-A-T and content quality
    seo-schema/SKILL.md          # Schema.org markup detection/generation
    seo-sitemap/SKILL.md         # XML sitemap analysis/generation
    seo-images/SKILL.md          # Image optimization analysis
    seo-geo/SKILL.md             # AI search / GEO optimization (comprehensive)
    seo-local/SKILL.md           # Local SEO (GBP, citations, reviews, map pack)
    seo-maps/SKILL.md            # Maps intelligence (geo-grid, GBP audit, reviews, competitors)
    seo-plan/SKILL.md            # Strategic SEO planning
    seo-programmatic/SKILL.md    # Programmatic SEO at scale
    seo-competitor-pages/SKILL.md # Competitor comparison pages
    seo-hreflang/SKILL.md       # International SEO / hreflang
    seo-google/                  # Google SEO APIs
      SKILL.md
      references/                # API reference files (10 files)
    seo-backlinks/SKILL.md      # Backlink profile analysis
    seo-cluster/                 # Semantic topic clustering
      SKILL.md
      references/                # Clustering methodology, architecture, workflow
      templates/                 # cluster-map.html interactive visualization
    seo-sxo/                     # Search Experience Optimization
      SKILL.md
      references/                # Page-type taxonomy, user stories, personas, wireframes
    seo-drift/                   # SEO drift monitoring
      SKILL.md
      references/                # Comparison rules (17 rules, 3 severity levels)
    seo-ecommerce/               # E-commerce SEO
      SKILL.md
      references/                # Marketplace API endpoints
    seo-dataforseo/SKILL.md     # Live SEO data via DataForSEO MCP (extension mirror)
    seo-image-gen/              # AI image generation for SEO assets (extension mirror)
      SKILL.md
      references/                # Image gen reference files (7 files)
    # ── AI Visibility Skills (from ESSHEO integration) ──
    aeo-page-audit/SKILL.md      # Single-page AEO audit (10-criteria scoring)
    geo-readiness-check/SKILL.md # Quick structural GEO pass/fail check
    content-liftability-audit/   # Can AI engines lift answers cleanly?
    entity-signal-audit/         # Audits named entities (brands, locations, services)
    answer-engine-structure-audit/ # Q-and-A structure for AI engines
    javascript-rendering-audit/  # Flags content AI crawlers may miss
    answer-rewriter/             # Rewrites page openers to be AI-liftable
    faq-block-generator/         # Generates FAQ blocks from buyer queries
    citation-magnet-content/     # Suggests content that earns AI citations
    authority-quote-builder/     # Crafts quotable assets for AI citations
    ai-citation-gap-analysis/    # Where competitors get cited and you don't
    buyer-query-harvester/       # Mines questions ICP asks AI engines
    competitor-ai-visibility-scan/ # Scans competitors across AI engines
    brand-mention-monitor/       # Tracks how AI engines describe your brand
    visibility-tracker-prompts/  # Prompt library for manual visibility tracking
    ai-overview-trigger-checker/ # Checks if queries trigger Google AI Overviews
    perplexity-citation-tracker/ # Perplexity-specific citation tracking
    ai-visibility-30-day-plan/   # Synthesis: 30-day AI visibility roadmap
    skill-navigator/             # Meta-skill: recommends the right skill
  agents/                          # 18 subagents (auto-discovered)
    seo-technical.md             # Crawlability, indexability, security
    seo-content.md               # E-E-A-T, readability, thin content
    seo-schema.md                # Structured data validation
    seo-sitemap.md               # Sitemap quality gates
    seo-performance.md           # Core Web Vitals, page speed
    seo-visual.md                # Screenshots, mobile rendering
    seo-geo.md                   # AI crawler access, GEO, citability
    seo-local.md                 # GBP, NAP, citations, reviews, local schema
    seo-maps.md                  # Geo-grid, GBP audit, reviews, competitor radius
    seo-google.md                # Google API analyst (CrUX, GSC, GA4)
    seo-backlinks.md             # Backlink profile analyst (Moz, Bing, CC, verify)
    seo-dataforseo.md            # DataForSEO data analyst
    seo-image-gen.md             # SEO image audit analyst
    seo-cluster.md               # Semantic clustering analysis
    seo-sxo.md                   # Search experience optimization
    seo-drift.md                 # SEO drift monitoring
    seo-ecommerce.md             # E-commerce SEO analysis
  hooks/                           # Quality gate hooks
    hooks.json                   # PostToolUse schema validation
  scripts/                         # Python execution scripts (50 tracked + dev-only helpers)
    google_auth.py               # Credential management (OAuth, SA, API key, 4-tier detection)
    backlinks_auth.py            # Backlink API credential management (Moz, Bing)
    moz_api.py                   # Moz Link Explorer API (DA/PA, spam, domains, anchors)
    bing_webmaster.py            # Bing Webmaster Tools API (links, competitor comparison)
    commoncrawl_graph.py         # Common Crawl web graph parser (PageRank, in-degree)
    verify_backlinks.py          # Backlink existence verification crawler
    pagespeed_check.py           # PSI v5 + CrUX API
    crux_history.py              # CrUX History API (25-week trends)
    gsc_query.py                 # Search Console (queries, pages, sitemaps, sites)
    gsc_inspect.py               # URL Inspection (single + batch)
    indexing_notify.py           # Indexing API v3 (URL_UPDATED/URL_DELETED)
    ga4_report.py                # GA4 organic traffic reports
    google_report.py             # PDF/HTML report generator (WeasyPrint + matplotlib)
    youtube_search.py            # YouTube Data API v3
    nlp_analyze.py               # Cloud Natural Language API
    keyword_planner.py           # Google Ads Keyword Planner
    fetch_page.py                # Page fetcher with UA rotation
    parse_html.py                # HTML parser for SEO elements
    capture_screenshot.py        # Playwright screenshots
    analyze_visual.py            # Visual analysis helper
    drift_baseline.py            # SEO drift baseline capture (SQLite)
    drift_compare.py             # SEO drift comparison engine (17 rules)
    drift_report.py              # SEO drift HTML report generator
    drift_history.py             # SEO drift history query
    dataforseo_costs.py          # DataForSEO cost estimation and budget tracking
    dataforseo_merchant.py       # Google Shopping / Amazon data fetching
    dataforseo_normalize.py      # DataForSEO response normalization utility
    sync_flow.py                 # FLOW prompt library sync (GitHub API, CC BY 4.0 headers, --dry-run, --ref)
    url_safety.py                # Canonical URL/SSRF safety module (validate, DNS-pin, safe fetch)
    render_page.py               # Shared headless renderer (SPA-aware, Playwright)
    lcp_subparts.py              # LCP subparts breakdown via CrUX API
    preload_check.py             # Speculation Rules / bfcache / prerender / preload detector
    agent_ux_check.py            # Agent-friendly page auditor
    content_quality.py           # QRG-aligned content quality detector
    content_humanize.py          # AI-pattern remover (rewrites AI-typical phrasing)
    content_verify.py            # Claim extractor + citation-gap detector
    schema_generate.py           # JSON-LD generators for high-leverage v2 schema types
    schema_ecommerce_validate.py # Product schema validator (merchant-listing requirements)
    iptc_ai_label.py             # IPTC DigitalSourceType audit/injection for AI imagery
    parasite_risk.py             # Parasite-SEO risk scanner
    gbp_deprecation_lint.py      # GBP feature-deprecation linter
    domain_history.py            # Expired-domain heritage check
    seo_updates.py               # Primary-source Google updates query tool
    indexnow_submit.py           # IndexNow submitter
    ucp_check.py                 # UCP (Universal Commerce Protocol) profile auditor
    unlighthouse_run.py          # Unlighthouse CLI wrapper (site-wide Lighthouse)
    validate_backlink_report.py  # Backlink report validation
    portability_check.py         # Cross-platform portability lint for SKILL.md files
    release_sign.py              # SHA-256 manifest generator for release signing
    verify_release.py            # Verify checkout integrity against a release manifest
    mobile_analysis.py           # Mobile rendering analysis (gitignored, dev-only)
  schema/                          # Schema.org JSON-LD templates
  extensions/                      # Optional add-on install helpers
    dataforseo/                  # DataForSEO MCP install scripts
    apify/                       # Apify MCP install scripts (NEW)
    firecrawl/                   # Firecrawl MCP install scripts
    banana/                      # Banana MCP install scripts
  docs/                            # Extended documentation
```

## Commands

### Core SEO Commands

| Command | Purpose |
|---------|---------|
| `/seo audit <url>` | Full site audit with up to 15 parallel subagents |
| `/seo page <url>` | Deep single-page analysis |
| `/seo technical <url>` | Technical SEO audit (9 categories) |
| `/seo content <url>` | E-E-A-T and content quality analysis |
| `/seo content-brief <topic>` | Detailed SEO content brief: keywords, outline, internal links |
| `/seo schema <url>` | Schema.org detection, validation, generation |
| `/seo sitemap <url>` | XML sitemap analysis or generation |
| `/seo images <url or optimize>` | Image SEO: on-page audit, SERP analysis, file optimization |
| `/seo geo <url>` | AI search / Generative Engine Optimization (comprehensive) |
| `/seo plan <type>` | Strategic SEO planning by industry |
| `/seo programmatic` | Programmatic SEO analysis and planning |
| `/seo competitor-pages` | Competitor comparison page generation |
| `/seo local <url>` | Local SEO analysis (GBP, citations, reviews, map pack) |
| `/seo maps [command] [args]` | Maps intelligence (geo-grid, GBP audit, reviews, competitors) |
| `/seo hreflang <url>` | International SEO / hreflang audit |
| `/seo google [command] [url]` | Google SEO APIs (GSC, PageSpeed, CrUX, Indexing, GA4) |
| `/seo backlinks <url>` | Backlink profile analysis (free: Moz, Bing, CC; premium: DataForSEO) |
| `/seo backlinks setup` | Setup instructions for free backlink APIs |
| `/seo backlinks verify <url>` | Verify known backlinks still exist |
| `/seo cluster <seed-keyword>` | SERP-based semantic clustering and content architecture |
| `/seo sxo <url>` | Search Experience Optimization: page-type analysis, personas |
| `/seo drift baseline <url>` | Capture SEO baseline for change monitoring |
| `/seo drift compare <url>` | Compare current state to stored baseline |
| `/seo drift history <url>` | Show drift history over time |
| `/seo ecommerce <url>` | E-commerce SEO: product schema, marketplace intelligence |
| `/seo flow <url>` | Apply the FLOW framework: stage prompts and structured search-and-conversion output |

### AI Visibility Commands (Natural Language)

| Skill | Purpose |
|-------|---------|
| `aeo-page-audit` | Single-page AEO audit with 10-criteria scoring |
| `geo-readiness-check` | Quick structural GEO pass/fail check |
| `content-liftability-audit` | Can AI engines lift answers cleanly from this page? |
| `entity-signal-audit` | Audits named entities (brands, locations, services) |
| `answer-engine-structure-audit` | Checks Q-and-A structure AI engines prefer |
| `javascript-rendering-audit` | Flags content AI crawlers may miss |
| `answer-rewriter` | Rewrites page openers to be AI-liftable |
| `faq-block-generator` | Generates FAQ blocks from buyer queries |
| `citation-magnet-content` | Suggests content that earns AI citations |
| `authority-quote-builder` | Crafts quotable assets for AI citations |
| `ai-citation-gap-analysis` | Where competitors get cited and you don't |
| `buyer-query-harvester` | Mines questions ICP asks AI engines |
| `competitor-ai-visibility-scan` | Scans competitors across AI engines |
| `brand-mention-monitor` | Tracks how AI engines describe your brand |
| `visibility-tracker-prompts` | Prompt library for manual visibility tracking |
| `ai-overview-trigger-checker` | Checks if queries trigger Google AI Overviews |
| `perplexity-citation-tracker` | Perplexity-specific citation tracking |
| `ai-visibility-30-day-plan` | 30-day AI visibility roadmap from audit findings |
| `skill-navigator` | Meta-skill: recommends the right skill for any AI visibility task |

### Onboarding

| Command | Purpose |
|---------|---------|
| `/bootstrap` | One-time AI visibility onboarding interview (generates brand.md, icp.md, competitors.md, queries.md) |

### Extension Commands

| Command | Purpose |
|---------|---------|
| `/seo firecrawl [command] <url>` | Full-site crawling and site mapping (extension) |
| `/seo dataforseo [command]` | Live SEO data via DataForSEO MCP (extension) |
| `/seo apify [command]` | Live web data via Apify MCP (extension) |
| `/seo image-gen [use-case] <desc>` | AI image generation for SEO assets (extension) |

## Development Rules

- Keep SKILL.md files under 500 lines / 5000 tokens
- Reference files should be focused and under 200 lines
- Scripts must have docstrings, CLI interface, and JSON output
- Follow kebab-case naming for all skill directories
- Agents invoked via Agent tool, never via Bash
- Python dependencies install into `~/.claude/skills/seo/.venv/`
- Test with `python3 -m pytest tests/` after changes (if applicable)

## Security Rules

- **Never commit credentials**: `.env`, `client_secret*.json`, `oauth-token.json`, `service_account*.json` are all in `.gitignore`
- **URL validation**: All scripts that accept user URLs must call `validate_url()` from `google_auth.py` before making API calls. This blocks private IPs, loopback, and GCP metadata endpoints (SSRF protection).
- **OAuth tokens**: Never store `client_secret` in the token file. Read it from the client_secret.json file at runtime.
- **No hardcoded paths**: Use `os.path.dirname(os.path.abspath(__file__))` for relative paths, never `/home/username/...`
- **Config location**: `~/.config/quasaraiseo/google-api.json` and `~/.config/quasaraiseo/backlinks-api.json` (user-space, not in repo)

## Report Generation Rules

- **All SEO reports must use `scripts/google_report.py`** as the canonical report generator
- **Dependencies**: `matplotlib>=3.8.0` (charts) + `weasyprint>=61.0` (HTML-to-PDF), both in `requirements.txt`
- **Format**: A4 PDF via WeasyPrint + matplotlib charts at 200 DPI
- **Style**: Clean white title page with navy (#1e3a5f) accent, Times New Roman body font
- **Color palette**: Navy #1e3a5f (headers), dark gold #b8860b (accents), forest green #2d6a4f (pass), warm amber #d4740e (warnings), deep red #c53030 (fail), warm cream #faf9f7 (backgrounds)
- **Structure**: Title page → TOC with scores → Executive Summary → Data sections → Recommendations → Methodology
- **Charts**: 85% width, max-height 120mm, figure captions on every chart, saved to `charts/` at 200 DPI
- **No `page-break-inside: avoid`** on any element (causes white gaps in WeasyPrint)
- **Post-generation review**: `_review_pdf()` runs automatically, checking for empty images, thin sections, duplicates
- **Before presenting any PDF to the user**: verify the review passes (`"status": "PASS"`)
- **Cross-skill enforcement**: After completing ANY analysis command (audit, page, technical, content, schema, geo, local, maps), offer: "Generate a PDF report? Use `/seo google report`"
- **Google logo** appears on title page when using Google API data ("Powered by Google APIs")

## Key Principles

1. **Progressive Disclosure**: Metadata always loaded, instructions on activation, resources on demand
2. **Industry Detection**: Auto-detect SaaS, e-commerce, local, publisher, agency
3. **Parallel Execution**: Full audits spawn up to 15 subagents simultaneously
4. **Extension System**: DataForSEO MCP and Apify MCP for live data, Firecrawl MCP for site crawling, Banana MCP for AI image generation
5. **AI Visibility First**: 19 specialized AEO/GEO skills for ChatGPT, Perplexity, Gemini, Claude, and Google AI Overviews
6. **Unified Reporting**: Combined SEO + AI visibility scoring in a single audit report
