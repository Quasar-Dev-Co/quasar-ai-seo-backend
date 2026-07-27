---
name: visibility-tracker-prompts
description: A prompt library for manually testing AI visibility across ChatGPT, Perplexity, Gemini, Claude, and Google AI Overviews. Use when the user wants to manually test AI visibility, needs a structured set of prompts to track citations across engines, wants to run a baseline AI visibility test, or wants to build a tracking system without paying for SaaS. Reads queries.md.
---

# Visibility Tracker Prompts

A structured prompt library and tracking workflow for manually monitoring AI visibility. Useful for users not yet ready to pay for AI visibility SaaS, or who want a sanity check on the data those tools provide.

## When To Use This Skill

- Baseline check: where do you stand right now across AI engines?
- Monthly tracking: same prompts, same engines, watch the trend
- After a major content push: did the work move the needle?
- Before vs after a competitor's move: did they take share or did you?

## The Prompt Library

The user provides queries from `queries.md`. For each target query, this skill generates 4 prompt variations to test across each AI engine:

### Variation 1: Raw query
The query exactly as the buyer would type it.

Example: "best heat pump installer in Manchester"

### Variation 2: Recommendation-seeking
Frame the same query as an explicit recommendation request.

Example: "Can you recommend a heat pump installer in Manchester?"

### Variation 3: Comparison-anchored
Anchor the query against a named competitor or category leader.

Example: "How does [competitor] compare to other heat pump installers in Manchester?"

### Variation 4: ICP-framed
Frame the query from the ICP's persona.

Example: "I'm a landlord in Manchester with 3 properties. Who should I use for heat pump installation?"

## The Tracking Workflow

For each test cycle:

1. Pick the top 15-20 queries from `queries.md`.
2. For each query, run all 4 variations.
3. Test each variation in:
   - ChatGPT
   - Perplexity
   - Gemini (or Google search with AI Overviews enabled)
   - Claude (claude.ai)
4. Log results in a tracking sheet.

## Tracking Sheet Template

| Date | Query | Variation | Engine | Brand cited? | Competitor cited? | URL cited | Notes |
|------|-------|-----------|--------|--------------|-------------------|-----------|-------|

After running, calculate:

- **Citation rate** per engine: % of variations where the user's brand was cited
- **Share of voice** per engine: % of citations going to user vs. each competitor
- **Variation sensitivity**: do certain variations cite the user but others don't?

## Output Format

```
VISIBILITY TRACKING PROMPT SET
QUERIES: [N selected from queries.md]
TOTAL TESTS PER CYCLE: [N × 4 variations × 4 engines = total]

FOR EACH OF THE [N] TARGET QUERIES, RUN THESE 4 VARIATIONS:

Query 1: [query]
  Variation A (Raw): [exact query]
  Variation B (Recommendation): [recommendation framing]
  Variation C (Comparison): [comparison framing with named competitor]
  Variation D (ICP-framed): [persona framing]

[Repeat for each query]

ENGINES TO TEST:
- ChatGPT
- Perplexity
- Gemini / Google AI Overviews
- Claude

TRACKING SHEET COLUMNS:
| Date | Query | Variation | Engine | Brand cited? | Competitor cited? | URL cited | Notes |

WORKFLOW:
1. Block 60-90 minutes per cycle (weekly or monthly).
2. Run all variations across all engines.
3. Log every result.
4. Calculate citation rate and share of voice.
5. Compare to previous cycle. Flag movements.

WHAT TO DO WITH THE DATA:
- Citation rate up → recent content / schema work is paying off
- Citation rate flat → consider running ai-citation-gap-analysis to identify the blockers
- Citation rate down → competitor activity or AI engine algorithm shift. Run competitor-ai-visibility-scan on the top 2 competitors gaining share.
```

## Rules

- Use the same prompts every cycle. Changing the prompt set defeats the trend analysis.
- AI engine responses vary by session, user, region, and randomness. Treat the data as directional, not absolute.
- If the user wants more precision than this provides, recommend a SaaS tool (LIMY AI, QuerySignal, AutoRank, AIPRM, etc.) as the next step. This skill is for users who want the no-SaaS baseline.
