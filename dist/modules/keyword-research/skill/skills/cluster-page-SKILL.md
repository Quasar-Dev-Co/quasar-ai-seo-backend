---
name: dutch-seo-cluster-page
description: Write, structure, or review Dutch-language SEO cluster pages — narrow, PAA/question-based supporting articles that link up to a pillar page — for local-service, real estate, or expat-focused websites. Use this whenever the user gives a "MASTER TEMPLATE — Cluster Page" brief, asks for a "cluster pagina", an "FAQ hub", or a "cluster artikel" in Dutch, or asks to write/rewrite/review a Dutch cluster page as a "Senior Dutch SEO Editor". Trigger even without the word "cluster" if the brief describes: a primary keyword the H1 must match, an answer-first opener, several question-shaped H2s each with a short bolded answer plus explanation, a table/list, an original quote or data point, a mini-FAQ, links up to a pillar and sideways to related pages, and an intent-specific CTA (informational = read more/newsletter, transactional = book a free consult).
---

# Dutch SEO Cluster Page

A cluster page is a narrow, single-topic article that answers one People-Also-Ask-style question cluster in depth, links *up* to its pillar page, and links *sideways* to one or two related clusters. Unlike a pillar page, it does not try to cover a whole topic — it fully answers its specific question set and stops.

## When to use this vs. the pillar-page skill

- **Cluster page**: one narrow keyword/question set (e.g. "vragen nieuwbouw kopen Costa del Sol", "kosten van leven Costa del Sol", "appartement kopen Torremolinos Nederlands"). Can be Informational *or* Transactional intent.
- **Pillar page**: the broad, top-level page the cluster links up to. If the brief says "Pillar" instead of "Cluster", use the sibling skill `dutch-seo-pillar-page`.

## Step 1 — Parse the brief

Every brief typically hands you:
- **Article Title** — usually doubles as the H1 base
- **Pillar Page Article** — the upward link (real URL if given, else placeholder)
- **Other Cluster Page Articles** — the pool to pick 1–2 sideways links from; pick the ones actually relevant to the content, don't force all of them in
- **Primary Keyword** — the H1 must match this near-verbatim; this is a common failure point, check it explicitly before finishing
- **Search Intent** (Informational or Transactional) and **Buyer Journey Stage** — determines the intro style and the CTA
- **Entity (EAV)** — the specific sub-topics/entities that must each get a dedicated H2

## Step 2 — Structure (fixed order)

1. **H1** — near-exact match to the primary keyword, not just the article title if the two differ.
2. **Answer-First Introduction** — no throat-clearing. **If the intent is Transactional, open with "Ja" or "Nee."**
3. **Question-based H2s** — phrase each H2 as a real search question (PAA/Reddit/forum style). Under each H2:
   - A **bolded ~40-word short answer** (`**Kort antwoord:** ...`) that stands alone as an AI-Overview-quotable snippet.
   - A short elaboration paragraph — only as long as needed to fully answer the question. **Do not pad to hit a word count.** If the answer is complete in 60 words, stop there.
4. **At least one table or bullet list** (the brief sometimes asks for both explicitly — check).
5. **Original element** — an expert quote, a real observation, or genuine data. Never a stock line reused from another page on the same site (see banned patterns below). Link the expert's name to their author page.
6. **Mini FAQ** — 2–4 extra questions, answered in 1–2 sentences each, no bolded short-answer format needed here (that's for the main H2s).
7. **Internal links**:
   - Upward: 1 link to the pillar page.
   - Sideways: 1–2 links to genuinely related cluster pages (not every cluster in the list).
   - Money page: only add a link toward a transactional/booking page if the intent naturally goes there.
8. **CTA** — matches the stated intent:
   - Informational → "Lees meer" / newsletter-style, pointing to the pillar or a sibling cluster.
   - Transactional → "Boek een gratis adviesgesprek" or equivalent, never a generic "Neem contact op."
9. **Schema block** — Article (with `dateModified`) + FAQPage, as JSON-LD at the bottom.

## Step 3 — Writing rules

Same native-Dutch quality bar as the pillar-page skill: write directly in Dutch, 20/60/20 sentence-length mix, 8th–9th grade readability, conversational *je/u*. The **length policy is stricter here than on a pillar page**: write until the question is genuinely, fully answered — do not add sentences just to reach a target word count. A complete 700-word article beats a padded 1,200-word one.

## Step 4 — Banned patterns

Identical checklist to the pillar-page skill (stacked rhetorical questions, "Dit is precies waarom...", repeated "Geen X maar Y", vague hedges, convoluted translated-feel clauses, three consecutive question-led link-outs, fabricated stats, reused stock sentences across pages, stale volatile figures with no freshness note). Two cluster-specific additions:

| Pattern | Why it's a problem | Fix |
|---|---|---|
| Redundant meta-commentary ("Dit is een van de meest gestelde vragen...") | States the obvious — the reader is already reading it as an FAQ answer | Delete; go straight to the substance |
| Legal/tax/financial figures stated with total confidence and no regional/temporal caveat | These figures are genuinely YMYL — a wrong or dated number causes real harm and hurts trust | Add one caveat sentence ("gelden voor [regio]; kunnen wijzigen" or "raadpleeg een adviseur voor uw situatie") right where the figure appears |

## Step 5 — Entity and question coverage

- Map every mandatory EAV entity to at least one dedicated H2 — don't bury an entity as a side mention inside an unrelated H2.
- Aim for genuine PAA-style questions: phrase H2s the way someone would actually type them into a search bar or ask on a forum, not as a topic label. ("Hoeveel kost een zorgverzekering als expat in Spanje?" — not "Zorgverzekering: kosten en info.")
- For an FAQ-hub-style cluster explicitly asked to bundle many PAA questions, target the requested range (e.g. 15–20) but never pad past a genuinely complete answer set just to hit the number.

## Step 6 — Output & delivery

Same as the pillar-page skill: single markdown file with meta title/primary keyword as an HTML comment header, `str_replace` for post-review fixes, `present_files` to deliver, short prose summary (not a report) noting placeholder links, any figures the user should verify, and that the images still need to be generated from the prompts and dropped into the marked placeholder spots.

## Step 7 — Image prompts (featured + in-content)

Cluster pages are shorter than pillar pages, so they typically need just **one featured/hero image** and **one in-content image**, not two — add a second in-content image only if the article is genuinely long (past ~1,200 words) or has two clearly distinct visual sub-topics. Write both as a `## Image Prompts` section near the bottom of the file, and mark their placement in the body with inline comments: `<!-- IMAGE: featured -->` under the H1, and `<!-- IMAGE: in-content-1 -->` after the H2 roughly a third to halfway through the article — usually the H2 that best represents the page's core question, not the first or last one.

Use the same field checklist as the pillar-page skill: subject & setting, style & mood, color palette, composition (leave negative space for text), exact short text overlay (3–7 words, expect to regenerate if the model garbles it — or generate text-free and overlay in a design tool as a fallback), aspect ratio (1200×630 for featured, 4:3/1:1 for in-content), and negative constraints (no watermarks/logos/real faces/copyrighted material/illegible signage).

### Worked example (nieuwbouw FAQ cluster page)

**Featured image prompt:**
```
Subject: A newly built modern apartment complex with a shared pool, clean white architecture, under construction scaffolding visible on one wing
Setting: Costa del Sol new-build development, bright midday sun
Style: photorealistic architectural/real-estate photography, crisp and aspirational
Color palette: white and light grey architecture, blue pool water, green landscaping
Composition: building fills the right two-thirds; sky negative space on the left third for text
Text overlay: "Nieuwbouw Kopen: Veelgestelde Vragen" — bold modern sans-serif, white text with dark shadow, left-aligned
Aspect ratio: 1200x630
Avoid: watermarks, developer logos, readable signage, real identifiable people, copyrighted building designs
```

**In-content image** (place after H2 "Welke garanties heb ik bij aankoop van nieuwbouw in Spanje?"):
```
Subject: Close-up of hands signing a document at a desk, with architectural floor plans and a bank guarantee document visible nearby
Setting: bright modern office, notary or advisor's desk
Style: photorealistic, natural light, shallow depth of field
Color palette: neutral whites and warm wood tones, soft blue accent matching the featured image
Composition: hands and papers centered-left, negative space top-right for an optional label
Text overlay: "none" (the bolded short-answer text in the article already carries the key point)
Aspect ratio: 4:3
Avoid: watermarks, legible personal/financial details on the documents, visible logos, real identifiable faces
```

## Worked example (condensed)

Brief: cluster page for the same fictional chalet-rental business, "Veelgestelde vragen: chalet huren in de Franse Alpen", primary keyword `vragen chalet huren Franse Alpen`, entity list: annulering, verzekering, skipas, aankomsttijden.

**H1:** `Veelgestelde vragen: chalet huren in de Franse Alpen`

**Intro:**
> Een chalet huren in de Franse Alpen vraagt om een andere planning dan een hotelboeking: u regelt vaak zelf de annuleringsverzekering, de skipas en de aankomsttijd. Hieronder vindt u antwoord op de vragen die huurders ons het vaakst stellen.

**One H2, following the pattern:**
> ## Kan ik mijn chaletboeking kosteloos annuleren?
> **Kort antwoord:** Tot zes weken voor aankomst kunt u kosteloos annuleren. Daarna geldt een oplopend percentage van de huursom, tenzij u een annuleringsverzekering heeft afgesloten.
> [elaboration...]
> Meer over de voorwaarden leest u in [Annuleren en verzekeren van uw chaletboeking](#).

This structure — question-shaped H2s, bolded short answer + elaboration, table/list, one genuine quote linked to a real profile, mini-FAQ, up/sideways links, intent-matched CTA — transfers to any niche with a real PAA question set: legal services, healthcare navigation, moving/relocation, education consultancies, etc.

## Reusable review checklist (10 criteria)

Same ten criteria as the pillar-page skill, applied to cluster-page specifics:

1. **Native Dutch quality** — stock phrases reused from other pages on the site are a cluster-specific red flag; cluster pages are numerous, so repetition compounds fast.
2. **SEO** — H1 vs. primary keyword match; check for keyword cannibalization against sibling clusters.
3. **Search intent** — informational vs. transactional opener and CTA actually match the stated intent.
4. **Helpful content** — every H2 fully answers its question without padding.
5. **AI Overview readiness** — every bolded short answer is quotable standalone.
6. **E-E-A-T** — quote linked to a real profile; YMYL figures (tax, legal, medical, financial) carry a caveat.
7. **Readability** — no mechanical rhythm, especially in the "meer lezen" closing section.
8. **Internal linking** — upward to pillar, 1–2 relevant sideways links, not the whole cluster list dumped in.
9. **Entity coverage** — every mandatory entity has its own H2, not a passing mention.
10. **AI-generated-sounding sentences** — check against both the shared banned-patterns table and the two cluster-specific additions above.

Present as a compact table, fix only the failing rows with `str_replace`, re-present, and close with a short note on placeholders/figures still needing the user's verification.
