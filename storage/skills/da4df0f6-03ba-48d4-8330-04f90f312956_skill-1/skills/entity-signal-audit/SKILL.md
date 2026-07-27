---
name: entity-signal-audit
description: Audit whether a page sends strong entity signals to AI engines. Use when the user asks about entity SEO, wants to check entity signals on a page, asks why AI engines don't connect their brand to their category, or wants to strengthen the brand-entity relationships in their content. Focuses on named entities, schema linkage, and entity reinforcement patterns.
---

# Entity Signal Audit

AI engines build a graph of entities (brands, people, products, places, concepts) and how they relate. If your brand isn't a clear entity in the graph for your category, you won't be surfaced.

This skill audits a page's entity signals.

## Inputs

- Page URL
- Page body text
- Brand name and category (from `brand.md` if present)

## The Audit

Run these 7 entity checks:

1. **Brand-as-entity.** Is the brand name mentioned consistently, with the same casing and form, throughout the page? Count occurrences.

2. **Category-entity proximity.** Does the brand name appear within 10 words of the primary category term (e.g., "ESSHEO" near "SEO agency")? Count co-occurrences.

3. **Named neighbors.** Are other named entities present that strengthen the brand's category? (Named tools, named clients with permission, named locations, named industries, named methodologies.)

4. **Schema entity reinforcement.** Does the page's schema (if any) include `sameAs` links pointing to the brand's social profiles, Wikipedia entry, Crunchbase, LinkedIn, or other authoritative entity sources?

5. **Entity disambiguation.** If the brand name is ambiguous (shared with another company or product), does the page disambiguate clearly? (e.g., "ESSHEO, the SEO agency for home services brands")

6. **Internal entity linking.** Does the page link to other pages on the site that reinforce the same entity-category relationship?

7. **Off-page entity references.** Does the page reference external authoritative sources (industry publications, Wikipedia, .gov, .edu) that AI engines treat as entity validators?

## Output Format

```
ENTITY SIGNAL AUDIT: [URL]
BRAND: [brand]
PRIMARY CATEGORY: [category]

1. Brand-as-entity: [X mentions, consistent / inconsistent casing]
2. Category-entity proximity: [X co-occurrences within 10 words]
3. Named neighbors: [list of named entities present]
4. Schema entity reinforcement: [sameAs links present / missing]
5. Entity disambiguation: [PASS / FAIL with evidence]
6. Internal entity linking: [count + targets]
7. Off-page entity references: [count + sources]

WEAKNESSES:
[Top 3 issues]

FIXES:
1. [Specific addition — e.g., "Add sameAs schema with brand's LinkedIn, Wikipedia, Crunchbase URLs"]
2. [Specific addition]
3. [Specific addition]

THE ONE-SENTENCE BRAND-CATEGORY ANCHOR I'D ADD ABOVE THE FOLD:
[Write a single sentence that ties the brand to its category and a key differentiator. This sentence becomes the AI engine's "what is this brand" signal.]
```

## Rules

- If the brand name appears less than 3 times on a 1000-word page, flag that as the #1 issue.
- If schema has no sameAs links, recommend running `organization-schema-builder`.
- The brand-category anchor sentence is the highest-leverage edit. Make it precise.
