<!-- Updated: 2026-03-12 -->
# Keyword Research Framework

## Discovery Sources

| Source | What to Extract | Best For |
|--------|----------------|----------|
| Google Search Console | Impressions, clicks, CTR, avg position | Finding existing opportunities |
| Competitor Top Pages | Ranking keywords, traffic estimates | Seed generation |
| Google Autocomplete | Long-tail variations, question queries | Expansion |
| People Also Ask | Question keywords (mine 3 levels deep) | Content ideas |
| Related Searches | Semantic variations, lateral topics | Clustering |
| Reddit / Quora | Real customer language, pain points | Seed discovery |
| YouTube Suggestions | Video keyword variations | Multi-format content |
| Customer Data | Support tickets, sales calls, chat logs | High-intent seeds |
| Amazon / Marketplace | Product-specific keywords, buyer language | E-commerce seeds |
| Google Business Profile | Local search queries, discovery terms | Local SEO seeds |

## Expansion Techniques

### Question Modifiers
Apply to every seed: who, what, where, when, why, how, can, does, is, should, will, which

### Commercial Modifiers
best, top, review, comparison, vs, alternative, recommended, rated, cheapest, fastest

### Transactional Modifiers
buy, order, purchase, price, cost, cheap, affordable, discount, deal, coupon, free shipping, sale, wholesale, bulk

### Local Modifiers
near me, [city], [neighborhood], [zip], [county], near [landmark], emergency, 24/7, open now, same day

### Alphabet Soup Method
Append each letter a-z and digit 0-9 after the seed in Google Autocomplete.
Example: "seo a" → "seo audit", "seo b" → "seo backlinks", etc.

### Parent Topic Concept
One parent topic can have 100s of keyword variations that all rank on the same page.
Always check: does the #1 result for keyword B also rank for keyword A? If yes, same parent topic.

## Intent Classification Guide

| Intent | Modifiers | SERP Signals | Content Format |
|--------|-----------|-------------|----------------|
| **Informational** | how, what, why, guide, tutorial, examples, explained, learn | Blog posts, wikis, featured snippets, videos, PAA | Guides, tutorials, explainers, listicles |
| **Navigational** | [brand name], login, app, download, pricing page, support | Brand site dominates top 3, sitelinks | Brand pages, login, app store |
| **Commercial** | best, top, vs, review, comparison, alternative, recommended | Review sites, comparisons, affiliate content | Comparisons, reviews, roundups, buying guides |
| **Transactional** | buy, price, discount, order, deal, near me, hire, book | Product pages, shopping results, local pack, ads | Product, service, location, checkout pages |

### Mixed Intent Detection
When the SERP shows multiple content types (blogs + products + videos), the keyword has mixed intent.
Action: Create content that serves the dominant intent but addresses secondary intents.

## Clustering Methodology

### SERP Overlap Method (Gold Standard)
1. Take the top 10 results for keyword A and keyword B
2. Count how many URLs appear in both result sets
3. If **40-50%+ overlap** → same cluster (target with one page)
4. If **<40% overlap** → different clusters (need separate pages)

### Hierarchy
```
Pillar Topic (1 per core theme, broad, high-volume)
  └── Topic Cluster (1 page per, medium-tail)
       └── Supporting Keywords (long-tail, targeted within cluster page)
```

### One Page Per Cluster Rule
Never create multiple pages targeting the same SERP-overlap cluster.
Violation = keyword cannibalization.

## Prioritization Formula

```
Priority Score = (Business Value x 0.40) + (Ranking Feasibility x 0.35) + (Traffic Potential x 0.25)
```

### Business Value Score (0-100)

| CPC Range | Base Score | Adjustments |
|-----------|-----------|-------------|
| > $10 | 90-100 | +20 for direct revenue keywords |
| $5-10 | 70-89 | +10 for lead gen keywords |
| $2-5 | 50-69 | +5 for brand awareness |
| $1-2 | 30-49 | — |
| < $1 | 10-29 | — |

### Ranking Feasibility Score (0-100)

| Scenario | Score |
|----------|-------|
| KD 0-20 + existing page ranks 5-20 | 90-100 |
| KD 0-20 + no existing page | 70-89 |
| KD 21-40 + relevant authority | 50-69 |
| KD 41-60 | 30-49 |
| KD 61-80 | 15-29 |
| KD 81-100 | 0-14 |

### Traffic Potential Score (0-100)

| TP Range | Score |
|----------|-------|
| > 10,000 | 90-100 |
| 5,000-10,000 | 70-89 |
| 1,000-5,000 | 50-69 |
| 500-1,000 | 30-49 |
| 100-500 | 15-29 |
| < 100 | 0-14 |

> Zero-volume keywords can still score high if Business Value is exceptional.

## Quick Wins Criteria

A keyword is a Quick Win when ALL of these are true:
- Search volume > 500
- Keyword difficulty < 30
- An existing page already ranks positions 5-20
- Business value is medium or higher

Action: On-page optimization only — update title, headings, content depth, internal links.

## Cannibalization Detection

### Signals
1. Two or more pages from the same domain rank for the same keyword
2. The ranking URL for a keyword keeps switching between pages
3. Search Console shows the same keyword driving impressions to multiple URLs
4. Neither page ranks as well as it should (both stuck at positions 5-15)

### Resolution
| Scenario | Action |
|----------|--------|
| Clear winner exists | Redirect weaker page to stronger, consolidate content |
| Pages serve different intents | Differentiate — make each page clearly distinct |
| Both pages are thin | Merge into one comprehensive page |
| Accidental overlap | Add canonical from weaker to stronger |

## Zero-Volume Keyword Strategy

Why target zero-volume keywords:
- Convert at **5-10x** compared to head terms
- Zero competition (no one else targets them)
- Reflect real customer language
- Aggregate traffic across many zero-volume terms adds up

Sources: support ticket language, specific customer questions, niche forum terminology, long-tail question variations that tools don't measure.

Target when: high business value + zero competition + you can answer it authoritatively.

## Search Demand Lifecycle

| Stage | Volume Signal | Action |
|-------|-------------|--------|
| **Emerging** | New term, no historical data, rising in trends | Create content early, first-mover advantage |
| **Growing** | Volume increasing 20%+ QoQ | Invest in comprehensive content + links |
| **Peak** | Stable high volume, consistent demand | Defend rankings, optimize conversion |
| **Declining** | Volume decreasing 15%+ YoY | Reduce investment, consider redirect |
| **Dead** | Near-zero volume, outdated terminology | Archive or 301 redirect to active term |

## Keyword Decay Detection

### Signals
- Keyword drops 3+ positions over 90 days
- Click-through rate declining while impressions stable
- Competitors published fresher, more comprehensive content
- SERP intent has shifted (informational → transactional or vice versa)

### Action
1. Audit the ranking page for freshness, depth, and accuracy
2. Update statistics, examples, and references
3. Add missing subtopics competitors now cover
4. Improve E-E-A-T signals (author, sources, multimedia)
5. Refresh internal links pointing to the page
