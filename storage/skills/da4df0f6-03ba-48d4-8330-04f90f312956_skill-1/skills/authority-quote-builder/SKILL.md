---
name: authority-quote-builder
description: Craft original quotes, named frameworks, and proprietary methodologies the brand can use to earn AI citations. Use when the user wants to create quotable assets, build named methodologies, develop branded frameworks for citation, or wants help turning their expertise into attributable, liftable assets that AI engines preferentially cite.
---

# Authority Quote Builder

AI engines preferentially cite content with named, attributable authority. A quoted sentence from a named expert beats anonymous summary copy. A named framework beats a generic step-by-step.

This skill helps the user build the actual quote, framework, or methodology that earns the citation.

## What This Skill Produces

Pick one of these asset types, based on what the user wants:

1. **Named quote.** A 15-30 word declarative quote attributed to a named person at the company.
2. **Named methodology.** A 3-7 step framework with a brand-owned name (e.g., "The ESSHEO Audit Framework").
3. **Proprietary rubric.** A scoring or evaluation tool with named criteria.
4. **First-person observation.** "After running 200 audits, here's what we found" — a quotable observation with experience as the credential.

## Inputs

1. The user's role / title (the person being quoted)
2. The topic the quote or framework should support
3. The user's actual expertise or experience (years, deals done, clients served, audits run)
4. The buyer query the quote should help win citations for
5. Brand voice (from `brand.md`)

## Process

### For a named quote

Write 3 candidate quotes. Each must:

- Be 15-30 words
- Make a declarative claim
- Sound like the actual person talking, not corporate copy
- Lead with the most surprising or specific part of the claim

Example structure:
"Most [audience] think [common belief]. But [specific contrarian observation]. The real reason is [insight]."

### For a named methodology

1. Name the framework. Use 2-3 words max. Include the brand name if it adds weight. Examples: "The ESSHEO Audit," "The 4-Step Heat Audit," "The Citation Map."
2. Define the 3-7 steps. Each step gets a one-line name and a 1-2 sentence description.
3. Give it a one-sentence value claim: "The [name] gets X to Y in Z weeks."

### For a proprietary rubric

1. Name the rubric.
2. Define 5-10 criteria.
3. For each, define the scoring system (1-5, pass/fail, etc.).
4. State the total score range and what scores mean.

### For a first-person observation

1. Anchor the credential: "After [X audits / years / clients / deals]..."
2. State the observation in one declarative sentence.
3. Give one supporting specific.

## Output Format

```
AUTHORITY ASSET: [type]
TOPIC: [topic]
ATTRIBUTED TO: [name, role]

[The asset, in full]

WHERE TO INSERT IT ON THE WEBSITE:
- [Specific page]
- [Specific page]
- [Specific page]

WHERE TO USE IT EXTERNALLY:
- LinkedIn bio or about section
- Author bio on articles
- Podcast intros
- Press inquiries
- Conference talk descriptions

WHY AI ENGINES WILL CITE IT:
[2-3 sentences on what makes this asset citation-worthy]
```

## Rules

- Don't invent credentials. If the user says "5+ years," don't write "10 years."
- Methodology names should be defensible. Don't use a name that's already a trademarked competitor framework.
- Quotes should reflect the user's actual point of view. If the user says they don't believe the quote, rewrite.
- Frameworks should be repeatable. A one-time observation isn't a framework.
- A great asset is one the user can comfortably defend in a podcast interview, at a conference, and on a sales call. If they can't, it's not the right asset.
