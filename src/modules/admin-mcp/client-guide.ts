import { rows } from "../portal/portal.tables.js";

// The part of quasar_guide about client data: what a complete page in the client portal needs and in
// which form. Only for apps connected through MCP for Clients Portal; keys from Settings → MCP access
// get the WordPress guide alone. Keep it in step with mcp-client-tools.ts, which checks the input.

/** The best filled-in report a client can see, as an example of a complete page. The team's own reports first. */
async function exampleSite(): Promise<string | null> {
  const count = (part: string) => `CASE WHEN jsonb_typeof(r."ai"->'${part}') = 'array' THEN jsonb_array_length(r."ai"->'${part}') ELSE 0 END`;
  const [site] = await rows<{ url: string }>(
    `SELECT s."url" FROM "PortalReport" r JOIN "PortalSite" s ON s."id" = r."siteId"
     WHERE s."active" AND r."approval" = 'approved' AND ${count("weekly")} >= 4 AND ${count("pages")} > 0 AND ${count("checks")} > 0
     ORDER BY (r."source" = 'team') DESC, ${count("weekly")} DESC, r."reportDate" DESC LIMIT 1`);
  return site?.url ?? null;
}

export async function clientGuide(): Promise<string> {
  const example = await exampleSite();
  return `# Client portal: how to add GEO and Improvements data completely

Follow this before you use geo_add_results, portal_report_upsert, create_fix or measure_speed. "site" is always the address of the client's website.

## Golden rules
1. Read first. For the client's site call portal_report_get, geo_report, list_fixes and speed_report, so you do not add things twice.${example ? ` Then call portal_report_get and list_fixes for ${example}: a complete example. Copy its form only, never its numbers, texts or goals.` : ""}
2. Only real, measured numbers: Search Console (search_console_report), Analytics (analytics_report), PageSpeed (measure_speed), checks done by hand, or numbers the user gives you. Never invent, estimate or round up a number, and never use another website's. Not measured? Leave it out and tell the user what is missing and who can supply it. 0 means "measured, and it was zero".
3. Every text the client reads in Dutch AND English, in plain words without jargon.
4. Everything you add is a draft. The client sees it only after a person approved it in Quasar → Client approvals. Always tell the user this.
5. Use only these tools for client data. Never add, change or delete rows of the Portal tables or GeoResult with db_ tools: that skips the approval, and a delete also removes what the client already sees. To take something away from a client, the user hides it in Quasar → Client approvals.
6. When you are done, check with the read tools (last section) and report counts and status.

## GEO: the page Results → AI answers
Two tools fill this page: portal_report_upsert (the figures) and geo_add_results (the checks one by one).

### portal_report_upsert: one report per website and date
A complete report has all of these. The answer's "missing" lists what is not there yet.
- report_date: the last day that was measured. All 28-day numbers end on this day.
- title { nl, en }: the main result in one sentence.
- note { nl, en }: where the numbers come from and which period they cover.
- ai.now and ai.prev: how often Google's AI answers showed the website in the 28 days up to report_date, and in the 28 days before. This is not the number of checks you did yourself. No tool here can measure it: ask the user for it. Without it do not send a report; geo_add_results works without one.
- ai.chatgpt [now, prev]: visitors via ChatGPT in the same two periods, for example sessions from chatgpt.com in analytics_report. When the website has Analytics connected, the portal shows the live number instead.
- ai.weekly: [{ start, value }], at least the last 4 weeks, oldest first, start is a Monday. The same measurement as ai.now, per week. Without it there is no chart. The client can also choose 3 or 6 months (13 or 26 weeks), so send more weeks when you have them. value null: not measured.
- ai.pages: [{ title, url, now, prev }], how often AI showed each page. The homepage must be FIRST: it is shown as "Homepage in AI answers". Without prev the portal shows a dash. prev 0 marks the page as new, so send 0 only when it was measured.
- ai.checks: [{ question, aio, gpt, google }], real questions of customers that were checked by hand. aio is Google AI, gpt is ChatGPT, google is the normal Google results. Each is null (not checked) or [status, { nl, en }], for example ["no", { "nl": "Noemt nu andere bedrijven", "en": "Names other businesses for now" }]. Status: "yes" named, "no" not named, "source" the website is the source of the answer, "top" at the top of the results.
- goals { ai, impr, clicks }: monthly goals for AI answers, seen in Google and visitors from Google. They give the line "Our goal: … per month in AI answers". portal_report_get shows the current goals. Are they missing? Ask the user for this client's own targets. Never pick them yourself and never copy another client's.
The same date again changes that report, and ai replaces all its figures: read the report first and send ai complete.

### geo_add_results: the same checks, one by one
- One result per question and AI platform: aio becomes platform google_ai, gpt becomes chatgpt. Also possible: perplexity, gemini, other. Name the platform that was really asked; use other only for an AI platform that is not in the list.
- Normal Google results are not an AI answer: they go only in ai.checks.google.
- mentioned is true for "yes" and "source". position only when the answer was a list. checked_at is when it was checked.
- answer_excerpt: what the answer said about the client, and how and when it was checked. The client reads it.
- Sending a check twice counts it twice: look in geo_report first.

## Improvements: the page Improvements
1. measure_speed first, once a month at most (see speed_report). The numbers come from Google.
2. create_fix for each improvement, only with evidence: a speed test, seo_analyze_url, Search Console or a GEO check. No evidence, no fix.
- category: speed, indexing, geo, content or links. Cover speed, indexing, geo and content as far as the data allows; do not fill up.
- status: fixed (really done; send fixed_on), progress (being worked on) or open (found, not started). found_on: the day it was found.
- title, description (why it matters for the client), before and after, each with its _en version.
- before: the measured fact. For speed: the score and loading time from measure_speed. after: what was done, or what is planned. Never write a plan as if it is done.
- Already in list_fixes? Use update_fix. Added twice by mistake? delete_fix removes a draft.

## Check before you say it is done
- portal_report_get (with report_date): the report has weekly, prev numbers, pages and checks; "missing" is empty, or you can name why something is not there.
- geo_report: the number of checks matches what you sent; client_sees has the approved ones only.
- list_fixes: the number of improvements and client_sees of each. speed_report: the score and approval.
- Tell the user exactly what waits for approval (how many reports, checks, improvements and speed tests), that it is approved in Quasar → Client approvals, and what is still missing.`;
}
