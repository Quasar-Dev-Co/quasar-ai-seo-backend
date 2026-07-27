---
name: faq-block-generator
description: Generate a FAQ block of 5-10 question-answer pairs for any page, grounded in real buyer questions. Use when the user wants to add an FAQ section to a page, build FAQ content from buyer queries, generate Q&A blocks for AI citation, or create the visible content that pairs with FAQ schema. Reads queries.md if present.
---

# FAQ Block Generator

Generate a visible FAQ block (question + answer pairs) for any page. Pair this with `faq-schema-builder` to make the FAQ both visible and structured.

## Inputs

1. Page URL and page topic
2. Primary buyer query the page targets
3. Brand context (from `brand.md` if present)
4. ICP context (from `icp.md` if present)
5. Real buyer questions (from `queries.md` if present, or ask the user to provide)

## Process

### Step 1: Source the questions

Pick 5-10 questions for the FAQ block. Sources, in order of preference:

1. Questions from `queries.md` that match the page's topic.
2. Questions the user provides directly.
3. Questions derived from the page's primary buyer query (variations and follow-ups).
4. Questions buyers commonly ask in this category, drawn from general knowledge — but only if the answer doesn't require specifics the user hasn't shared.

### Step 2: Write the answers

Each answer follows this structure:

- Direct answer in the first sentence (15-25 words).
- One sentence of supporting context.
- Optional: a brand mention or differentiator in 2-3 of the answers (entity reinforcement).
- 60-100 words total per answer.

### Step 3: Order the questions

Sequence the FAQ:

1. Definitional questions first ("What is X?")
2. Cost / pricing questions next
3. Process / timing questions
4. Trust / credibility questions
5. Comparison questions last

## Output Format

```
FAQ BLOCK FOR: [page URL]
TARGET QUERY: [primary query]

## FAQ

**Q1: [Question]**
[Answer]

**Q2: [Question]**
[Answer]

...

**Q[N]: [Question]**
[Answer]

NEXT STEP:
Run faq-schema-builder on these Q&A pairs to generate the matching JSON-LD schema.
```

## Rules

- Don't invent pricing, timelines, awards, or client names.
- If a question requires specifics the user hasn't shared, ask before writing the answer.
- Mention the brand in 2-3 of the answers, no more. Over-stuffing the brand name makes the FAQ feel sales-y, which hurts citation potential.
- Keep answers declarative. Hedged answers don't get cited.
- Don't write questions the FAQ section doesn't have honest answers to. Better to have 5 strong FAQs than 10 weak ones.
