---
name: skill-navigator
description: Recommend the right skill from the ESSHEO AI Visibility plugin for any AI visibility task the user is facing. Use when the user isn't sure which skill to use, asks which skill to run for a specific situation, wants a guided path through the plugin, or asks for help orchestrating multiple skills.
---

# Skill Navigator

A meta-skill that recommends the right skill from the plugin for any AI visibility task. Acts like a triage layer so the user never has to memorize all 25 skills.

## How It Works

The user describes what they're trying to do. This skill maps the task to one or more skills in the plugin and gives the user a sequenced path.

## Task-to-Skill Map

### Setup tasks

- "I just installed the plugin" → Run `/bootstrap` command
- "I want to set up my brand context" → `/bootstrap`
- "I need to define my buyer queries" → `/bootstrap` (then `buyer-query-harvester` to expand)

### Audit a single page

- "Audit this page for AI visibility" → `aeo-page-audit`
- "Quick check if this page is AI-ready" → `geo-readiness-check`
- "Why isn't this page getting cited" → `content-liftability-audit`
- "Check if AI engines can extract answers cleanly" → `content-liftability-audit`
- "Audit the brand-entity signals on this page" → `entity-signal-audit`
- "Audit the structure (H1, H2, answer paragraphs)" → `answer-engine-structure-audit`
- "Check if AI crawlers can read this JS-rendered page" → `javascript-rendering-audit`

### Schema tasks

- "Build LocalBusiness schema" → `local-business-schema-builder`
- "Build FAQ schema" → `faq-schema-builder`
- "Build Service schema for this service page" → `service-schema-builder`
- "Build Article schema for this blog post" → `article-schema-builder`
- "Build the Organization schema for our homepage" → `organization-schema-builder`

### Content optimization tasks

- "Rewrite the opening of this page" → `answer-rewriter`
- "Generate an FAQ section" → `faq-block-generator`
- "Find what citation magnets to add" → `citation-magnet-content`
- "Plan a topical cluster for this category" → `topical-cluster-mapper`
- "Create a named methodology or quotable framework" → `authority-quote-builder`

### Competitive and research tasks

- "Find where competitors get cited and we don't" → `ai-citation-gap-analysis`
- "Mine buyer queries for AI search" → `buyer-query-harvester`
- "Scan a specific competitor's AI visibility" → `competitor-ai-visibility-scan`
- "Set up brand mention monitoring across AI engines" → `brand-mention-monitor`

### Tracking tasks

- "Build a prompt library to track AI visibility" → `visibility-tracker-prompts`
- "Check which queries trigger Google AI Overviews" → `ai-overview-trigger-checker`
- "Track Perplexity citations specifically" → `perplexity-citation-tracker`

### Synthesis and strategy tasks

- "Turn my audit findings into a 30-day plan" → `ai-visibility-30-day-plan`
- "What should I do first" → `ai-visibility-30-day-plan` (if audits exist) or `aeo-page-audit` (if no audits yet)
- "I'm not sure where to start" → Run `/bootstrap`, then `geo-readiness-check` on the homepage, then return to this skill

## Output Format

When the user asks for help finding the right skill:

```
TASK: [restate what the user is trying to do]

RECOMMENDED SKILL(S):
1. [skill name] — [one sentence on why]
2. [skill name] — [one sentence on why, if multiple apply]

SUGGESTED SEQUENCE:
[If multiple skills apply, list them in order. Otherwise just the one.]

PREREQUISITE FILES (if any):
- brand.md (from /bootstrap)
- icp.md (from /bootstrap)
- queries.md (from /bootstrap)
- competitors.md (from /bootstrap)

NEXT STEP:
[The single next action. E.g., "Run aeo-page-audit on the URL you want to audit."]
```

## Standard Sequences

Common multi-skill paths:

### New user, first session
1. `/bootstrap`
2. `geo-readiness-check` on the homepage
3. `geo-readiness-check` on the top 3 service or product pages
4. `aeo-page-audit` on the page that scored worst
5. Apply fixes using the relevant content optimization or schema skill
6. Re-run `aeo-page-audit` to verify

### Quarterly tracking cycle
1. `visibility-tracker-prompts` on top 15-20 queries
2. `perplexity-citation-tracker` on the same queries
3. `ai-overview-trigger-checker` on the same queries
4. `ai-citation-gap-analysis` synthesizing the above
5. `ai-visibility-30-day-plan` to translate gaps into next quarter's action list

### Competitive response cycle
1. `competitor-ai-visibility-scan` on the top 2-3 competitors
2. `ai-citation-gap-analysis` cross-referenced with the scan
3. `ai-visibility-30-day-plan` to plan the response

## Rules

- Recommend one or two skills, not five. Decision fatigue kills execution.
- If the user describes something the plugin doesn't cover, say so. Don't force-fit a skill.
- For ambiguous requests, ask one clarifying question, then recommend.
