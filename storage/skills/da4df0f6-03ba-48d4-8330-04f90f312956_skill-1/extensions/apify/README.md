# Apify MCP Extension for QuasarAISEO Audit

## What It Does

The [Apify](https://apify.com/) MCP extension adds live web scraping, SERP data, social media data, Google Maps data, and Amazon data to the QuasarAISEO Audit pipeline.

## Available Data Sources

- **Google SERP Scraper** — Live Google search results for any query
- **Google Maps Scraper** — Local business data, reviews, ratings, geo-grid data
- **Social Media Scrapers** — Twitter/X, Instagram, LinkedIn, TikTok, Reddit data
- **Amazon Product Scraper** — Product details, pricing, reviews for e-commerce SEO
- **Web Scraper** — Generic page scraping with JavaScript rendering
- **Contact Details Scraper** — Extract emails, phones, social profiles from any site

## Setup

### Prerequisites

1. An [Apify account](https://apify.com/) (free tier available)
2. Your Apify API token (found in Account Settings → Integrations)

### Installation

```bash
./extensions/apify/install.sh
```

The installer will:
1. Add the Apify MCP server to your Claude Code settings
2. Configure your API token
3. Verify the connection

### Manual Setup

Add to `~/.claude/settings.json`:

```json
{
  "mcpServers": {
    "apify": {
      "command": "npx",
      "args": ["-y", "@apify/actors-mcp-server@latest"],
      "env": {
        "APIFY_TOKEN": "your-token-here"
      }
    }
  }
}
```

## Usage in QuasarAISEO Audit

Once installed, the Apify MCP tools are automatically available to all audit skills:

- **SERP data**: `/seo apify serp "keyword"` — Live Google SERP for keyword research and rank tracking
- **Maps data**: `/seo apify maps "business name"` — Google Maps data for local SEO
- **Social data**: `/seo apify social "brand"` — Social media mentions for AI visibility
- **Amazon data**: `/seo apify amazon "product"` — Product data for e-commerce SEO
- **Web scraping**: `/seo apify scrape "url"` — Full page scraping with JS rendering

## Integration with Audit Skills

- `seo-geo` uses Apify SERP data for real citation opportunity analysis
- `seo-local` uses Apify Maps data for GBP competitive analysis
- `seo-backlinks` uses Apify web scraping for backlink verification
- `seo-ecommerce` uses Apify Amazon data for marketplace intelligence
- `brand-mention-monitor` uses Apify social scrapers for AI visibility tracking
- `competitor-ai-visibility-scan` uses Apify SERP data for competitor analysis

## Cost

Apify operates on a pay-as-you-go model with a free tier. Most SEO audit tasks cost less than $0.10 per run. See [Apify Pricing](https://apify.com/pricing) for details.
