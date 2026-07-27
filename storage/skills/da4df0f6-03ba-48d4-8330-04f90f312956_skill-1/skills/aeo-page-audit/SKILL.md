---
name: aeo-page-audit
description: Audit a single web page for Answer Engine Optimization (AEO) and AI search visibility. Use whenever the user asks to audit a page for AI visibility, check if a page will be cited by ChatGPT/Perplexity/Gemini, run an AEO audit, AI search audit, or GEO audit on a page, or wants to know why their content isn't getting cited by AI engines. Reads brand.md, icp.md, and queries.md if present in the working directory.
---

# AEO Page Audit

Audit a single page for AI search visibility across ChatGPT, Perplexity, Gemini, Claude, and Google AI Overviews.

## Inputs Required

Before starting, read any of these files that exist in the working directory:
- `brand.md` (brand positioning and voice)
- `icp.md` (target buyer)
- `queries.md` (target buyer queries)

Then ask the user for:
1. The page URL.
2. The full body text of the page (paste).
3. The single most important buyer query you want this page to be cited for. If `queries.md` exists, pick from there.

If any input is missing, ask once. Don't proceed with placeholders.

## The Audit

Score the page on 10 criteria. Each criterion gets a 1-10 score and one sentence of evidence.

1. **Direct-answer opener.** Does the first 100 words directly answer the target query?
2. **Question-answer structure.** Are H2s framed as questions, with concise answer paragraphs underneath?
3. **Entity signals.** Are named entities present (brand, locations, services, named tools, named people)?
4. **Liftable answer length.** Are there 40-80 word answer paragraphs AI engines can extract cleanly?
5. **Originality signals.** Does the page contain original data, named quotes, specific numbers, or proprietary frameworks?
6. **Schema presence.** Is appropriate schema (FAQPage, Article, LocalBusiness, Service) present?
7. **Internal entity linking.** Does the page link to related entities (your other content, named tools, locations)?
8. **JS-rendering risk.** Is the key content in the raw HTML, or does it require JavaScript execution to read?
9. **Brand presence in key phrases.** Does the brand name appear near the most important answer phrases?
10. **Citation magnetism.** Are there elements (stats, frameworks, comparison tables, named methodologies) AI engines preferentially cite?

## Output Format

```
AEO PAGE AUDIT: [page URL]
TARGET QUERY: [the query]
OVERALL SCORE: [sum / 100]

[Table of 10 scores with one-sentence evidence each]

TOP 3 FIXES (ranked by impact-per-hour):
1. [Specific fix with the exact rewrite or addition required]
2. [Specific fix]
3. [Specific fix]

PROJECTED OUTCOME IF FIXES SHIP:
[One sentence on what changes in AI visibility within 30-60 days]
```

## Rules

- Score honestly. A page that gets 4/10 should be scored 4, not softened to 7.
- Every fix must be specific. "Improve content quality" is not a fix. "Add a 60-word direct answer to 'how much does X cost' in the first paragraph" is.
- If the page lacks schema, recommend running `faq-schema-builder` or `service-schema-builder` after this audit.
- If the page lacks question-answer structure, recommend running `answer-rewriter` next.
- Never invent metrics. Score from what you can read in the content.
