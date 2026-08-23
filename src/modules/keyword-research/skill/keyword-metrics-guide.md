<!-- Updated: 2026-03-12 -->
# Keyword Metrics Guide

## Core Metrics

| Metric | Definition | Source | Priority |
|--------|-----------|--------|----------|
| Search Volume | Estimated monthly searches (12-month avg) | Google Ads, Ahrefs, SEMrush | Medium |
| Traffic Potential | Total organic traffic the #1 page gets for all keywords it ranks for | Ahrefs, SEMrush | **High** |
| Keyword Difficulty | Estimated effort to rank in top 10 (0-100) | Varies by tool | High |
| CPC | Average cost-per-click in Google Ads | Google Ads | High (commercial) |
| Click-Through Rate | % of searches resulting in organic clicks | GSC, estimated | High |
| SERP Volatility | How often rankings change for this keyword | SEMrush, Ahrefs | Medium |
| Seasonality | Monthly volume variation pattern | Google Trends | Medium |
| Competition | Number/strength of competing pages | SERP analysis | Medium |

> **Critical**: Traffic Potential is more reliable than raw Search Volume for prioritization.
> A keyword showing 500 volume can have 7,800 TP because the ranking page also ranks for hundreds of related terms.

## Keyword Difficulty Thresholds

| KD Range | Label | What It Takes | Realistic Timeline |
|----------|-------|--------------|-------------------|
| 0-14 | Very Easy | Basic on-page SEO, decent content | 1-3 months |
| 15-29 | Easy | Good content + a few quality backlinks | 2-4 months |
| 30-49 | Medium | Quality content + moderate backlink profile | 4-8 months |
| 50-69 | Hard | Expert content + strong backlinks + domain authority | 6-12 months |
| 70-84 | Very Hard | Outstanding content + many quality backlinks + high authority | 12-24 months |
| 85-100 | Extremely Hard | Top-tier authority domain required, years of investment | 24+ months |

### Tool-Specific KD Caveats
- **Ahrefs KD**: Based primarily on referring domains to top-10 pages. Tends to skew higher.
- **SEMrush KD**: Considers multiple ranking factors. Scores often differ from Ahrefs by 10-20 points.
- **Moz KD**: Uses Page Authority and Domain Authority. Generally more conservative.
- **Rule**: Never compare KD scores across different tools. Pick one tool and stay consistent.

## Search Volume Classification

| Volume Range | Label | Typical Use Case |
|-------------|-------|-----------------|
| 0-10 | Zero / Near-Zero | High-intent long-tail, niche audiences, zero-volume strategy |
| 10-100 | Very Low | Specific intent, ideal for new/small sites |
| 100-1,000 | Low | Targeted terms, achievable for new sites |
| 1,000-10,000 | Medium | Primary targets for most websites |
| 10,000-100,000 | High | Competitive head terms, require strong authority |
| 100,000+ | Very High | Extremely competitive, broad/mixed intent |

### Volume Data Caveats
- Volume is an **estimate** (rounded to buckets, 12-month average)
- Actual search demand can be 2-5x reported volume (tools miss long-tail variations)
- Volume doesn't account for zero-click searches (user gets answer without clicking)
- Seasonal keywords show average — actual peak month may be 3-5x the average

## CPC as Business Value Proxy

| CPC Range | Business Signal | Interpretation |
|-----------|----------------|---------------|
| > $10 | Very High commercial intent | Money keywords — advertisers bid aggressively, high conversion value |
| $5-10 | High commercial intent | Strong revenue potential, competitive space |
| $2-5 | Moderate commercial intent | Good opportunity, balanced effort/reward |
| $1-2 | Low commercial intent | Informational or early-funnel, lower conversion |
| < $1 | Minimal commercial intent | Awareness / top-of-funnel, volume-driven |

> **Note**: CPC fluctuates by season, geography, and competition. Use as a directional signal, not an absolute value. High CPC with low volume often indicates high-value niche keywords worth targeting.

## Zero-Click Risk Assessment

### What Causes Zero Clicks
- **AI Overviews**: Answers the query directly in the SERP
- **Knowledge Panels**: Entity information displayed without click needed
- **Featured Snippets**: Extracted answer shown above results
- **Instant Answers**: Calculators, converters, weather, definitions
- **People Also Ask**: Expandable answers in SERP

### AI Overviews Impact (2025-2026)
- AI Overviews grew 598% in 2025
- Position #1 CTR reduced by **~58%** when AI Overview present
- Brands cited IN the AI Overview earn **35% more clicks** than uncited
- ~50%+ of queries now trigger some form of AI Overview
- Monitor which target keywords have AI Overviews — factor into prioritization

### Zero-Click Risk Scoring
| Risk Level | Indicators | Action |
|-----------|-----------|--------|
| High | AI Overview + featured snippet + knowledge panel | Optimize for AI citation, deprioritize for organic clicks |
| Medium | Featured snippet OR PAA present | Target the snippet, optimize answer format |
| Low | Standard organic results dominate | Standard SEO approach |

## Seasonality Assessment

### How to Identify Seasonal Keywords
1. Check Google Trends for the keyword — look for recurring peaks
2. Compare month-over-month volume data from keyword tools
3. Industry patterns: e-commerce holidays, tax season, back-to-school, weather-dependent services

### Seasonal Planning Rule
- Publish content **2-3 months before** the seasonal peak
- Google needs time to index, crawl, and rank new content
- Update existing seasonal content 1 month before peak

### Common Seasonal Patterns

| Industry | Peak Seasons | Planning Start |
|----------|-------------|---------------|
| E-commerce | Black Friday, Christmas, Valentine's, Prime Day | 2-3 months prior |
| Local Services | Spring (HVAC, landscaping), winter (plumbing, heating) | 2 months prior |
| Travel | Summer booking (Jan-Mar), holiday travel (Sep-Oct) | 3 months prior |
| Finance | Tax season (Jan-Apr), year-end planning (Oct-Nov) | 2 months prior |
| Education | Back-to-school (Jul-Aug), application season (Oct-Jan) | 3 months prior |

## SERP Feature Impact on Organic CTR

| SERP Feature | CTR Impact for #1 | Opportunity Type | How to Win |
|-------------|-------------------|-----------------|-----------|
| AI Overviews | **-58%** | Citation visibility | Structured answers, statistics, clear facts |
| Featured Snippet | **+20-30%** if won | Massive CTR boost | Answer format, tables, lists, 40-60 word definitions |
| People Also Ask | -5 to -15% | Visibility expansion | Question-based headings, concise answers |
| Knowledge Panel | -20 to -40% (navigational) | Brand presence | Entity schema, Wikipedia, Wikidata |
| Shopping Results | -15 to -30% (transactional) | Product visibility | Product schema, Merchant Center |
| Image Pack | -5 to -10% | Visual presence | Optimized alt text, file names, image schema |
| Video Carousel | -5 to -15% | Video visibility | YouTube content, VideoObject schema |
| Local Pack | -15 to -25% (local) | Local dominance | GBP optimization, reviews, local signals |
| Sitelinks | Neutral / positive | Brand authority | Clear site structure, descriptive titles |

## Metric Priority by Industry

| Industry | #1 Metric | #2 Metric | #3 Metric |
|----------|----------|----------|----------|
| Local SEO | Local pack rate | Local volume | GBP impressions |
| E-commerce | CPC | Shopping SERP presence | Conversion rate |
| Blog/Publisher | Traffic Potential | Featured snippet rate | PAA presence |
| SaaS | Trial conversion rate | Competitor overlap | Intent match |
| Agency | Lead quality | Client LTV correlation | Local volume |
