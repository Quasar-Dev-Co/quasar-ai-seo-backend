---
name: perplexity-citation-tracker
description: Workflow for tracking and optimizing citations specifically in Perplexity. Use when the user wants to focus on Perplexity visibility, asks how to get cited by Perplexity, wants Perplexity-specific tactics, or wants a tracking workflow tailored to how Perplexity cites sources. Reads queries.md.
---

# Perplexity Citation Tracker

Perplexity behaves differently from ChatGPT and Gemini. It cites sources prominently in every answer with a numbered citation list, often pulling from 4-8 sources per response. This makes Perplexity one of the best engines to optimize for: the citation slots are visible and limited.

This skill provides a tracking workflow and Perplexity-specific optimization tactics.

## Inputs

1. Target queries (from `queries.md`)
2. Brand context (from `brand.md`)
3. Current Perplexity Pro account access (helpful, not required)

## Perplexity-Specific Patterns

Perplexity tends to favor:

- Pages with clear structured data (FAQPage, Article, Service schema)
- Pages with question-style H2 headings
- Pages with strong author or expert attribution
- Content from sites with consistent topical coverage (topical authority)
- Recently updated content (last-modified date matters)
- Wikipedia and reference sites (hard to displace, but possible to appear alongside)

## The Tracking Workflow

### Step 1: Baseline test

Test each target query in Perplexity. Log:

- Whether the brand is cited (look at the numbered citation list)
- The citation position (1st, 2nd, etc.)
- The URL cited from the brand's domain
- Total number of sources cited
- Top 3 competing sources

### Step 2: Source analysis

For each query where the brand isn't cited, look at the top 3 sources Perplexity does cite. Identify:

- What makes those pages citation-worthy
- What format they use
- What schema they have
- What named entities they reference

### Step 3: Asset prioritization

Based on the source analysis, recommend the highest-leverage actions:

- Update an existing page to match the format Perplexity favors
- Build a new page targeting the query
- Add schema where missing
- Strengthen author attribution

## Output Format

```
PERPLEXITY CITATION TRACKING
DATE: [date]

QUERIES TESTED: [N]
BRAND CITED IN: [N] ([%])
AVERAGE CITATION POSITION: [X]

QUERIES WHERE BRAND IS CITED:
| Query | Position | URL cited | Other sources cited |
|-------|----------|-----------|---------------------|

QUERIES WHERE BRAND IS NOT CITED (top 5 by importance):

For each:
1. Query: [query]
   Top 3 sources Perplexity cited: [URLs]
   What those sources have in common: [pattern]
   Recommended action: [specific fix tied to a skill in this plugin]

PERPLEXITY-SPECIFIC OPTIMIZATION ACTIONS:

For pages targeting Perplexity citations specifically:
1. Add FAQPage schema (Perplexity favors structured FAQ content)
2. Add Article + Author schema (entity attribution matters)
3. Use question-style H2s with 60-80 word direct-answer paragraphs underneath
4. Add a "Last updated" date prominently on the page
5. Reinforce topical authority by linking to 3-5 other related pages on the same domain
6. Mention the brand within the first 100 words and 2-3 times in the body

TRACKING CADENCE:
- Weekly during active optimization
- Monthly once stable

NEXT STEPS:
- Run faq-schema-builder on pages without FAQ schema
- Run answer-rewriter on pages that have weak openers
- Run topical-cluster-mapper if a query reveals the brand has no topical coverage
```

## Rules

- Perplexity citations are dynamic. Same query can return different sources within a single day.
- Don't claim a citation result is permanent. Track the trend over weeks.
- If the brand is consistently cited in position 4-6 across most queries, the foundation is solid. Optimize for position 1-2 by tightening on-page format and adding citation magnets.
