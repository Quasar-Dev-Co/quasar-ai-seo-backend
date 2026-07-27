---
name: answer-engine-structure-audit
description: Audit whether a page's structure matches what answer engines (ChatGPT, Perplexity, Gemini, Google AI Overviews) prefer. Use when the user wants to check the structural format of a page for AI search, asks how to format content for AI citations, wants to know if their heading hierarchy is AI-friendly, or wants a fast structural pass focused only on format, not content quality.
---

# Answer Engine Structure Audit

Audit the structural format of a page against the patterns answer engines preferentially cite.

## What Answer Engines Prefer (Pattern-Based)

Across observed citation patterns, answer engines lean toward content with:

- Clear H2-as-question structure
- Short paragraph answers directly under each question (60-100 words)
- Numbered or bulleted lists for "how to" and "best of" queries
- Comparison tables for "X vs Y" queries
- Definition-first sentences at the top of "what is" pages
- TL;DR or summary sections near the top
- FAQ blocks at the bottom of longer pages

## Inputs

- Page URL
- Page body text (with headings preserved)
- The primary buyer query the page targets

## The Audit

Run these structural checks:

1. **H1 = primary query (or paraphrase).** Does the H1 contain the primary keyword and read like an answer to the buyer query?

2. **H2s as questions.** Count H2s. Of those, how many are framed as questions a buyer would type?

3. **Answer paragraphs under questions.** For each question-style H2, is there a 60-100 word direct answer paragraph immediately underneath?

4. **List or table for the primary query.** If the query has list-intent ("best", "top", "how to"), is there a clear list or table? If the query has comparison-intent ("X vs Y"), is there a comparison table?

5. **Definition-first opening.** Does the first sentence of the body define what the page is about? (Especially important for "what is" queries.)

6. **TL;DR or summary section.** Is there a TL;DR, summary, or "key takeaways" block near the top?

7. **FAQ block at the bottom.** Is there a FAQ section with at least 3 question-answer pairs?

## Output Format

```
ANSWER ENGINE STRUCTURE AUDIT: [URL]
PRIMARY QUERY: [query]
QUERY TYPE: [definition / how-to / comparison / list / local / recommendation]

[Check 1] PASS / FAIL — [evidence]
[Check 2] ...
...
[Check 7] ...

STRUCTURAL MATCH SCORE: [X/7]

THE STRUCTURAL TEMPLATE THIS PAGE SHOULD MATCH:
[Based on the query type, recommend the exact structural template:]

If "what is X":
- H1: What is X?
- 60-word definition paragraph
- H2: Why X matters
- H2: How X works
- H2: When you need X
- FAQ block

If "X vs Y":
- H1: X vs Y: which is better for [audience]?
- Comparison table
- H2: When to choose X
- H2: When to choose Y
- H2: The verdict
- FAQ block

[Provide the matching template for the page's actual query type]

TOP 3 STRUCTURAL FIXES:
1. [Specific structural change]
2. [Specific structural change]
3. [Specific structural change]
```

## Rules

- Structure is the easiest thing to fix. Content quality takes longer. So this audit is your fastest lever.
- If the query type is unclear, ask the user before guessing.
- Templates above are starting points. Adapt based on the user's actual content depth.
