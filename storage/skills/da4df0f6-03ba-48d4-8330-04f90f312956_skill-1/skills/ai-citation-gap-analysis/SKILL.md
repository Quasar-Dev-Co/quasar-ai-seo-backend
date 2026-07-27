---
name: ai-citation-gap-analysis
description: Identify the queries where competitors get cited by AI engines and the user doesn't. Use when the user wants to find AI citation gaps, asks where competitors are beating them in AI search, wants to know which queries they're missing citations for, or needs a prioritized list of citation opportunities. Reads competitors.md and queries.md.
---

# AI Citation Gap Analysis

Map the queries where competitors get cited by AI engines but the user doesn't. Output a prioritized hit list of citation opportunities.

## Inputs

1. Brand context (from `brand.md`)
2. Competitor list (from `competitors.md`)
3. Target queries (from `queries.md`)
4. Manually-tested results for each query across ChatGPT, Perplexity, Gemini, and Google AI Overviews. The user must run these tests in advance.

If the user hasn't tested the queries yet, walk them through the process before running the analysis.

## Query Testing Process (Tell User to Do This First)

For each of the top 10-20 target queries:

1. Open ChatGPT, Perplexity, Gemini, and Google (with AI Overviews enabled if available).
2. Paste the query into each.
3. Record what gets cited:
   - The brand name (if any)
   - The URL cited
   - Any competitor mentioned in the answer
4. Save the results into a simple table or doc.

Once that's done, paste the results into this skill.

## Process

For each query in the tested set:

1. Identify who's currently cited.
2. Categorize:
   - **WIN:** User's brand is cited.
   - **COMPETITOR WIN:** A named competitor from `competitors.md` is cited but the user isn't.
   - **UNCLAIMED:** No specific brand is cited (the answer is generic or anonymous).
   - **NEUTRAL:** Cited source is an industry publication, Wikipedia, or other non-competitor.

3. For each COMPETITOR WIN and UNCLAIMED, assess:
   - How important is this query (commercial intent, search volume estimate)
   - What would it take to win the citation (a content asset, a schema fix, an entity signal, original data)
   - Estimated effort

4. Rank the top 10 highest-impact citation opportunities.

## Output Format

```
AI CITATION GAP ANALYSIS

QUERIES TESTED: [N]

BREAKDOWN:
- WIN (cited): [N]
- COMPETITOR WIN: [N] (top 3 competitors winning: [list with counts])
- UNCLAIMED: [N]
- NEUTRAL: [N]

TOP 10 CITATION OPPORTUNITIES (ranked):

1. Query: [query]
   Currently cited: [who]
   Why they're cited: [observation]
   Effort to displace: [small / medium / large]
   Asset needed: [content rewrite / new page / schema / entity signals / original data]
   Recommended skill to use next: [skill name]

2. ...
...
10. ...

PATTERN ANALYSIS:
[1-2 sentences identifying the pattern across the top 10. E.g., "Competitor X wins 6 of 10 because of strong FAQ schema and clear question-style H2s. The fix is structural, not content."]

RECOMMENDED NEXT STEPS:
1. [Specific action]
2. [Specific action]
3. [Specific action]
```

## Rules

- Don't analyze queries the user hasn't tested. Real test data only.
- Don't claim ChatGPT will or won't cite the user. State what's currently cited and what it would take to change that.
- Note that AI citations are inconsistent. A query that didn't cite the user today might tomorrow. Recommend re-testing every 30-60 days.
