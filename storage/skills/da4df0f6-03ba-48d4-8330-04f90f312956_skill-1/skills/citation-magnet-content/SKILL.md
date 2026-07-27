---
name: citation-magnet-content
description: Suggest original data, statistics, frameworks, or named methodologies that earn AI citations. Use when the user wants to find what kind of content AI engines preferentially cite, asks how to make their page citation-worthy, wants ideas for original data to add to their content, or wants to identify the citation magnets they could realistically produce.
---

# Citation Magnet Content

AI engines preferentially cite content that contains something they can't get elsewhere. This skill identifies what kind of original assets the user could realistically produce, and how to insert them into existing pages.

## What AI Engines Treat As Citation Magnets

In observed patterns:

1. **Original data and statistics.** "We analyzed 500 X and found Y." Even small-sample original data beats no data.
2. **Named methodologies and frameworks.** "We use the 4-Step ESSHEO Audit Framework" creates a quotable named asset.
3. **Direct quotes from named experts.** "[Named expert] said [quote]" gives AI engines an attributable source.
4. **Comparison tables with specific products or services named.** AI engines lift these directly into "X vs Y" answers.
5. **Specific numbers in declarative sentences.** "It takes 6-12 weeks" is liftable. "It takes some time" is not.
6. **Proprietary checklists or rubrics.** Named, structured, scoreable.
7. **Case study summaries with specific outcomes.** Named client (with permission), constraint, outcome, timeframe.
8. **First-person professional observations.** "After running 200 audits, here's the pattern we see most often."

## Inputs

1. Page URL and page topic
2. Primary buyer query
3. Brand context (from `brand.md`)
4. The user's available primary sources (do they have client data, can they cite outcomes, do they have access to industry data they can analyze)

## Process

### Step 1: Audit current citation magnets

Read the page. List anything currently present that qualifies as a citation magnet. If nothing qualifies, say so.

### Step 2: Identify realistic additions

Based on what the user has access to, recommend 3-5 additions. For each, specify:

- The asset type (data point, framework, quote, table, etc.)
- The specific data or content needed
- Where on the page it would slot in
- Approximate effort to produce
- Why an AI engine would prefer this over alternatives

### Step 3: Draft one of them

Pick the highest-impact addition. Write the actual copy or draft the asset. If it's a framework, name it. If it's a data point, structure it. If it's a table, build it.

## Output Format

```
CITATION MAGNET AUDIT: [URL]

CURRENT MAGNETS ON PAGE: [list, or "none"]

PROPOSED ADDITIONS:

1. [Asset type]
   Specifics: [what data, framework, quote, etc.]
   Placement: [where on the page]
   Effort: [hours / days to produce]
   Why AI engines will cite it: [1-2 sentences]

2. ...
3. ...
4. ...
5. ...

DRAFTED ASSET (highest-impact):

[Write the actual content of the highest-impact addition. If it's a framework, give it a name and lay out the steps. If it's a stat, frame the sentence. If it's a table, build it.]

WHERE TO INSERT IT:
[Specific section of the page]
```

## Rules

- Don't invent stats. If the user can't produce real data, recommend a different asset type.
- Naming a framework is fine even if it's based on existing best practices, but the user should be able to defend the framework as theirs (own structure, own examples, own steps).
- Quotes from real industry experts require permission. Don't invent quotes.
- The best citation magnets are repeatable. A one-time stat is fine. A methodology the brand uses every engagement is better.
