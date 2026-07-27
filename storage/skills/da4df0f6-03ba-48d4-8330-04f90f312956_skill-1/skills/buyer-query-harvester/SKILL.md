---
name: buyer-query-harvester
description: Generate and prioritize the queries the user's ICP actually types into AI engines. Use when the user wants to mine buyer questions for AI search, expand their target query list, find the long-tail questions buyers ask AI, or build a comprehensive map of buyer queries for any category. Reads icp.md if present.
---

# Buyer Query Harvester

Mine the real queries the user's ICP would type into ChatGPT, Perplexity, Gemini, and Google AI Overviews. Output a categorized, prioritized list.

## Inputs

1. Category or topic the user wants to target
2. ICP context (from `icp.md`)
3. Brand context (from `brand.md`)
4. Optional: existing target queries (from `queries.md`)

## Process

### Step 1: Generate queries across 6 intent types

For the user's category and ICP, generate queries in each of these intent categories. Aim for 5-10 per category.

1. **Definitional ("what is X")** — for ICP at top of funnel
2. **Recommendation ("best X," "best X for Y")** — high commercial intent
3. **Comparison ("X vs Y," "should I use X or Y")** — bottom of funnel
4. **How-to ("how to do X," "how to choose X")** — informational
5. **Cost ("how much does X cost," "is X worth it")** — commercial
6. **Local / vertical ("X in [city]," "X for [industry]")** — geo or industry specific

### Step 2: Score each query

For each query, assign:

- **Commercial intent:** high / medium / low
- **Difficulty estimate:** easy / medium / hard (based on how likely AI engines are to currently cite a specific brand for this query)
- **Strategic priority:** must-win / nice-to-have / parking-lot

### Step 3: Recommend test set

Pick the top 15-20 queries the user should actually test (using `visibility-tracker-prompts` or by hand) across ChatGPT, Perplexity, and Gemini.

## Output Format

```
BUYER QUERY MAP: [category]
ICP: [from icp.md]

DEFINITIONAL QUERIES:
1. [Query] — Intent: low | Difficulty: easy | Priority: parking-lot
2. ...

RECOMMENDATION QUERIES:
1. [Query] — Intent: high | Difficulty: hard | Priority: must-win
2. ...

COMPARISON QUERIES:
1. [Query] — Intent: high | Difficulty: medium | Priority: must-win
2. ...

HOW-TO QUERIES:
1. ...

COST QUERIES:
1. ...

LOCAL / VERTICAL QUERIES:
1. ...

TOP 15-20 TO TEST FIRST (ranked):

1. [Query]
2. [Query]
...

ASSET MAP (which content asset would help win each):
- Definitional → pillar page + organization schema
- Recommendation → comparison post + named methodology
- Comparison → comparison table + FAQ schema
- How-to → step-by-step guide + HowTo schema
- Cost → cost calculator or pricing breakdown
- Local → location page + LocalBusiness schema

NEXT STEP:
Run ai-citation-gap-analysis using these queries. Test 15-20 across ChatGPT, Perplexity, Gemini, and AI Overviews. Identify who currently gets cited.
```

## Rules

- Don't pad the list with low-intent queries. 30 sharp queries beat 100 noisy ones.
- For local queries, only include locations the user actually serves.
- The "must-win" tag is reserved for queries that map directly to a buying decision. Be ruthless. No more than 5-10 must-wins.
