---
name: brand-mention-monitor
description: Build a workflow for tracking how AI engines describe the user's brand over time. Use when the user wants to monitor how ChatGPT or Perplexity describes their brand, set up brand mention tracking for AI engines, track AI sentiment about their company, or watch for misinformation about their brand in AI answers. Outputs a tracking prompt set the user can run weekly or monthly.
---

# Brand Mention Monitor

Build a workflow the user can run on a recurring schedule (weekly or monthly) to track how AI engines describe their brand.

This is not real-time monitoring software. It's a structured manual workflow with prompts and a tracking sheet.

## Inputs

1. Brand name (from `brand.md`)
2. Category (from `brand.md`)
3. Top 3 competitors (from `competitors.md`)
4. Cadence (weekly, monthly)

## The Tracking Workflow

For each cadence cycle, the user runs these 6 prompts across ChatGPT, Perplexity, Gemini, and Google AI Overviews. Same prompts every time. Same engines every time. Different date.

### Prompt 1: Direct brand query
"Tell me about [brand name]."

### Prompt 2: Category positioning
"What are the best [category] in [region or country]?"

### Prompt 3: Comparison
"How does [brand name] compare to [competitor 1] and [competitor 2]?"

### Prompt 4: Trust check
"Is [brand name] a reputable [category]? What's their reputation?"

### Prompt 5: Niche fit
"I'm a [ICP description]. Should I work with [brand name]?"

### Prompt 6: Pricing / commercial fit
"What does [brand name] charge / how much does [brand name] cost?"

## Tracking Sheet Template

For each prompt × engine combo, record:

- Date tested
- Engine (ChatGPT, Perplexity, Gemini, AI Overviews)
- Response (paste or summarize)
- Sentiment (positive / neutral / negative / no-mention)
- Facts mentioned (list)
- Misinformation flags (if any)
- Sources cited (URLs)

## Output Format

```
BRAND MENTION MONITORING SETUP

BRAND: [brand name]
CATEGORY: [category]
CADENCE: [weekly / monthly]

THE 6 PROMPTS TO RUN EACH CYCLE:
[List the 6 prompts above with the user's brand and competitors substituted in]

ENGINES TO TEST:
- ChatGPT
- Perplexity
- Gemini (or Google AI Overviews)

TRACKING SHEET STRUCTURE:
| Date | Prompt # | Engine | Response Summary | Sentiment | Facts Mentioned | Misinformation | Sources Cited |
|------|----------|--------|------------------|-----------|-----------------|----------------|---------------|

CADENCE:
- Set a recurring calendar event ([weekly / monthly]) for 30 minutes.
- Run all 6 prompts across all engines. Total: 18-24 prompts.
- Log results in the sheet.
- Flag any misinformation immediately and decide on a response.

RESPONSE PROTOCOL:
- Misinformation found: Identify the source the AI engine is pulling from. Reach out to the source for correction. Update the brand's own on-page content to dominate the corrected narrative.
- Negative sentiment without misinformation: Address the underlying perception with new content (case studies, testimonials, response posts).
- No mention: Run ai-citation-gap-analysis to identify why and prioritize fixes.

QUARTERLY REVIEW:
At the end of each quarter, look at the 12 weeks (or 3 months) of data. Identify:
- Trends (improving / declining / stable)
- Recurring misinformation
- Patterns in which engines describe the brand best
- Content gaps that need filling
```

## Rules

- Don't promise to detect every mention. This is sample-based monitoring, not exhaustive crawling.
- If misinformation involves legal risk (false claims of bankruptcy, criminal activity, etc.), recommend the user consult their lawyer before responding publicly.
- Sentiment scoring should be honest. If most responses say the brand is unknown, log "no-mention," don't soften to "neutral."
