---
name: answer-rewriter
description: Rewrite the opening of a page so it directly answers the primary buyer query in a format AI engines can lift and cite. Use when the user wants to rewrite a page opener for AI search, optimize the first 100 words of a page for citations, fix a page that buries the answer, or wants Claude to produce AI-liftable opening copy.
---

# Answer Rewriter

Rewrite the opening of a page so an AI engine can lift the answer cleanly. This is the single highest-leverage edit for AI visibility on most pages.

## What "Liftable" Means

Lift-friendly openers have all of these:

- The primary buyer question is restated or implied in the first sentence.
- The direct answer is given in 1-3 sentences, within the first 60 words.
- The brand name appears within the answer (entity reinforcement).
- The phrasing is declarative, not hedged.
- The supporting context comes after the answer, not before.

## Inputs

1. Page URL
2. Current opening 200 words of the page (paste)
3. The primary buyer query the page should be cited for
4. Brand context (pull from `brand.md`)

## Process

1. Read the current opener.
2. Identify what the page is trying to say. Strip the marketing fluff.
3. Restate the buyer query as a clear answer.
4. Write a new opener following the structure below.

## Output Format

```
ORIGINAL OPENING:
[Quote the original opening verbatim]

WHAT'S WRONG:
[1-3 sentences on why this opener doesn't get lifted by AI engines]

REWRITTEN OPENING (target: 80-120 words):

[New opening with:
- Direct answer sentence (15-25 words)
- Supporting context (2-3 sentences)
- Brand-category anchor sentence
- Clear transition to the rest of the page]

OPTIONAL: ONE-LINE TL;DR YOU CAN ADD ABOVE THE OPENING:
[A single liftable sentence that directly answers the query. This sentence alone, in isolation, should make sense as a citation.]

WHY THIS REWRITE WILL BE CITED:
[1-3 sentences explaining what's different]
```

## Quality Bar for the Rewrite

The first sentence must pass this test:

> If an AI engine were asked the buyer query and only had this sentence as a source, could it answer the question?

If no, rewrite.

The brand-category anchor sentence must pass this test:

> If an AI engine were asked "who is [brand]," would this sentence give a usable, declarative answer?

If no, rewrite.

## Rules

- Don't invent specifics (numbers, client names, years) the user hasn't provided.
- Keep the rewrite close to the user's actual voice. Pull from `brand.md` voice section if present.
- The TL;DR is optional. Only add it if the page is long enough to benefit (1000+ words).
- The new opener must be 80-120 words. Shorter feels thin. Longer buries the answer.
