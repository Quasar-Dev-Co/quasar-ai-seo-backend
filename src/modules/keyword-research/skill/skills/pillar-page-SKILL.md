---
name: dutch-seo-pillar-page
description: Write, structure, or review Dutch-language SEO pillar pages (cornerstone/E-E-A-T anchor content) for local-service, real estate, or expat-focused websites. Use this whenever the user gives a "MASTER TEMPLATE — Pillar Page" brief, asks for a "pillar pagina", "cornerstone content", or "pillar artikel" in Dutch, or asks to write/rewrite/review a Dutch pillar page as a "Senior Dutch SEO Editor". Also use this when the user wants a native-Dutch article that must be answer-first, AI-Overview-quotable, and free of AI-sounding filler — this skill contains a checklist of specific AI-tics to avoid, learned from real editorial review cycles. Trigger even if the user doesn't say "pillar" explicitly but describes: a canonical entity, quick facts table, table of contents with jump links, multiple H2 sections each linking to a cluster page, a comparison table, a trust/quote section, FAQ, and a non-generic CTA.
---

# Dutch SEO Pillar Page

A pillar page is the top-level "cornerstone" article in a topic cluster: one authoritative page that owns the broad, navigational/trust search intent, and links out to narrower cluster pages that each own one specific question or sub-topic. This skill captures the exact structure, writing rules, and quality bar developed and refined over several real review cycles.

## When to use this vs. the cluster-page skill

- **Pillar page**: broad canonical entity (e.g. "Nederlandstalige makelaar Costa del Sol gratis"), navigational/trust intent, solution-aware buyer stage, links *down* to several cluster pages.
- **Cluster page**: one narrow, PAA-style question or topic (e.g. "Kosten van wonen aan de Costa del Sol"), informational or transactional intent, links *up* to the pillar and *sideways* to 1–2 related clusters.

If the brief says "Cluster" anywhere, use the sibling skill `dutch-seo-cluster-page` instead.

## Step 1 — Parse the brief

Every brief typically hands you:
- **Canonical Entity** — the exact phrase the H1 must contain (e.g. "Nederlandstalige makelaar Costa del Sol gratis")
- **Page Title** (meta title) — may differ slightly from the canonical entity; if so, weave the canonical entity into the H1 anyway, don't just copy the meta title verbatim into H1 if it drops the entity
- **Search Intent / Journey Stage** — usually Navigational/Trust, Solution-aware
- **List of cluster pages** — these become your H2-level internal links; note whether each has a real URL or is still a placeholder
- **Mandatory EAV entities** — a short list (e.g. NIE, hypotheek, notaris, belastingen, tijdlijn) that MUST each get real coverage, not just a passing mention

If the canonical entity and the given Page Title conflict, don't silently pick one — either blend them into an H1 that satisfies both, or flag the mismatch to the user.

## Step 2 — Structure (fixed order, don't skip sections)

1. **H1** — must contain the canonical entity near-verbatim.
2. **Answer-First Introduction** (2–4 sentences) — answers who / why different / for whom / USP directly, written so an AI Overview or ChatGPT could quote it as-is. No throat-clearing, no "In today's world..." style openers.
3. **Quick Facts** — table or bullets: Service, Kosten, Regio, Ondersteuning, Taal (adapt columns to the domain).
4. **Table of Contents** — one jump link per H2. **Check this against the actual H2 list before finishing** — a TOC missing an H2 is one of the most common defects found in review (it happened twice in this project's history).
5. **H2 sections** — one per major entity/topic. Each H2 gets a short answer paragraph, then a link to the relevant cluster page. Never compare this page's business/brand directly against another named competitor pillar page inside the article body.
6. **Comparison table** — compare something genuinely useful (self-service vs. guided, or region vs. region), not a thin filler table. Never make it a head-to-head brand-vs-brand comparison.
7. **Trust section** — one quote from the named expert, a short "Why [Brand]" paragraph, and a link to that expert's author page.
8. **FAQ** — 3–6 questions.
9. **CTA** — never generic "Contact us." Frame it as the specific next action (e.g. "Boek een gratis adviesgesprek met [Naam]").
10. **Schema block** — Article, FAQPage, Person (with `jobTitle` and `worksFor` for the named expert), as a JSON-LD code block at the bottom, with `dateModified`.

## Step 3 — Dutch native-quality writing rules

- Write **directly in Dutch**. Never draft in English and translate — think in Dutch from the first sentence.
- Sentence-length mix: ~20% short (<12 words), ~60% medium (15–25 words), a few long/complex (25+ words). Vary it — don't let every paragraph fall into the same rhythm.
- Conversational tone: *je/u* (pick one register and stay consistent across the whole site), direct address, occasional rhetorical question — but see the "one question max per section" rule below.
- 8th–9th grade reading level. No jargon without a plain-language gloss.

## Step 4 — Banned patterns (real AI-tics found in review, avoid proactively)

These are not hypothetical — every one of these was caught in a real editorial pass on this project. Check your own draft against this list *before* presenting it, not just when asked to review.

| Pattern | Why it's a problem | Fix |
|---|---|---|
| Stacked rhetorical questions ("Waarom X? ... Voor wie Y?") | Reads as a checklist, not prose; weakens AI-Overview quotability | Keep max **one** rhetorical question per section; answer the rest as direct statements |
| "Dit/Dat is precies waar(om) ... zit/ligt" | Generic filler-closer that restates the previous sentence without adding information | Cut it, or replace with a concrete detail/example |
| Repeated "Geen X, maar Y" antithesis | Fine once; a repeated tic across 2–3 sections reads as templated | Use once max per article; vary the contrast structure elsewhere |
| Vague hedge phrasing ("scoren op een of meer van deze punten net iets minder") | Sounds like AI avoiding commitment | Replace with a concrete, falsifiable claim |
| Convoluted stacked relative clauses (translated-feel) | Native Dutch rarely nests clauses this way | Split into two shorter sentences |
| Three consecutive "Wilt u...? / Overweegt u...? / Wilt u...?" link-outs in a closing section | Mechanical rhythm | Keep one question, convert the rest to direct statements |
| Fabricated/unverifiable stats ("ervaring met honderden aankopen") | E-E-A-T risk — undermines trust if untrue or unverifiable | Only use numbers you can actually defend, or remove the number and keep the qualitative claim |
| Reusing the exact same stock sentence across multiple pages on the same site (e.g. "niet afhankelijk van een vertaal-app") | Cross-page duplicate content, reads as templated once a reader/reviewer sees several pages | Write a fresh, page-specific version of the same point each time |
| Presenting volatile figures (tax %, prices, timelines) with no freshness signal | Legal/financial content ages; stale numbers hurt E-E-A-T | Add a visible "Laatst gecontroleerd: [maand jaar]" line near the top when the page contains prices, tax rates, or legal thresholds |

## Step 5 — Internal linking checklist

- **Upward**: none for a pillar page (it *is* the top).
- **Downward**: every H2 that maps to a listed cluster page must link to it, using the cluster's actual title as anchor text where possible.
- **Trust section**: link the expert's name/quote to their author page.
- If a cluster URL isn't provided yet, use `(#)` as a placeholder — but explicitly flag to the user, in your closing message, exactly which links are still placeholders before they publish.

## Step 6 — Output & delivery

- Write as a single markdown file (`create_file`), with the meta title and primary keyword as an HTML comment at the top of the file.
- Use `str_replace` for edits after review, not full-file regeneration — this keeps the diff visible and avoids accidentally reintroducing an already-fixed issue.
- Deliver with `present_files`, then a short prose summary (not a report) of what was covered and what the user still needs to supply (real URLs, verified stats/experience numbers, and the generated images themselves once the prompts have been run through an image model).

## Step 7 — Image prompts (featured + in-content)

A pillar page needs image prompts for **one featured/hero image** and typically **two in-content images**, ready to hand to an image-generation model (GPT Image, DALL-E, Midjourney, etc.). Write these as a dedicated `## Image Prompts` section near the bottom of the markdown file (after the CTA, before or after the schema block), and mark exactly where each image belongs in the body with a short inline placeholder comment, e.g. `<!-- IMAGE: featured -->` right under the H1, and `<!-- IMAGE: in-content-1 -->` / `<!-- IMAGE: in-content-2 -->` right after the H2 headings they illustrate. This way the article itself shows the layout, and the prompts section is a clean copy-paste block for whoever runs the image model.

**Placement rule of thumb:** the featured image sits at the very top (under the H1, above the intro, or as the OG/social image — specify which). In-content image #1 goes roughly a third of the way through the article, next to the H2 that best represents the core service/process. In-content image #2 (if used) goes roughly two-thirds through, often near the trust section or a specific benefit-driven H2. Never place an image inside the FAQ or directly on top of a table.

For each prompt, specify these fields explicitly — vague prompts produce generic stock-photo results:

- **Subject & setting** — concrete and specific to this article's topic/location, not a generic description
- **Style & mood** — e.g. photorealistic editorial photography vs. illustration; match the brand's existing tone
- **Color palette** — 2–3 anchor colors tied to the brand or region
- **Composition** — where the empty/negative space for text should be, so the model doesn't cram text over busy detail
- **Text overlay** — the exact short text to render (ideally 3–7 words), plus font style and placement. Image models still render embedded text unreliably; expect to regenerate a few times, or generate without text and add it in a design tool afterward if reliability matters more than speed — mention this fallback to the user, but default to including the text-overlay instruction since that's the deliverable being asked for.
- **Aspect ratio** — 1200×630 (social/OG) for the featured image; 4:3 or 1:1 for in-content images, adjusted to the site's layout
- **Negative constraints** — no watermarks, no real brand logos, no copyrighted characters, no illegible background signage/text, no real identifiable faces (angle away or crop instead)

### Prompt template

```
FEATURED IMAGE PROMPT
Subject: [specific scene tied to the article topic]
Setting: [location/context]
Style: [photorealistic editorial photography / warm lifestyle photography / etc.]
Color palette: [2-3 colors]
Composition: [where the empty space for text should sit]
Text overlay: "[exact short text, 3-7 words]" — bold [font style], high-contrast [color], placed [position]
Aspect ratio: 1200x630
Avoid: watermarks, logos, real brand names, copyrighted characters, illegible background text, real identifiable faces
```

```
IN-CONTENT IMAGE PROMPT (place after H2: "[H2 title]")
Subject: [specific scene tied to this H2's topic]
Setting: [location/context]
Style: [match featured image style for consistency]
Color palette: [2-3 colors, consistent with featured image]
Composition: [negative space placement]
Text overlay: "[short 2-5 word label, or 'none']"
Aspect ratio: 4:3 (or 1:1)
Avoid: watermarks, logos, real brand names, copyrighted characters, illegible background text, real identifiable faces
```

### Worked example (Quasar Living pillar page)

**Featured image prompt:**
```
Subject: A modern white-washed Mediterranean apartment building with large balconies, palm trees in the foreground, sea visible in the background
Setting: Costa del Sol coastline near Marbella, golden-hour light
Style: photorealistic editorial real-estate photography, warm and inviting, slightly wide-angle
Color palette: warm terracotta, whitewashed walls, deep sea blue, golden light
Composition: subject occupies the right two-thirds; open sky and negative space on the left third for text
Text overlay: "Gratis Nederlandstalige Makelaar" — bold modern sans-serif, white text with a soft dark shadow, left-aligned in the negative space
Aspect ratio: 1200x630
Avoid: watermarks, real estate agency logos, readable street signage, real identifiable people, copyrighted architecture
```

**In-content image #1** (place after H2 "Hoe begeleiden wij Nederlandse kopers?" / "Hoe verloopt het aankoopproces?"):
```
Subject: A couple reviewing property documents at a table with a laptop and a small stack of paperwork, an advisor gesturing toward a page
Setting: bright, modern office interior with large windows, soft Mediterranean daylight
Style: photorealistic, natural lighting, candid lifestyle photography, matches featured image tone
Color palette: neutral whites and warm wood tones, soft blue accent
Composition: subjects centered-left, clear negative space top-right for the label
Text overlay: "Van bezichtiging tot sleutel" — bold sans-serif, dark navy text on a light background block
Aspect ratio: 4:3
Avoid: watermarks, visible logos, legible personal document details, real identifiable faces (angle away from camera or crop)
```

**In-content image #2** (place near the trust section):
```
Subject: A friendly local advisor shaking hands with a couple outside a whitewashed villa with a terracotta roof
Setting: residential Costa del Sol street, midday soft light, palm trees and blue sky
Style: photorealistic lifestyle photography, warm and approachable
Color palette: warm terracotta, white walls, green palm foliage, blue sky
Composition: subjects centered, some sky negative space at the top for a short label if needed
Text overlay: "none" (let the quote block below carry the message instead)
Aspect ratio: 4:3
Avoid: watermarks, logos, real identifiable faces, copyrighted architecture, text on background signage
```

## Worked example (condensed)

Given a brief for a fictional Dutch-speaking ski-chalet rental agency in the French Alps:

```
Canonical Entity: Nederlandstalige chaletverhuur Franse Alpen
```

**H1:** `Nederlandstalige chaletverhuur in de Franse Alpen`

**Intro (answer-first):**
> Op zoek naar een Nederlandstalig verhuurkantoor voor een chalet in de Franse Alpen? Alpine Retreats begeleidt Nederlandse en Belgische huurders van boeking tot check-out, met een lokaal team dat zelf in de regio woont. Deze service is bedoeld voor gezinnen en groepen die zonder taalbarrière willen boeken en ter plekke iemand willen kunnen bellen als er iets misgaat.

**One H2, following the pattern:**
> ## Hoe verloopt het boekingsproces?
> **[short answer]** U boekt eerst vrijblijvend een optie, ontvangt daarna een Nederlandstalig huurcontract, en betaalt in twee termijnen: een aanbetaling en het restant zes weken voor aankomst.
> [elaboration paragraph...]
> Meer over annuleringsvoorwaarden leest u in onze gids [Annuleren en verzekeren van uw chaletboeking](#).

This same skeleton — canonical entity in H1, answer-first intro, quick facts, TOC, entity-driven H2s linking to clusters, comparison table, trust quote linked to author page, FAQ, specific CTA, schema — transfers directly to any local-service or expat-facing niche: legal advisors, moving companies, language schools, etc. Swap the entities and cluster list; keep the skeleton and the banned-patterns checklist.

## Reusable review checklist (10 criteria)

When asked to review a pillar page as a "Senior Dutch SEO Editor", check in this order, and **rewrite only the sections that fail** — never regenerate the whole article unless multiple sections fail:

1. **Native Dutch quality** — read for translated-feel, stacked clauses, stock phrases.
2. **SEO** — does the H1 actually contain the canonical entity/primary keyword near-verbatim? Does the TOC match every H2 that exists?
3. **Search intent** — does the page match navigational/trust intent, or does it drift into something else?
4. **Helpful content** — is every claim something a reader could act on, or is there padding?
5. **AI Overview readiness** — is the intro and each short-answer quotable as a standalone sentence?
6. **E-E-A-T** — is the expert quote specific and linked to a real profile? Are any numeric claims defensible? Does volatile info have a freshness note?
7. **Readability** — sentence-length mix, no mechanical rhythm (check especially the closing/CTA section for repeated question stacking).
8. **Internal linking** — upward/downward/sideways links all present and pointed at the right anchor text.
9. **Entity coverage** — every mandatory EAV entity has real, substantive coverage, not a token mention.
10. **AI-generated-sounding sentences** — run the banned-patterns table above against the draft line by line.

Present findings as a compact table (criterion → verdict → one-line reason), then apply fixes with `str_replace`, then re-present the file. End with a short note on what's still a placeholder or unverified and needs the user's input before publishing.
