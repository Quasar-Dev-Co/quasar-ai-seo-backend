import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { prisma } from "../../lib/prisma.js";
import { logger } from "../../config/logger.js";
import { env } from "../../config/env.js";
import { aiProviderService, buildChatRequestBody } from "../ai-provider/ai-provider.service.js";
const __dirname = dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = join(__dirname, "skill");
// Load skill files at startup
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
function buildSystemPrompt() {
    return `You are an expert SEO keyword research analyst. You follow the methodology defined in the skill files below precisely.

## SKILL: Keyword Research & Strategy

${SKILL_FILES.skill}

## REFERENCE: Keyword Research Framework

${SKILL_FILES.framework}

## REFERENCE: Keyword Metrics Guide

${SKILL_FILES.metrics}

## REFERENCE: Industry Templates

${SKILL_FILES.templates}

## OUTPUT SCHEMA

You MUST return a valid JSON object matching this schema exactly:

${SKILL_FILES.schema}

## CRITICAL RULES

1. Return ONLY valid JSON — no markdown fences, no explanation text, no preamble.
2. Generate a MINIMUM of 200 keywords total across all categories.
3. Every keyword must have: keyword, volume, kd (0-100), cpc (number), intent, priority (Critical/High/Medium/Low).
4. Use realistic AI estimation for volume/KD/CPC based on industry benchmarks from the metrics guide.
5. Detect the industry type automatically if not specified.
6. Include all 11 required top-level fields from the schema.
7. The "meta" section must include accurate totals computed from your keyword lists.
8. Topic clusters must follow the pillar → supporting keyword hierarchy.
9. Quick wins must have KD < 30 and volume > 100.
10. Include 5+ competitors with strengths, weaknesses, and opportunities.`;
}
function buildUserPrompt(params) {
    const parts = [`Perform comprehensive keyword research for: "${params.seed}"`];
    if (params.location)
        parts.push(`Target location: ${params.location}`);
    if (params.industryType)
        parts.push(`Industry type: ${params.industryType}`);
    if (params.businessName)
        parts.push(`Business name: ${params.businessName}`);
    if (!params.industryType)
        parts.push(`Auto-detect the industry type from the seed keyword.`);
    parts.push(`\nReturn the complete keyword research data as a single JSON object matching the schema. Include 200+ keywords minimum.`);
    return parts.join("\n");
}
function extractJson(content) {
    // Strip markdown fences if present
    let cleaned = content.trim();
    if (cleaned.startsWith("```")) {
        cleaned = cleaned.replace(/^```(?:json)?\s*\n?/, "").replace(/\n?```\s*$/, "");
    }
    // Find the first { and last }
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace !== -1) {
        cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }
    return JSON.parse(cleaned);
}
export const keywordResearchService = {
    async startResearch(userId, params) {
        // Create job record
        const job = await prisma.keywordResearchJob.create({
            data: {
                userId,
                seed: params.seed,
                location: params.location,
                industryType: params.industryType,
                businessName: params.businessName,
                status: "running",
            },
        });
        // Run async
        this.runResearch(job.id, userId, params).catch((err) => {
            logger.error({ err, jobId: job.id }, "Keyword research job failed");
            prisma.keywordResearchJob.update({
                where: { id: job.id },
                data: { status: "failed", errorMessage: err instanceof Error ? err.message : "Unknown error" },
            }).catch(() => { });
        });
        return job;
    },
    async runResearch(jobId, userId, params) {
        const providerConfig = await aiProviderService.getUserProvider(userId);
        if (!providerConfig) {
            throw new Error("No AI provider configured. Go to Settings → AI Provider to add your API key.");
        }
        const apiUrl = aiProviderService.getProviderUrl(providerConfig.provider);
        const apiKey = providerConfig.apiKey;
        const model = providerConfig.defaultModel;
        const headers = {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
        };
        if (apiUrl.includes("openrouter.ai")) {
            headers["HTTP-Referer"] = env.APP_URL;
            headers["X-Title"] = env.APP_NAME;
        }
        const systemPrompt = buildSystemPrompt();
        const userPrompt = buildUserPrompt(params);
        logger.info({ jobId, seed: params.seed, provider: providerConfig.provider, model }, "Starting keyword research");
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 300000); // 5 min timeout
        try {
            const response = await fetch(`${apiUrl}/chat/completions`, {
                method: "POST",
                headers,
                body: JSON.stringify(buildChatRequestBody({
                    model,
                    messages: [
                        { role: "system", content: systemPrompt },
                        { role: "user", content: userPrompt },
                    ],
                    maxTokens: 16000,
                    temperature: 0.7,
                    responseFormat: { type: "json_object" },
                })),
                signal: controller.signal,
            });
            clearTimeout(timeout);
            if (!response.ok) {
                const errText = await response.text();
                logger.error({ errText, status: response.status }, "Keyword research AI call failed");
                throw new Error(`AI provider returned ${response.status}: ${errText.slice(0, 200)}`);
            }
            const data = await response.json();
            const content = data.choices?.[0]?.message?.content;
            if (!content)
                throw new Error("AI returned empty content");
            const parsed = extractJson(content);
            // Update job with results
            const updated = await prisma.keywordResearchJob.update({
                where: { id: jobId },
                data: {
                    status: "completed",
                    result: parsed,
                    completedAt: new Date(),
                },
            });
            logger.info({ jobId, status: "completed" }, "Keyword research completed");
            return updated;
        }
        catch (err) {
            clearTimeout(timeout);
            await prisma.keywordResearchJob.update({
                where: { id: jobId },
                data: { status: "failed", errorMessage: err instanceof Error ? err.message : "Unknown error" },
            });
            throw err;
        }
    },
    async getJob(jobId, userId) {
        return prisma.keywordResearchJob.findFirst({
            where: { id: jobId, userId },
        });
    },
    async listJobs(userId) {
        return prisma.keywordResearchJob.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
            take: 20,
        });
    },
    async deleteJob(jobId, userId) {
        await prisma.keywordResearchJob.deleteMany({
            where: { id: jobId, userId },
        });
    },
};
//# sourceMappingURL=keyword-research.service.js.map