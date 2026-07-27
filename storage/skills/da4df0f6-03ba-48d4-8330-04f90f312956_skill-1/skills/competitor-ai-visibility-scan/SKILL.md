---
name: competitor-ai-visibility-scan
description: Scan a named competitor's AI visibility posture across ChatGPT, Perplexity, Gemini, and Google AI Overviews. Use when the user wants to audit a competitor's AI search visibility, understand why a competitor is being cited by AI engines, reverse-engineer a competitor's AI search strategy, or identify what they're doing that the user isn't. Reads competitors.md if present.
---

# Competitor AI Visibility Scan

Audit a single competitor's AI visibility setup, reverse-engineer why they're being cited, and turn the findings into actions the user can copy.

## Inputs

1. Competitor name and primary URL
2. Category or topic both companies compete in
3. 5-10 queries the user wants both companies tested against

## Process

### Step 1: Audit the competitor's on-page setup

For each of the competitor's top 5 pages (homepage, top service pages, top guides), the user should check and report:

- Does the page have schema? Which types?
- Is the brand mentioned consistently in the opening?
- Are there question-style H2s and short answer paragraphs?
- Is there an FAQ block?
- Are there named methodologies, original data, or citation magnets?
- Is the page in raw HTML or JS-rendered?

### Step 2: Audit the competitor's entity signals

The user should look at:

- The competitor's Organization schema (View Source the homepage)
- Their `sameAs` social and authority links
- Wikipedia presence (search the brand name on en.wikipedia.org)
- Crunchbase, LinkedIn company page, Trustpilot, named publications
- Author bios on their content

### Step 3: Test queries

For each of the 5-10 shared queries, the user tests:

- Does the competitor get cited in ChatGPT, Perplexity, Gemini, or AI Overviews?
- What URL is cited?
- What phrasing does the AI engine use to describe the competitor?

### Step 4: Analyze

Identify:

- The 3 things the competitor is doing that the user isn't.
- The 2 things the user is doing that the competitor isn't (these are the user's existing advantages).
- The 5 highest-leverage moves to close the citation gap.

## Output Format

```
COMPETITOR AI VISIBILITY SCAN: [competitor name]

ON-PAGE SETUP:
- Schema present: [types]
- Question-style H2s: [yes / no / partial]
- FAQ blocks: [yes / no]
- Citation magnets: [list any found]
- JS-rendering: [pass / fail]

ENTITY SIGNALS:
- Organization schema: [present / missing]
- sameAs links: [count + key sources]
- Wikipedia: [yes / no]
- Crunchbase: [yes / no]
- Author bios: [present / missing]

QUERY TEST RESULTS:
| Query | Competitor cited? | URL cited | User cited? |
|-------|-------------------|-----------|-------------|

WHAT THE COMPETITOR IS DOING THAT THE USER ISN'T (top 3):
1. [Specific advantage]
2. [Specific advantage]
3. [Specific advantage]

WHAT THE USER IS DOING THAT THE COMPETITOR ISN'T (top 2):
1. [Specific advantage]
2. [Specific advantage]

5 HIGHEST-LEVERAGE MOVES TO CLOSE THE GAP:
1. [Specific action — link to the relevant skill in this plugin]
2. [Specific action]
3. [Specific action]
4. [Specific action]
5. [Specific action]
```

## Rules

- Don't speculate about the competitor's strategy. Report what's observable.
- Don't recommend tactics that involve scraping competitor data at scale. Manual inspection is fine.
- If the competitor is dominating AI citations but their on-page setup looks weak, the gap is probably entity-level (Wikipedia, backlinks, brand mentions in press). Flag that.
