---
name: content-liftability-audit
description: Audit how easily an AI engine can lift a clean answer from a page. Use when the user wants to know why their content isn't being cited by ChatGPT or Perplexity even though the page ranks, asks about content liftability, wants to check if AI engines can extract clean answers from their page, or wants to optimize content for AI extraction. Focuses on paragraph length, answer structure, hedging language, and quote-worthy phrasing.
---

# Content Liftability Audit

AI engines cite content they can lift cleanly. They skip content they can't. This skill audits a page for lift-friendliness.

## What "Liftable" Means

An AI engine considers content liftable when:

- The answer is in a single paragraph, list, or sentence that doesn't depend on surrounding context to make sense.
- The phrasing is declarative (not hedged with "it depends," "in some cases," "typically").
- The brand or named entity is present near the answer.
- The answer length matches typical citation snippets (40-80 words, or a clean list of 3-7 items).

## Inputs

- Page URL
- Page body text
- The buyer query the page should be cited for

## The Audit

For each candidate "answer chunk" on the page (any paragraph, list, or quote that could plausibly answer the target query), score it on:

1. **Standalone clarity.** Read the chunk in isolation. Does it make sense without the rest of the page? Score 1-5.
2. **Length fit.** Is it 40-80 words (paragraphs) or 3-7 items (lists)? Score 1-5.
3. **Declarative tone.** Does it state, or does it hedge? Count hedging phrases ("typically," "it depends," "may vary," "in some cases"). Score 1-5, fewer hedges = higher.
4. **Named entity presence.** Does the brand, named tool, named location, or named person appear within the chunk? Score 1-5.
5. **Quote-worthiness.** Is the phrasing sharp enough that an AI engine would lift it verbatim? Score 1-5.

Total score per chunk: out of 25.

## Output Format

```
CONTENT LIFTABILITY AUDIT: [URL]
TARGET QUERY: [query]

LIFTABLE CHUNKS FOUND: [count]

CHUNK 1 — Score: [X/25]
[Quote the chunk in full or summarize if too long]
- Standalone clarity: [X/5] — [evidence]
- Length fit: [X/5]
- Declarative tone: [X/5]
- Named entity presence: [X/5]
- Quote-worthiness: [X/5]

[Repeat for each candidate chunk]

NO LIFTABLE CHUNKS FOUND FOR THE TARGET QUERY:
[Flag if true]

TOP RECOMMENDATIONS:
1. [Rewrite a specific chunk — show before/after]
2. [Add a new liftable answer where the page currently has none]
3. [Cut or restructure a section that's pulling AI engines away from the real answer]
```

## Rules

- If the page has no chunks under 80 words, that's a critical finding. AI engines won't lift wall-of-text paragraphs.
- If hedging language is everywhere, flag that as the #1 fix. Hedged answers don't get cited.
- If the brand never appears near the answer, the AI engine cites the answer but not the brand. Fix that explicitly.
