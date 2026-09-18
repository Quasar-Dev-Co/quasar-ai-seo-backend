import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { prisma } from "../../lib/prisma.js";
import { logger } from "../../config/logger.js";
import { env } from "../../config/env.js";
import { aiProviderService, buildChatRequestBody } from "../ai-provider/ai-provider.service.js";
const __dirname = dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = join(__dirname, "skill");
// ─── Load AIOS skill files ───
function loadSkillFiles() {
    try {
        return {
            skill: readFileSync(join(SKILL_DIR, "skills", "SKILL.md"), "utf-8"),
            framework: readFileSync(join(SKILL_DIR, "references", "keyword-research-framework.md"), "utf-8"),
            metrics: readFileSync(join(SKILL_DIR, "references", "keyword-metrics-guide.md"), "utf-8"),
            templates: readFileSync(join(SKILL_DIR, "references", "keyword-industry-templates.md"), "utf-8"),
            schema: readFileSync(join(SKILL_DIR, "keyword_report_schema.json"), "utf-8"),
        };
    }
    catch (err) {
        logger.error({ err }, "Failed to load keyword research skill files");
        return { skill: "", framework: "", metrics: "", templates: "", schema: "" };
    }
}
const SKILL_FILES = loadSkillFiles();
// ─── Tools ───
const TOOLS = [
    {
        type: "function",
        function: {
            name: "web_search",
            description: "Search the web for keyword data, search volume, competitor info, PAA questions, Reddit discussions, and any SEO-related information. Use this to find REAL keyword data instead of guessing.",
            parameters: {
                type: "object",
                properties: {
                    query: { type: "string", description: "The search query" },
                    num_results: { type: "integer", description: "Number of results to return (default 5, max 10)", default: 5 },
                },
                required: ["query"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "fetch_url",
            description: "Fetch the content of a specific URL. Use this to read a specific page from search results — e.g. a blog post about keyword volumes, a Reddit thread, a competitor page, or a SERP analysis article.",
            parameters: {
                type: "object",
                properties: {
                    url: { type: "string", description: "Full URL to fetch" },
                },
                required: ["url"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "save_keyword_report",
            description: "Save the final keyword research report as structured JSON. Call this ONCE when all research is complete. The JSON must match the keyword_report_schema.json schema with all 11 required sections.",
            parameters: {
                type: "object",
                properties: {
                    data: { type: "object", description: "The complete keyword research JSON object matching the schema" },
                },
                required: ["data"],
            },
        },
    },
];
// ─── Tool Implementations ───
async function executeWebSearch(args) {
    const query = String(args.query || "");
    const numResults = Math.min(Number(args.num_results || 5), 10);
    if (!query)
        return "Error: query is required";
    // Try SerpAPI first (real Google results)
    if (env.SERPAPI_KEY) {
        try {
            const serpUrl = `https://serpapi.com/search?engine=google&q=${encodeURIComponent(query)}&num=${numResults}&api_key=${env.SERPAPI_KEY}`;
            const resp = await fetch(serpUrl, { signal: AbortSignal.timeout(20000) });
            if (resp.ok) {
                const data = await resp.json();
                const organic = data.organic_results || [];
                if (organic.length > 0) {
                    const results = organic.slice(0, numResults).map((r, i) => {
                        const title = r.title || "";
                        const link = r.link || "";
                        const snippet = r.snippet || "";
                        return `[${i + 1}] ${title}\n    URL: ${link}\n    ${snippet}`;
                    });
                    return results.join("\n\n");
                }
            }
        }
        catch (err) {
            logger.warn({ err }, "SerpAPI search failed, falling back to DDG");
        }
    }
    // Fallback: DuckDuckGo Lite (POST)
    try {
        const resp = await fetch("https://lite.duckduckgo.com/lite/", {
            method: "POST",
            headers: {
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams({ q: query, kl: "us-en" }),
            signal: AbortSignal.timeout(15000),
        });
        if (!resp.ok)
            return `Search failed: HTTP ${resp.status}`;
        const html = await resp.text();
        const linkRegex = /<a[^>]*rel="nofollow"[^>]*href="(https?:\/\/[^"]+)"[^>]*>(.*?)<\/a>/g;
        const results = [];
        let match;
        let count = 0;
        while ((match = linkRegex.exec(html)) !== null && count < numResults) {
            const url = match[1];
            const title = match[2].replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").trim();
            if (title.length > 5 && !url.includes("duckduckgo.com")) {
                results.push({ title, url });
                count++;
            }
        }
        if (results.length > 0) {
            return results.map((r, i) => `[${i + 1}] ${r.title}\n    URL: ${r.url}`).join("\n\n");
        }
    }
    catch { }
    // Final fallback: use AI knowledge
    return `No live search results available (SerpAPI key not configured or DDG blocked). Use your training knowledge to provide keyword estimates for "${query}". Be realistic with search volumes based on industry benchmarks.`;
}
async function executeFetchUrl(args) {
    const url = String(args.url || "");
    if (!url)
        return "Error: url is required";
    try {
        const resp = await fetch(url, {
            headers: {
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            },
            signal: AbortSignal.timeout(15000),
        });
        if (!resp.ok)
            return `Fetch failed: HTTP ${resp.status}`;
        const html = await resp.text();
        // Strip HTML tags, get text content
        const text = html
            .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
            .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
            .replace(/<nav[^>]*>[\s\S]*?<\/nav>/gi, "")
            .replace(/<footer[^>]*>[\s\S]*?<\/footer>/gi, "")
            .replace(/<[^>]*>/g, " ")
            .replace(/\s+/g, " ")
            .trim();
        // Truncate to reasonable length
        return text.slice(0, 8000);
    }
    catch (err) {
        return `Fetch error: ${err instanceof Error ? err.message : "Unknown error"}`;
    }
}
// ─── System Prompt ───
function buildSystemPrompt(params) {
    const locationLine = params.location ? `Target location: ${params.location}` : "No specific location (global/national)";
    const industryLine = params.industryType ? `Industry type: ${params.industryType}` : "Auto-detect the industry type from the seed keyword and search results";
    const businessLine = params.businessName ? `Business name: ${params.businessName}` : "";
    return `You are Quasar AI, an expert SEO keyword research agent. You have tools to search the web and fetch URL content. You MUST use these tools to find REAL keyword data.

## YOUR MISSION

Research keywords for: "${params.seed}"
${locationLine}
${industryLine}
${businessLine}

## ═══════════════════════════════════════════════════════════════
## YOUR SKILL — KEYWORD RESEARCH METHODOLOGY
## ═══════════════════════════════════════════════════════════════

Follow this methodology EXACTLY. The skill below defines your entire research process.

${SKILL_FILES.skill}

## REFERENCE: Keyword Research Framework

${SKILL_FILES.framework}

## REFERENCE: Keyword Metrics Guide

${SKILL_FILES.metrics}

## REFERENCE: Industry Templates

${SKILL_FILES.templates}

## OUTPUT SCHEMA

Your final save_keyword_report call must produce JSON matching this schema:

${SKILL_FILES.schema}

## ═══════════════════════════════════════════════════════════════
## AGENT WORKFLOW — USE YOUR TOOLS
## ═══════════════════════════════════════════════════════════════

You MUST use the web_search and fetch_url tools to find REAL keyword data. Do NOT just guess from your training data. Follow this workflow:

### Step 1: Industry Detection
Search the web to understand the niche:
- web_search("${params.seed} industry type")
- web_search("${params.seed} competitors")
Determine the industry type (local_service, saas, ecommerce, publisher, agency).

### Step 2: Seed Keyword Discovery
Search for what people actually search for:
- web_search("${params.seed} keyword research")
- web_search("${params.seed} search volume")
- web_search("best ${params.seed} keywords")
- web_search("${params.seed} google autocomplete suggestions")

### Step 3: Long-tail Expansion
Search for question keywords and long-tail variations:
- web_search("${params.seed} questions people ask")
- web_search("${params.seed} reddit")
- web_search("${params.seed} quora")
- web_search("people also ask ${params.seed}")
- web_search("how to ${params.seed}")
- web_search("what is ${params.seed}")
- web_search("best ${params.seed}")
- web_search("${params.seed} vs")

### Step 4: Competitor Analysis
Search for competitors and their keywords:
- web_search("top ${params.seed} companies")
- web_search("${params.seed} competitors SEO")
${params.location ? `- web_search("${params.seed} ${params.location}")\n- web_search("best ${params.seed} in ${params.location}")` : ""}

### Step 5: SERP Features & Trends
- web_search("${params.seed} featured snippet")
- web_search("${params.seed} trends 2026")
- web_search("${params.seed} seasonality")

### Step 6: Compile Report
After gathering data from multiple searches, compile the complete keyword research report:
- Use the data from your searches to estimate realistic search volumes, KD, CPC
- Generate 200+ keywords across all categories
- Build topic clusters using the SERP overlap method
- Identify quick wins (KD < 30, volume > 100)
- Call save_keyword_report with the complete JSON matching the schema

## CRITICAL RULES

1. You MUST call web_search at least 5 times to gather real data
2. You MUST call fetch_url at least 2 times to read specific pages
3. You MUST call save_keyword_report EXACTLY ONCE with the final report
4. The report must have 200+ keywords minimum
5. Use realistic estimates based on the search data you find
6. Every keyword must have: keyword, volume, kd, cpc, intent, priority
7. Include all 11 required sections from the schema
8. Do NOT output the JSON as text — use the save_keyword_report tool`;
}
// ─── Agent Service ───
export const keywordResearchAgentService = {
    async startResearch(userId, params) {
        const job = await prisma.keywordResearchJob.create({
            data: {
                userId,
                seed: params.seed,
                location: params.location,
                industryType: params.industryType,
                businessName: params.businessName,
                status: "running",
                steps: [],
            },
        });
        // Run async
        this.runAgentLoop(job.id, userId, params).catch((err) => {
            logger.error({ err, jobId: job.id }, "Keyword research agent failed");
            prisma.keywordResearchJob.update({
                where: { id: job.id },
                data: { status: "failed", errorMessage: err instanceof Error ? err.message : "Unknown error" },
            }).catch(() => { });
        });
        return job;
    },
    async runAgentLoop(jobId, userId, params) {
        logger.info({ jobId, seed: params.seed }, "Keyword research agent STARTED");
        try {
            const providerConfig = await aiProviderService.getUserProvider(userId);
            if (!providerConfig) {
                throw new Error("No AI provider configured. Go to Settings → AI Provider to add your API key.");
            }
            const apiUrl = aiProviderService.getProviderUrl(providerConfig.provider);
            const apiKey = providerConfig.apiKey;
            const model = providerConfig.defaultModel;
            const headers = {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
            };
            if (apiUrl.includes("openrouter.ai")) {
                headers["HTTP-Referer"] = env.APP_URL;
                headers["X-Title"] = env.APP_NAME;
            }
            const systemPrompt = buildSystemPrompt(params);
            const messages = [
                { role: "system", content: systemPrompt },
                { role: "user", content: `Research keywords for "${params.seed}". Follow the workflow — search the web, gather data, then save the report.` },
            ];
            const maxIterations = 20;
            let finalResult = null;
            for (let iteration = 0; iteration < maxIterations; iteration++) {
                logger.info({ jobId, iteration }, `Agent iteration ${iteration + 1}/${maxIterations}`);
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 120000); // 2 min per call
                const response = await fetch(`${apiUrl}/chat/completions`, {
                    method: "POST",
                    headers,
                    body: JSON.stringify(buildChatRequestBody({
                        model,
                        messages,
                        maxTokens: 16000,
                        temperature: 0.7,
                        tools: TOOLS,
                    })),
                    signal: controller.signal,
                });
                clearTimeout(timeout);
                if (!response.ok) {
                    const errText = await response.text();
                    throw new Error(`AI provider returned ${response.status}: ${errText.slice(0, 200)}`);
                }
                const data = await response.json();
                const assistantMsg = data.choices?.[0]?.message;
                if (!assistantMsg)
                    throw new Error("AI returned empty response");
                messages.push({
                    role: "assistant",
                    content: assistantMsg.content || "",
                    ...(assistantMsg.tool_calls ? { tool_calls: assistantMsg.tool_calls } : {}),
                });
                const toolCalls = assistantMsg.tool_calls;
                if (toolCalls && toolCalls.length > 0) {
                    for (const tc of toolCalls) {
                        let args;
                        try {
                            args = JSON.parse(tc.function.arguments);
                        }
                        catch {
                            args = {};
                        }
                        const toolName = tc.function.name;
                        logger.info({ jobId, iteration, tool: toolName }, `Tool call: ${toolName}`);
                        // Record step
                        await this.addStep(jobId, {
                            id: tc.id,
                            label: this.getStepLabel(toolName, args),
                            tool: toolName,
                            status: "running",
                            timestamp: Date.now(),
                        });
                        // Execute tool
                        let result;
                        try {
                            if (toolName === "web_search") {
                                result = await executeWebSearch(args);
                            }
                            else if (toolName === "fetch_url") {
                                result = await executeFetchUrl(args);
                            }
                            else if (toolName === "save_keyword_report") {
                                finalResult = args.data;
                                result = "Report saved successfully.";
                            }
                            else {
                                result = `Unknown tool: ${toolName}`;
                            }
                            // Mark step completed
                            await this.updateStep(jobId, tc.id, {
                                status: "completed",
                                result: result.slice(0, 500),
                            });
                        }
                        catch (err) {
                            result = `Tool error: ${err instanceof Error ? err.message : "Unknown"}`;
                            await this.updateStep(jobId, tc.id, {
                                status: "failed",
                                result: result.slice(0, 500),
                            });
                        }
                        logger.info({ jobId, tool: toolName, resultLen: result.length }, `Tool done: ${toolName}`);
                        messages.push({
                            role: "tool",
                            content: result.slice(0, 30000),
                            tool_call_id: tc.id,
                        });
                    }
                    // If save_keyword_report was called, we're done
                    if (finalResult) {
                        break;
                    }
                    messages.push({
                        role: "user",
                        content: "Continue the research. Call the next tool(s) needed. Do NOT narrate — just call tools directly.",
                    });
                    continue;
                }
                // No tool calls — AI is done or wants to narrate
                if (assistantMsg.content && !finalResult) {
                    // Push AI to save the report
                    messages.push({
                        role: "user",
                        content: "You must call save_keyword_report with the complete JSON report. Do not output text — call the tool.",
                    });
                    continue;
                }
                break;
            }
            // Save final result
            if (finalResult) {
                await prisma.keywordResearchJob.update({
                    where: { id: jobId },
                    data: {
                        status: "completed",
                        result: finalResult,
                        completedAt: new Date(),
                    },
                });
                logger.info({ jobId }, "Keyword research agent COMPLETED");
            }
            else {
                throw new Error("Agent did not produce a final report. The AI may have run out of iterations.");
            }
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Unknown error";
            logger.error({ jobId, error: message }, "Keyword research agent FAILED");
            await prisma.keywordResearchJob.update({
                where: { id: jobId },
                data: { status: "failed", errorMessage: message },
            });
            throw err;
        }
    },
    getStepLabel(toolName, args) {
        if (toolName === "web_search") {
            return `Searching: "${args.query || ""}"`;
        }
        if (toolName === "fetch_url") {
            return `Fetching: ${String(args.url || "").slice(0, 60)}`;
        }
        if (toolName === "save_keyword_report") {
            return "Compiling final keyword report";
        }
        return toolName;
    },
    async addStep(jobId, step) {
        const job = await prisma.keywordResearchJob.findUnique({ where: { id: jobId } });
        if (!job)
            return;
        const steps = job.steps || [];
        steps.push(step);
        await prisma.keywordResearchJob.update({
            where: { id: jobId },
            data: { steps: steps },
        });
    },
    async updateStep(jobId, stepId, update) {
        const job = await prisma.keywordResearchJob.findUnique({ where: { id: jobId } });
        if (!job)
            return;
        const steps = job.steps || [];
        const idx = steps.findIndex((s) => s.id === stepId);
        if (idx !== -1) {
            steps[idx] = { ...steps[idx], ...update };
            await prisma.keywordResearchJob.update({
                where: { id: jobId },
                data: { steps: steps },
            });
        }
    },
    async getJob(jobId, userId) {
        return prisma.keywordResearchJob.findFirst({ where: { id: jobId, userId } });
    },
    async listJobs(userId) {
        return prisma.keywordResearchJob.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
            take: 20,
        });
    },
    async deleteJob(jobId, userId) {
        await prisma.keywordResearchJob.deleteMany({ where: { id: jobId, userId } });
    },
};
//# sourceMappingURL=keyword-research-agent.service.js.map