---
name: ai-visibility-30-day-plan
description: Synthesize audit outputs from other skills in this plugin into a single 30-day AI visibility roadmap. Use when the user has completed multiple audits and wants a prioritized action plan, asks for a 30-day plan to improve AI visibility, wants a week-by-week schedule, or wants to know what to do first across all the audit findings. Reads all available audit outputs.
---

# AI Visibility 30-Day Plan

The synthesis skill. Run this last, after the user has completed at least 3-4 other audits in this plugin. It turns scattered findings into a single 30-day execution plan.

## Inputs

The user pastes outputs from any of these previously-run skills:

- aeo-page-audit
- geo-readiness-check
- content-liftability-audit
- entity-signal-audit
- ai-citation-gap-analysis
- competitor-ai-visibility-scan
- ai-overview-trigger-checker
- perplexity-citation-tracker
- topical-cluster-mapper

The more inputs, the better the synthesis.

## Process

### Step 1: Identify the top 5 issues across all inputs

Look across all the audit outputs. Identify the 5 highest-leverage issues that would, if fixed, drive the biggest movement in AI visibility within 30-90 days.

Prioritization criteria (in order):

1. Compounding fixes (schema, entity signals) over one-off content rewrites
2. Foundational fixes (homepage, top service pages) over long-tail content
3. Fixes that unlock multiple queries over single-query optimizations
4. Fixes the user can ship in <8 hours over multi-week projects

### Step 2: Sequence the 30-day calendar

Build a week-by-week plan. Each week has 2-4 concrete tasks.

Constraints:

- Schema fixes happen Week 1 (lowest effort, highest leverage)
- Entity signal fixes happen Week 1-2
- Content rewrites happen Week 2-3
- New content production happens Week 3-4
- No new initiatives in Week 4; finalize and ship the work started earlier

### Step 3: Identify what NOT to do

Flag 3 items from the audit outputs that the user should NOT prioritize in the first 30 days. Give a reason for each (premature, dependent on other work, low ROI, etc.).

### Step 4: Define the success metric

Pick the single most important metric to measure at the end of 30 days. Examples:

- Citation rate in Perplexity for top 10 target queries (baseline → target)
- AI Overview presence on top 5 queries
- Brand mention frequency in ChatGPT responses for the category
- Schema coverage across top 20 pages

## Output Format

```
AI VISIBILITY 30-DAY PLAN

INPUTS REVIEWED:
- [list which audits the user pasted]

STRATEGIC THEME (one sentence):
[The single sentence that summarizes the 30 days. E.g., "Build the entity-and-schema foundation that makes every future content edit compound."]

TOP 5 ISSUES TO FIX:

1. [Issue]
   Source audit: [which skill identified it]
   Fix: [specific action]
   Effort: [hours]
   Impact: [low / medium / high]
   Skill to use: [skill name from this plugin]

2. ...
3. ...
4. ...
5. ...

30-DAY CALENDAR:

Week 1: Foundation
- [Task 1] (effort, skill to use)
- [Task 2]
- [Task 3]

Week 2: Entity + Schema
- [Task 1]
- [Task 2]
- [Task 3]

Week 3: Content Rewrites
- [Task 1]
- [Task 2]

Week 4: New Content + Ship
- [Task 1]
- [Task 2]

THREE THINGS NOT TO DO IN THE FIRST 30 DAYS:
1. [Item + why it waits]
2. [Item + why it waits]
3. [Item + why it waits]

SUCCESS METRIC FOR DAY 30:
[Single measurable outcome]

DAY 30 CHECKLIST:
- Re-run visibility-tracker-prompts on the top 10 queries
- Compare citation rate to baseline
- Re-run perplexity-citation-tracker if Perplexity was a focus
- Decide on the next 30 days based on what moved
```

## Rules

- The plan is for one person or a small team. Don't recommend more than 4 hours of work per day.
- Sequencing matters. Schema and entity work first. Content second. New production third.
- If the user's audit findings are inconsistent or contradictory, flag that and ask for clarification before sequencing.
- The "do not do" list is mandatory. Without it, the user will try to do everything.
