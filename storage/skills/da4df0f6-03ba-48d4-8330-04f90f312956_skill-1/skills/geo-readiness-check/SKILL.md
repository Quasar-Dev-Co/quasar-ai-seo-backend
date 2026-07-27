---
name: geo-readiness-check
description: Quickly check whether a page is structurally ready for Generative Engine Optimization (GEO). Use when the user asks to check GEO readiness, do a quick GEO scan, see if a page is structured for AI citations, run a fast generative engine optimization check, or wants a lightweight version of an AEO audit before committing to a full rewrite. Faster than aeo-page-audit, no scoring, structural pass/fail only.
---

# GEO Readiness Check

A 5-minute structural pass on whether a page is GEO-ready. Outputs PASS, WARN, or FAIL on each check. No scoring. No rewrites. Use this as a triage before deciding which pages to audit deeply.

## Inputs

- Page URL
- Page body text

## The Checks

Run these 8 structural checks. Each gets a PASS, WARN, or FAIL with one line of evidence.

1. **Opening answer.** Does the first paragraph directly answer the page's primary question, or does it warm up with brand fluff?
   - PASS: Direct answer in first 60 words.
   - WARN: Answer exists but buried after 100+ words.
   - FAIL: No direct answer in the opening, or no answerable question framed.

2. **Question-style headings.** Do at least 2 H2/H3 headings read as natural questions a buyer would type?
   - PASS: 3+ question-style headings.
   - WARN: 1-2 question-style headings.
   - FAIL: Zero.

3. **Liftable paragraphs.** Are there 3+ paragraphs in the 40-80 word range?
   - PASS / WARN / FAIL accordingly.

4. **Lists and tables.** Does the page contain at least one bulleted list, numbered list, or comparison table?

5. **Named entities.** Does the page mention specific brands, locations, tools, or people by name?
   - FAIL = generic, no proper nouns beyond the brand itself.

6. **Schema present.** Look at the HTML for any application/ld+json. PASS if any structured data exists. Note which types.

7. **Internal links to related content.** Does the page link to other content on the same site? PASS if 3+, WARN if 1-2, FAIL if 0.

8. **Original data or quotes.** Is there any original statistic, quote, or proprietary framework on the page? Or is it 100% summarizing publicly known information?

## Output Format

```
GEO READINESS: [URL]

[Check 1] PASS / WARN / FAIL — [evidence]
[Check 2] ...
...
[Check 8] ...

VERDICT: [READY / NEEDS WORK / NOT READY]

NEXT STEP:
- If READY: Run aeo-page-audit for a deeper scoring pass.
- If NEEDS WORK: Identify the 2 worst FAILs and recommend the relevant skill (answer-rewriter, faq-block-generator, faq-schema-builder, etc.).
- If NOT READY: Recommend the user start with topical-cluster-mapper to decide whether to rewrite or scrap the page.
```

## Rules

- Don't recommend rewrites. This skill triages. Other skills rewrite.
- Don't run a full AEO audit here. Stay structural.
- A page can technically pass all 8 checks and still be a weak page. PASS means "structurally fit for AI engines to consider," not "great content."
