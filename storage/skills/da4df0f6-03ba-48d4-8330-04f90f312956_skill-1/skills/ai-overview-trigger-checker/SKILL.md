---
name: ai-overview-trigger-checker
description: Check whether a query triggers Google AI Overviews and analyze why. Use when the user wants to know if a query triggers AI Overviews, asks how to get content cited by Google AI Overviews, wants to understand AI Overview trigger patterns, or wants a workflow for testing AI Overview presence across their target queries. Reads queries.md.
---

# AI Overview Trigger Checker

Google AI Overviews don't appear for every query. They appear for queries Google's system decides "warrant a generative summary." Identifying which of your target queries trigger AI Overviews tells you where to focus and where AI search isn't yet a factor.

## Inputs

1. Target queries (from `queries.md` or provided directly)
2. Region the user serves (AI Overviews availability varies by country)
3. Whether the user has Google account with AI Overviews enabled

## The Test Workflow

For each query, the user does this manually:

1. Go to google.com (signed into a Google account with AI Overviews enabled).
2. Type the query as the buyer would.
3. Record whether an AI Overview appears at the top of results.
4. If it does, record:
   - What the AI Overview summarizes
   - Which sources it cites (typically 3-7 URLs)
   - Whether the user's brand appears in the summary
   - Whether the user's URL appears in the citation list
5. If it doesn't trigger, mark "no AI Overview" and move on.

## Trigger Pattern Analysis

After testing all queries, analyze patterns:

### Queries that typically trigger AI Overviews:

- Multi-step "how to" questions
- Definitional ("what is", "what does X mean")
- Comparison queries ("X vs Y")
- "Best of" queries with a clear evaluative angle
- Questions with high informational intent

### Queries that typically don't trigger AI Overviews:

- Pure navigational queries (single brand name)
- Single-product transactional queries
- Local-pack-dominant queries (especially "[service] near me")
- Highly local queries where the map pack takes over
- News-driven queries

## Output Format

```
AI OVERVIEW TRIGGER CHECK
REGION: [country]
TOTAL QUERIES TESTED: [N]

TRIGGER BREAKDOWN:
- Triggered: [N] ([%])
- Not triggered: [N] ([%])

QUERIES WITH AI OVERVIEW TRIGGERS:

| Query | Brand mentioned? | Brand URL cited? | Sources cited (count) |
|-------|------------------|------------------|----------------------|

PATTERNS OBSERVED:
[Identify the patterns from the data. E.g., "All 'best of' queries trigger AI Overviews. None of the 'near me' queries do. The brand is cited in 1 of 8 triggered queries."]

PRIORITY ACTIONS:

For AI Overview-triggering queries where the brand isn't cited:
1. [Query] — Recommended fix: [link to relevant skill, e.g., answer-rewriter, faq-block-generator, citation-magnet-content]
2. ...

For non-triggering queries:
- Continue ranking these in standard SERPs and the map pack. AI Overviews aren't the lever here.

LIMITATIONS NOTE:
- AI Overviews are dynamic. The same query may trigger today and not tomorrow.
- Sample is small. Re-test monthly.
- Personalization, region, and account history affect what triggers.
```

## Rules

- The user must run the actual tests. This skill structures the workflow and analyzes the output.
- Don't claim AI Overviews "will" or "won't" trigger. Report what currently does.
- For queries that trigger and cite competitors but not the user, recommend ai-citation-gap-analysis next.
