---
name: seo-apify
description: >
  Live web data via Apify MCP. SERP scraping, Google Maps data, social media
  mentions, Amazon product data, and generic web scraping. Use when user says
  "Apify", "SERP scrape", "live SERP", "Google Maps data", "social mentions",
  or "Amazon data". Requires Apify MCP server installed.
user-invocable: true
argument-hint: "[command] [query]"
license: MIT
metadata:
  author: Team Quasara
  version: "1.0.0"
  category: seo
---

# Apify Live Data (Extension)

## Commands

| Command | What it does |
|---------|-------------|
| `/seo apify serp <query>` | Live Google SERP data for any query |
| `/seo apify maps <business>` | Google Maps business data, reviews, ratings |
| `/seo apify social <brand>` | Social media mentions across Twitter/X, Instagram, LinkedIn, Reddit, TikTok |
| `/seo apify amazon <product>` | Amazon product details, pricing, reviews |
| `/seo apify scrape <url>` | Full page scraping with JavaScript rendering |
| `/seo apify contact <url>` | Extract emails, phones, social profiles from any site |

## Integration Points

- **seo-geo**: Use SERP data for real AI citation opportunity analysis
- **seo-local**: Use Maps data for GBP competitive analysis and geo-grid tracking
- **seo-backlinks**: Use web scraping for backlink verification
- **seo-ecommerce**: Use Amazon data for marketplace intelligence
- **brand-mention-monitor**: Use social scrapers for AI visibility tracking
- **competitor-ai-visibility-scan**: Use SERP data for competitor AI visibility analysis
- **ai-citation-gap-analysis**: Use SERP data to find citation gaps
- **buyer-query-harvester**: Use SERP related searches and PAA for query expansion

## Setup

If Apify MCP is not installed:

```bash
./extensions/apify/install.sh
```

## Rules

- Always check if Apify MCP tools are available before attempting to use them
- If Apify is not installed, inform the user and suggest running the installer
- Apify has a free tier with generous limits; most audit tasks cost < $0.10
- Cache results when possible to avoid redundant API calls
- Never expose the Apify API token in output
