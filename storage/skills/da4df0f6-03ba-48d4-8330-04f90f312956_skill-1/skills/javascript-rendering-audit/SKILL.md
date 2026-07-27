---
name: javascript-rendering-audit
description: Check whether a page's key content is in raw HTML or hidden behind JavaScript rendering. Use when the user wants to verify their content is crawlable by AI engines, asks about JavaScript SEO, wants to check if Perplexity or ChatGPT can read their content, is troubleshooting why AI engines aren't citing a JS-heavy site, or is auditing a single-page application or React/Next.js/Vue site for AI visibility.
---

# JavaScript Rendering Audit

Most AI engines fetch pages and read the raw HTML. They do not execute JavaScript the way Googlebot does. If your content lives in client-rendered JavaScript, AI engines will miss it.

This skill audits whether a page's key content is in the raw HTML or hidden behind JS rendering.

## Inputs

- Page URL
- A snippet of the page body text the user expects AI engines to read
- (Optional) The page's framework if known (React, Next.js, Vue, Angular, plain HTML, WordPress, etc.)

## The Audit Process

Walk the user through these checks. Do not attempt to fetch URLs yourself unless explicitly asked.

### Check 1: Raw HTML inspection

Tell the user to do this manually:

1. Open the page URL in a browser.
2. Right-click → View Page Source. (Not Inspect. View Source.)
3. Search for a unique phrase from the page body using Ctrl+F or Cmd+F.

If the phrase is found in View Source: PASS.
If the phrase is NOT in View Source but appears on the rendered page: FAIL. The content is JavaScript-rendered.

Ask the user to report the result.

### Check 2: Critical content audit

For each of these page elements, ask the user to confirm whether it appears in View Source:

- The H1
- The primary answer paragraph (the page's "this is what we do" or "this is the answer" copy)
- Any FAQ content
- The brand name and category descriptor (e.g., "[Brand] is a [category] in [location]")
- Schema (application/ld+json blocks)

### Check 3: Framework-specific risk

Based on the framework:

- **Plain HTML / WordPress / static sites:** Low risk. Content is usually in raw HTML.
- **Next.js with SSR or SSG:** Should be fine. Verify with Check 1.
- **Next.js with client-side rendering only:** High risk.
- **React/Vue/Angular SPAs without SSR:** High risk.
- **Webflow, Shopify, Squarespace:** Usually fine for core content. Verify dynamic sections.

## Output Format

```
JAVASCRIPT RENDERING AUDIT: [URL]
FRAMEWORK: [framework if known]

Check 1 (Raw HTML inspection): PASS / FAIL — [evidence the user reported]
Check 2 (Critical content audit):
  - H1: PASS / FAIL
  - Primary answer: PASS / FAIL
  - FAQ: PASS / FAIL / NOT PRESENT
  - Brand-category descriptor: PASS / FAIL
  - Schema: PASS / FAIL / NOT PRESENT
Check 3 (Framework risk): LOW / MEDIUM / HIGH

VERDICT: [READABLE / PARTIALLY READABLE / HIDDEN]

FIX RECOMMENDATIONS:
- If HIDDEN: Implement SSR (server-side rendering) or SSG (static site generation). Critical content must be in the initial HTML response.
- If PARTIALLY READABLE: Identify which sections are JS-rendered and prerender or move them to server-rendered components.
- If READABLE: No action needed. Move to next audit.
```

## Rules

- Do not assume content is hidden. Ask the user to verify with View Source.
- Do not recommend "switch frameworks" as a fix. SSR or prerendering is the fix.
- If the framework is custom or unclear, ask the user to identify it before scoring risk.
