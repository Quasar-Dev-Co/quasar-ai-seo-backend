import { autoApproveOn } from "../portal/portal.approvals.js";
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
  const [example, auto] = await Promise.all([exampleSite(), autoApproveOn()]);
  return `# Client portal: how to add GEO and Improvements data completely

Follow this before you use geo_add_results, portal_report_upsert, create_fix or measure_speed. "site" is always the address of the client's website.

## Golden rules
1. Read first. For the client's site call portal_report_get, geo_report, list_fixes and speed_report, so you do not add things twice.${example ? ` Then call portal_report_get and list_fixes for ${example}: a complete example. Copy its form only, never its numbers, texts or goals.` : ""}
2. Only real, measured numbers, and you get them yourself: ai_answers_report, search_console_report, analytics_report, measure_speed and the checks you do. Do not stop to ask the user for a number a tool can give. Never invent or estimate a number, and never use another website's. What no tool can measure stays out, and you name it at the end. 0 means "measured, and it was zero".
3. Every text the client reads in Dutch AND English, in plain words without jargon.
4. ${auto
    ? "Auto approve is on: the client sees what you add at once, and nobody checks it first. So check every number and text against its source before you send it. Something that already waited, or that a person hid, still waits for approval in Quasar → Client approvals. The note in each answer says whether the client sees it or it waits: always tell the user exactly that."
    : "Everything you add is a draft. The client sees it only after a person approved it in Quasar → Client approvals. Always tell the user this."} Never turn auto approve on or off yourself.
5. Use only these tools for client data. Never add, change or delete rows of the Portal tables or GeoResult with db_ tools: that skips the approval, and a delete also removes what the client already sees. To take something away from a client, the user hides it in Quasar → Client approvals.
6. When you are done, check with the read tools (last section) and report counts and status.

## "Add GEO": do all of this in one go
When the user says "add GEO" for a website, complete the whole page Results → AI answers without asking questions in between:
1. ai_answers_report for the site. It measures now, prev, weekly, pages and chatgpt, in exactly the form of ai, and gives report_date, source_note and suggested_goals.
2. Check 3 to 5 questions that customers of this business really ask (see ai.checks).
3. portal_report_upsert with everything: report_date and ai as ai_answers_report gave them, your checks in ai.checks, goals, and title and note in Dutch and English.
4. Look at "missing" in the answer. Fill what is listed from the tools and send the complete report again, until "missing" is empty. Only what no tool can measure may stay in it (also listed in not_measured): never make it up to empty the list, and do not keep trying.
5. geo_add_results with the same AI checks.
6. Verify with portal_report_get and geo_report, and tell the user ${auto ? "what the client sees now and what still waits" : "what waits"} for approval in Quasar → Client approvals.

### portal_report_upsert: one report per website and date
A complete report has all of these.
- report_date: the last day that was measured, from ai_answers_report. All 28-day numbers end on this day.
- title { nl, en }: the main result in one sentence, true to the numbers, also when they went down.
- note { nl, en }: start with source_note (where the numbers come from and which period). Add a sentence of explanation when you have one.
- ai.now and ai.prev: how often Google's AI answers showed the website in the 28 days up to report_date, and in the 28 days before. Only from ai_answers_report. The impressions of search_console_report are all of Google, many times higher, and are never AI figures. The number of checks you did is not it either.
- ai.chatgpt [now, prev]: visitors via ChatGPT, from ai_answers_report. Left out when the website has no Analytics connected.
- ai.weekly: [{ start, value }], how often AI answers showed the website per week, oldest first, start is a Monday. It is the chart. Send all weeks ai_answers_report gives: the client can also choose 3 or 6 months.
- ai.pages: [{ title, url, now, prev }]. The homepage stays FIRST: it is shown as "Homepage in AI answers". The titles are made from the address: improve them to the real page title when you know it, and change nothing else. prev 0 marks the page as new.
- ai.checks: [{ question, aio, gpt, google }], questions you really looked up now. aio is Google AI, gpt is ChatGPT, google is the normal Google results. Each is null (not checked) or [status, { nl, en }], for example ["no", { "nl": "Noemt nu andere bedrijven", "en": "Names other businesses for now" }]. Status: "yes" named, "no" not named, "source" the website is the source of the answer, "top" at the top of the results. For google you can use the position in search_console_report (dimensions ["query"]): "top" for position 1 to 3. Fill aio and gpt only when you saw that platform's own answer. You cannot open it? Send null, never what you think it would say.
- goals { ai, impr, clicks }: monthly goals for AI answers, seen in Google and visitors from Google. They give the line "Our goal: … per month in AI answers". Goals the client already has stay: do not send them. For the others send suggested_goals (a quarter above what was measured), or what the user gave. Tell the user they are a proposal to check${auto ? "" : " when approving"}. Never copy another client's.
The same date again changes that report, and ai replaces all its figures: always send ai complete.

### geo_add_results: the same checks, one by one
- One result per question and AI platform you checked, nothing for null: aio becomes platform google_ai, gpt becomes chatgpt. Also possible: perplexity, gemini, other. Name the platform that was really asked; use other only for an AI platform that is not in the list.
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
- portal_report_get (with report_date): the report has weekly, prev numbers, pages and checks; "missing" is empty, or holds only what no tool can measure.
- geo_report: the number of checks matches what you sent; client_sees has the approved ones only.
- list_fixes: the number of improvements and client_sees of each. speed_report: the score and approval.
- Tell the user exactly ${auto ? "what the client sees now and what still waits for approval" : "what waits for approval"} (how many reports, checks, improvements and speed tests), that it is ${auto ? "checked, hidden or approved" : "approved"} in Quasar → Client approvals, that new goals are a proposal, and what could not be measured.`;
}
