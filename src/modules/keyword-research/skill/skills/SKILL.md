---
name: seo-keywords
description: >
  Comprehensive keyword research, clustering, gap analysis, cannibalization
  detection, trend analysis, and content mapping. Industry-aware workflows for
  local SEO, e-commerce, SaaS, blog/publisher, and agency sites. Covers seed
  discovery, intent classification, SERP feature analysis, prioritization scoring,
  competitive gap analysis, and AI search keyword optimization.
  Use when user says "keyword research", "keywords", "keyword gap", "keyword
  clustering", "keyword cannibalization", "keyword trends", "keyword mapping",
  "seed keywords", "search volume", "keyword difficulty", or "keyword strategy".
---

# Keyword Research & Strategy

Comprehensive end-to-end keyword research with industry-aware workflows.
Auto-detects business type and applies specialized seed sources, modifier tables,
clustering models, and page-type mapping for each industry.

## Sub-Commands

| Command | What it does |
|---------|-------------|
| `/seo keywords <seed>` | Full keyword research from seed terms (auto-detects industry) |
| `/seo keywords gap <domain1> <domain2>` | Competitive keyword gap analysis |
| `/seo keywords cluster <keywords>` | Cluster keywords into topic groups |
| `/seo keywords cannibalization <domain>` | Find keyword cannibalization issues |
| `/seo keywords trends <keyword>` | Seasonality and trend analysis |
| `/seo keywords map <domain>` | Map keywords to existing pages |
| `/seo keywords report <query>` | Generate full XLSX + PPTX keyword report with email delivery |

## Reference Files

Load on-demand as needed:
- `references/keyword-research-framework.md` — Methodology, scoring formulas, intent classification
- `references/keyword-metrics-guide.md` — Metric definitions, KD/volume/CPC thresholds
- `references/keyword-industry-templates.md` — Industry-specific seed sources, modifiers, page types

## Step 0: Industry Detection

Auto-detect business type before starting research. Reuse orchestrator signals:
- **Local Service**: phone, address, service area, GBP, "serving [city]"
- **E-commerce**: /products, /collections, /cart, product schema, "add to cart"
- **Blog/Publisher**: /blog, /articles, article schema, author pages, dates
- **SaaS**: /pricing, /features, /integrations, /docs, "free trial"
- **Agency**: /case-studies, /portfolio, /industries, client logos
- **General/Other**: none of the above — use standard workflow

Load the matching industry template from `references/keyword-industry-templates.md`.

## Phase 1: Discovery & Seed Generation

### Universal Sources
- Google Search Console: existing impressions, clicks, CTR, position data
- Competitor top pages: extract ranking keywords from top 20 pages
- Google Autocomplete: seed + alphabet (a-z), seed + numbers (0-9)
- People Also Ask: recursive PAA mining (3 levels deep)
- Related Searches: bottom-of-SERP related queries
- Reddit / Quora / Forums: real language customers use
- YouTube suggestions: video keyword variations
- Customer data: support tickets, sales call transcripts, chat logs

### Industry-Specific Seeds

Read `references/keyword-industry-templates.md` for full templates. Summary:

| Industry | Primary Seed Sources | Seed Formulas |
|----------|---------------------|---------------|
| Local SEO | GBP data, local directories, competitor GMB | `[service] in [city]`, `[service] near me` |
| E-commerce | Product catalog, Amazon/eBay, shopping SERPs | `[product]`, `buy [product]`, `best [category]` |
| Blog/Publisher | Reddit, Quora, PAA, trending topics | `how to [topic]`, `what is [topic]`, `best [topic]` |
| SaaS | G2/Capterra, competitor features, support tickets | `[feature] software`, `[product] vs [competitor]` |
| Agency | Client industries, service verticals, directories | `[service] agency`, `[service] for [industry]` |

## Phase 2: Keyword Expansion

### Question Modifiers
who, what, where, when, why, how, can, does, is, should, will, which

### Commercial Modifiers
best, top, review, comparison, vs, alternative, recommended, rated

### Transactional Modifiers
buy, order, purchase, price, cheap, affordable, discount, deal, coupon, free shipping, sale, wholesale

### Local Modifiers
near me, [city], [neighborhood], [zip], [county], near [landmark], emergency, 24/7, open now

### Expansion Rules
- Generate question variants for every seed (6W: who/what/where/when/why/how)
- Apply industry-specific modifier table from templates
- Identify parent topics: one parent topic can have 100s of keyword variations
- **Traffic Potential > raw Search Volume**: always prefer TP for prioritization
- Include semantic variations and synonyms
- Mine PAA questions recursively (each answer generates new questions)

## Phase 3: Search Intent Classification

| Intent | Modifiers | SERP Signals | Content Format |
|--------|-----------|-------------|----------------|
| Informational | how, what, why, guide, tutorial, explained | Blog posts, wikis, videos, PAA | Guides, tutorials, explainers |
| Navigational | [brand], login, pricing page, download | Brand site dominates top 3 | Brand pages |
| Commercial | best, top, vs, review, comparison, alternative | Review sites, comparisons, listicles | Comparisons, reviews, roundups |
| Transactional | buy, price, discount, order, deal, near me | Product pages, shopping results, local pack | Product/service/location pages |

### SERP-Based Intent Verification
Do not guess intent from the keyword alone. Check the actual SERP:
1. What **content type** ranks? (blog, product, category, landing page)
2. What **content format** ranks? (guide, listicle, comparison, tool)
3. What **content angle** ranks? (beginner, expert, budget, premium)
4. Is intent **mixed**? (multiple content types = mixed intent)

## Phase 4: Metrics Collection

Read `references/keyword-metrics-guide.md` for full thresholds.

| Metric | What It Tells You | Priority |
|--------|-------------------|----------|
| Search Volume | Monthly average demand | Medium (often misleading) |
| Traffic Potential | Total traffic the ranking page gets | **High** (most reliable) |
| Keyword Difficulty | How hard to rank (0-100) | High |
| CPC | Commercial value proxy | High for e-com/SaaS |
| Click-Through Rate | Zero-click risk assessment | High (AI Overviews era) |
| SERP Volatility | Ranking stability | Medium |
| Trends / Seasonality | Demand patterns over time | Medium |

### Zero-Click Risk Assessment
- AI Overviews reduce position #1 CTR by ~58% when present
- Keywords with knowledge panels, calculators, instant answers = high zero-click risk
- Factor zero-click risk into prioritization (lower priority for high zero-click keywords)

## Phase 5: Keyword Clustering

### SERP Overlap Method (Gold Standard)
1. For each keyword pair, compare top 10 SERP results
2. If 40-50%+ URLs overlap → same cluster (same page can target both)
3. Group all overlapping keywords into one cluster
4. Assign one primary keyword per cluster (highest TP)

### Cluster Hierarchy
```
Pillar Topic (broad, high-volume)
  └── Cluster 1 (subtopic group)
       └── Supporting Keywords (long-tail variations)
  └── Cluster 2
       └── Supporting Keywords
```

### Industry-Specific Cluster Models
| Industry | Model | Example |
|----------|-------|---------|
| Local SEO | Service x Location matrix | "plumbing" x "Chicago, Naperville, Evanston" |
| E-commerce | Product taxonomy tree | Category > Subcategory > Product > Variants |
| Blog/Publisher | Hub-and-spoke topic clusters | Pillar: "SEO" > Clusters: technical, content, links |
| SaaS | Feature x Use Case x Integration | "CRM" x "sales teams" x "Salesforce integration" |
| Agency | Service x Industry x Location cube | "SEO" x "healthcare" x "New York" |

### Rule: One Page Per Cluster
Never target the same cluster with multiple pages. This causes cannibalization.

## Phase 6: Prioritization & Scoring

### Weighted Priority Score
```
Priority = (Business Value x 0.40) + (Ranking Feasibility x 0.35) + (Traffic Potential x 0.25)
```

Read `references/keyword-research-framework.md` for detailed scoring scales.

### Quick Wins (Do First)
- Volume > 500 AND KD < 30 AND existing page already ranks positions 5-20
- These can move to page 1 with on-page optimization alone

### Effort-Impact Matrix

| Quadrant | Criteria | Action |
|----------|----------|--------|
| Quick Wins | High impact + low effort | Optimize existing pages immediately |
| Strategic | High impact + high effort | Create new content, invest in links |
| Fill-Ins | Low impact + low effort | Batch optimize during content sprints |
| Deprioritize | Low impact + high effort | Backlog or skip entirely |

## Phase 7: Competitive Gap Analysis

For `/seo keywords gap`:

1. **Keyword gap**: Keywords competitors rank for that you don't
2. **Content gap**: Topics competitors cover that you haven't addressed
3. **Share of Voice**: Your visibility vs competitors across all target keywords
4. **Competitor overlap matrix**: Which keywords you share vs which are unique
5. **Topic Share**: % of topic's total traffic each competitor captures

### Gap Prioritization
Prioritize gaps where: competitor KD is achievable + high business value + you have relevant existing content or authority to create.

## Phase 8: Content Mapping

For `/seo keywords map`:

### Mapping Rules
1. Check if an existing page already targets the cluster → optimize it
2. If no existing page → flag for new content creation
3. Map each cluster to a **page type** based on industry:

| Industry | Page Types |
|----------|-----------|
| Local SEO | Service pages, location pages (30/50 limits), area pages, review pages |
| E-commerce | Product pages, category pages, collection pages, buying guides, comparison pages |
| Blog/Publisher | Pillar pages, cluster articles, supporting content, resource pages, glossary |
| SaaS | Feature pages, use case pages, integration pages, comparison pages, docs |
| Agency | Service pages, industry pages, location pages, case study pages |

### Cannibalization Detection

For `/seo keywords cannibalization`:

1. Multiple pages from same domain ranking for identical keyword
2. Pages splitting clicks (both rank positions 5-15 instead of one at #1)
3. URL overlap in Search Console (same keyword drives impressions to 2+ URLs)
4. Semantic overlap: pages targeting nearly identical topics

**Resolution**: Merge, redirect, differentiate, or noindex the weaker page.

## Phase 9: SERP Feature Analysis

| Feature | Opportunity | How to Win |
|---------|-------------|-----------|
| Featured Snippet | +20-30% CTR if won | Answer format, tables, lists, definitions |
| People Also Ask | Visibility boost | Question-based H2/H3 headings, concise answers |
| AI Overviews | Citation visibility | Structured content, statistics, clear answers |
| Knowledge Panel | Brand presence | Entity schema, Wikipedia, Wikidata |
| Local Pack | Local visibility | GBP optimization, reviews, local signals |
| Shopping Results | Product visibility | Product schema, Google Merchant Center |
| Image Pack | Visual presence | Alt text, file names, image schema |
| Video Carousel | Video presence | YouTube, VideoObject schema |
| Sitelinks | Navigation | Clear site structure, descriptive page titles |

## Phase 10: GEO / AI Search Keywords

- Identify keywords where AI Overviews currently appear
- Flag conversational/question keywords optimized for AI search
- Assess citability: can your content be extracted as a clear answer?
- Brand mention keywords: queries where your brand should appear in AI answers
- Track AI visibility across Google AI Overviews, ChatGPT, Perplexity

## Output

### Keyword Research Score: XX/100

### Industry Type Detected: [type]

### Master Keyword List
| Keyword | Vol | KD | TP | CPC | Intent | Cluster | Priority | Page Type | Mapped URL | SERP Features |
|---------|-----|----|----|-----|--------|---------|----------|-----------|------------|---------------|

### Priority Matrix
| Quadrant | Keywords | Action |
|----------|----------|--------|
| Quick Wins (High Impact, Low Effort) | ... | Optimize existing pages |
| Strategic (High Impact, High Effort) | ... | Create new content |
| Fill-Ins (Low Impact, Low Effort) | ... | Batch optimization |
| Deprioritize (Low Impact, High Effort) | ... | Backlog |

### Page Type Keyword Distribution
| Page Type | Keyword Count | Total Volume | Avg KD | Top Keywords |
|-----------|--------------|-------------|--------|-------------|

### Topic Cluster Map
### Competitive Gap Report (if gap command used)
### Content Calendar Recommendations
### SERP Feature Opportunities

### Output Files
- `KEYWORD-RESEARCH.md` — Complete keyword research report
- `KEYWORD-GAP.md` — Competitive gap analysis
- `KEYWORD-CLUSTERS.md` — Topic cluster map
- `KEYWORD-MAP.md` — Content mapping with URL assignments
- `CONTENT-CALENDAR.md` — Content calendar from keyword data

## DataForSEO Integration (Optional)

If DataForSEO MCP tools are available:
- `kw_data_google_ads_search_volume` — Real search volume data
- `dataforseo_labs_bulk_keyword_difficulty` — Difficulty scores
- `dataforseo_labs_search_intent` — Intent classification
- `dataforseo_labs_google_keyword_suggestions` — Keyword expansion
- `dataforseo_labs_google_related_keywords` — Semantic variations
- `dataforseo_labs_google_keyword_ideas` — Discovery
- `dataforseo_labs_google_competitors_domain` — Competitive analysis
- `dataforseo_labs_google_domain_intersection` — Keyword gap (2-20 domains)
- `serp_google_organic_advanced` — SERP feature detection
- `dataforseo_labs_google_bulk_traffic_estimation` — Traffic estimation
- `business_data_business_listings_search` — Local business data

## Report Generation Mode (`/seo keywords report`)

When the user requests a keyword report — either explicitly (`/seo keywords report`) or
implicitly ("I want to rank [niche] in [location]", "keyword research for [niche]",
"do keyword research and send me the report") — execute this full pipeline.

### Step 1: Parse User Input

Extract from natural language:
- **niche**: The business type or topic (e.g., "dentist", "CRM software", "running shoes")
- **location**: Target geographic area, or null for non-local (e.g., "New York, NY")
- **industry_type**: One of: `local_service`, `saas`, `ecommerce`, `publisher`, `agency`
- **business_name**: Optional specific business name

Detection rules:
- If location is mentioned → likely `local_service` or `agency`
- If "software", "app", "tool", "platform" → `saas`
- If "shop", "store", "buy", "products" → `ecommerce`
- If "blog", "magazine", "news", "content" → `publisher`
- If "agency", "firm", "consultancy" → `agency`

### Step 2: Research Keywords (500+ minimum)

Follow Phases 1-10 above. Use DataForSEO if available, WebSearch + AI estimation as fallback.
Collect into these categories with minimum counts:

| Category | Field | Min Count |
|----------|-------|-----------|
| High-intent money keywords | `primary_keywords` | 15 |
| Service/product/feature keywords by category | `service_keywords` | 80 |
| Location/neighborhood keywords (local only) | `location_keywords` | 80 (or 0 if non-local) |
| Long-tail and question keywords | `longtail_keywords` | 40 |
| Competitor profiles | `competitors` | 5 |
| Content strategy pieces | `content_strategy` | 20 |
| Topic clusters | `topic_clusters` | 8 |
| Quick win opportunities | `quick_wins` | 15 |
| SERP feature opportunities | `serp_features` | 8 |
| Seasonal/trend keywords | `seasonality` | 10 |

Each keyword object must include: `keyword`, `volume`, `kd`, `cpc`, `intent`, `priority`.

#### Volume & Metric Estimation (When No DataForSEO)

When live data is unavailable, use **realistic AI estimation** based on:
- Population scaling: NYC (8.3M) gets ~4-5x Jacksonville (985K) volumes
- Industry CPC ranges from `references/keyword-metrics-guide.md`
- KD estimation: major metros = higher KD, smaller markets = lower
- Intent from modifier tables in `references/keyword-research-framework.md`
- Load `references/keyword-industry-templates.md` for industry-specific seeds and modifiers

Use WebSearch to find published keyword data for the niche to calibrate estimates.

### Step 3: Assemble JSON Payload

Build the standardized JSON matching `keyword_report_schema.json`.
Write to: `example-data/keyword_data_<YYYYMMDD_HHMMSS>.json`

The JSON must include:
- `meta`: niche, location, industry_type, totals, top_opportunity, highest_cpc
- `primary_keywords`: array of keyword objects
- `service_keywords`: array with `category` field
- `location_keywords`: array with `location` field (empty if non-local)
- `longtail_keywords`: array with `content_type` and `title_suggestion`
- `competitors`: array with strengths/weaknesses/opportunity
- `content_strategy`: 6-month phased roadmap
- `topic_clusters`: pillar + supporting keywords
- `quick_wins`: low KD + decent volume subset
- `serp_features`: feature types with how-to-win
- `seasonality`: peak/low months, trend direction
- `kpi_summary`: roll-up metrics + key_findings (5-8 bullet points)

### Step 4: Generate Reports + Email

Run the Python report generator:
```bash
python generate_report.py --data example-data/keyword_data_<timestamp>.json --email YOUR_EMAIL
```

The script generates:
- **Excel (.xlsx)**: 12 tabs with color-coded data, charts, priority fills
- **PowerPoint (.pptx)**: 16 slides with branded charts, competitor cards, roadmap
- **Email**: Sends both files to the recipient via Gmail API

If `--no-email` is passed, skip email delivery.

### Step 5: Confirm to User

Report back:
- Total keywords researched
- Files generated (Excel + PowerPoint)
- Email delivery status
- Top 3 key findings from the research
