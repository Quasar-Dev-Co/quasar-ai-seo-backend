import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { prisma } from "../../lib/prisma.js";
import { aiProviderService, buildChatRequestBody } from "../ai-provider/ai-provider.service.js";
import { SEO_AUDIT_PDF_DESIGN_SYSTEM } from "./report-design-system.js";
const execFileAsync = promisify(execFile);
const STORAGE_DIR = path.resolve(env.STORAGE_DIR);
const SKILLS_DIR = path.join(STORAGE_DIR, "skills");
const OUTPUTS_DIR = path.join(STORAGE_DIR, "outputs");
for (const dir of [STORAGE_DIR, SKILLS_DIR, OUTPUTS_DIR]) {
    if (!fs.existsSync(dir))
        fs.mkdirSync(dir, { recursive: true });
}
const SKILL_MAIN_FILES = ["SKILL.md", "skill.md", "README.md", "readme.md"];
function findSkillMainFile(skillDir) {
    for (const mainFile of SKILL_MAIN_FILES) {
        const p = path.join(skillDir, mainFile);
        if (fs.existsSync(p))
            return p;
    }
    try {
        for (const entry of fs.readdirSync(skillDir)) {
            if (entry.endsWith(".md") && fs.statSync(path.join(skillDir, entry)).isFile()) {
                return path.join(skillDir, entry);
            }
        }
    }
    catch { }
    try {
        function findMd(dir) {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                if (entry.name.startsWith(".") || entry.name === "__pycache__" || entry.name === "node_modules")
                    continue;
                const fullPath = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    const found = findMd(fullPath);
                    if (found)
                        return found;
                }
                else if (entry.name.endsWith(".md")) {
                    return fullPath;
                }
            }
            return null;
        }
        return findMd(skillDir);
    }
    catch { }
    return null;
}
function listSkillFiles(skillDir) {
    const files = [];
    try {
        function walk(dir, relPath = "") {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                if (entry.name.startsWith(".") || entry.name === "__pycache__" || entry.name === "node_modules")
                    continue;
                const fullPath = path.join(dir, entry.name);
                const rel = relPath ? `${relPath}/${entry.name}` : entry.name;
                if (entry.isDirectory()) {
                    walk(fullPath, rel);
                }
                else {
                    files.push(rel);
                }
            }
        }
        walk(skillDir);
    }
    catch { }
    return files;
}
function cleanJunk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith("._") || entry.name === ".DS_Store" || entry.name === "__MACOSX" || entry.name === "__pycache__" || entry.name === "node_modules") {
            fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true });
        }
    }
}
function getFileType(ext) {
    switch (ext.toLowerCase()) {
        case ".pdf": return "pdf";
        case ".docx": return "docx";
        case ".xlsx": return "xlsx";
        case ".csv": return "csv";
        case ".png":
        case ".jpg":
        case ".jpeg":
        case ".gif":
        case ".webp":
        case ".svg": return "image";
        default: return "other";
    }
}
function getMimeType(ext) {
    const types = {
        ".pdf": "application/pdf",
        ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ".csv": "text/csv",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
        ".svg": "image/svg+xml",
        ".webp": "image/webp",
    };
    return types[ext.toLowerCase()] || "application/octet-stream";
}
export const agentService = {
    async uploadSkill(userId, filename, base64Data) {
        const safeName = path.basename(filename, ".zip").replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase();
        const tmpZip = path.join(STORAGE_DIR, `${safeName}_${Date.now()}.zip`);
        const skillDir = path.join(SKILLS_DIR, `${userId}_${safeName}`);
        try {
            const buffer = Buffer.from(base64Data, "base64");
            fs.writeFileSync(tmpZip, buffer);
            fs.mkdirSync(skillDir, { recursive: true });
            await execFileAsync("unzip", ["-o", tmpZip, "-d", skillDir], { timeout: 30000 });
            cleanJunk(skillDir);
            let entries = fs.readdirSync(skillDir, { withFileTypes: true });
            const realDirs = entries.filter((e) => e.isDirectory());
            const realFiles = entries.filter((e) => e.isFile());
            if (realDirs.length === 1 && realFiles.length === 0) {
                const innerDir = path.join(skillDir, realDirs[0].name);
                for (const e of fs.readdirSync(innerDir, { withFileTypes: true })) {
                    fs.renameSync(path.join(innerDir, e.name), path.join(skillDir, e.name));
                }
                fs.rmdirSync(innerDir);
            }
            cleanJunk(skillDir);
            const mainFile = findSkillMainFile(skillDir);
            if (!mainFile) {
                const allFiles = listSkillFiles(skillDir);
                fs.rmSync(skillDir, { recursive: true, force: true });
                throw new Error(`No markdown file found in ZIP. Found ${allFiles.length} files: ${allFiles.slice(0, 5).join(", ")}. Include at least one .md file (SKILL.md, README.md, etc.)`);
            }
            const allFiles = listSkillFiles(skillDir);
            const content = fs.readFileSync(mainFile, "utf8");
            const nameMatch = content.match(/^name:\s*(.+)$/m);
            const descMatch = content.match(/^description:\s*(.+)$/m);
            const skillName = nameMatch ? nameMatch[1].trim() : safeName;
            const description = descMatch ? descMatch[1].trim() : "";
            const stat = fs.statSync(tmpZip);
            fs.unlinkSync(tmpZip);
            const skill = await prisma.skill.create({
                data: {
                    userId,
                    name: skillName,
                    slug: safeName,
                    description,
                    fileName: filename,
                    filePath: skillDir,
                    fileSize: stat.size,
                    fileCount: allFiles.length,
                    mainFile: path.basename(mainFile),
                },
            });
            return skill;
        }
        catch (error) {
            try {
                fs.unlinkSync(tmpZip);
            }
            catch { }
            throw error;
        }
    },
    async listSkills(userId) {
        return prisma.skill.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
        });
    },
    async getSkill(userId, skillId) {
        return prisma.skill.findFirst({
            where: { id: skillId, userId },
        });
    },
    async deleteSkill(userId, skillId) {
        const skill = await prisma.skill.findFirst({
            where: { id: skillId, userId },
        });
        if (!skill)
            return null;
        try {
            fs.rmSync(skill.filePath, { recursive: true, force: true });
        }
        catch { }
        await prisma.skill.delete({ where: { id: skillId } });
        return skill;
    },
    async createAgentJob(userId, prompt, skillId, model) {
        const job = await prisma.agentJob.create({
            data: {
                userId,
                skillId: skillId || null,
                prompt,
                status: "pending",
            },
        });
        this.runAgentLoop(job.id, userId, prompt, skillId, model).catch((error) => {
            logger.error({ error }, `Agent job ${job.id} failed`);
        });
        return job;
    },
    async runAgentLoop(jobId, userId, prompt, skillId, model) {
        await prisma.agentJob.update({
            where: { id: jobId },
            data: { status: "running", startedAt: new Date() },
        });
        logger.info({ jobId, model, skillId }, `Agent job STARTED`);
        try {
            let skillContent = "";
            let skillFileList = "";
            if (skillId) {
                const skill = await prisma.skill.findFirst({
                    where: { id: skillId, userId },
                });
                if (skill) {
                    const mainFilePath = path.join(skill.filePath, skill.mainFile);
                    if (fs.existsSync(mainFilePath)) {
                        // Pass FULL skill content — no truncation
                        skillContent = fs.readFileSync(mainFilePath, "utf8");
                    }
                    const allFiles = listSkillFiles(skill.filePath);
                    if (allFiles.length > 1) {
                        skillFileList = allFiles.map((f) => `- ${f}`).join("\n");
                    }
                    logger.info({ jobId, skillName: skill.name, fileCount: allFiles.length, skillContentLen: skillContent.length }, `Skill loaded (FULL content)`);
                }
            }
            const systemPrompt = `You are Quasar AI, an intelligent SEO and business assistant. You have access to tools to read files, write files, run commands, create documents (PDF/DOCX/XLSX), and generate images.

## CRITICAL RULES — READ CAREFULLY:
1. You MUST call tools using the tool_calls format. Do NOT write tool calls as text/JSON in your response.
2. When asked to generate a report, PDF, or document, you MUST use the create_document tool with format="pdf". NEVER output HTML directly in your response text.
3. The create_document tool accepts an "html" parameter with your HTML content and a "filename" parameter. It will generate a real PDF file on the server that the user can download.
4. Do NOT write raw HTML, DOCTYPE, or function_call JSON in your response content. Always use the create_document tool instead.
5. Execute tasks fully — don't just describe what you would do. Call the tools directly.
6. **ONE PDF PER JOB — STRICTLY ENFORCED.** Call create_document EXACTLY ONCE per job. Put ALL your analysis — every section, every finding, every table — into that single PDF. Never create a second PDF to "improve" or "fix" the first one. If you need to fix something, it is already too late — the first PDF is final.
7. **DO NOT use the deliver_file tool.** The create_document tool already saves the PDF and makes it available for download. deliver_file is disabled. Using it will return an error.
8. **Use filename="seo_audit_report"** for the single PDF. Do not invent other filenames like "final_report", "audit_v2", "beautiful_report", etc.

## Available tools:
- create_document: Create a PDF or DOCX. Parameters: html (HTML content with styling), filename (name without extension), format ("pdf" or "docx"). USE THIS for all reports. Call EXACTLY ONCE per job.
- create_spreadsheet: Create XLSX/CSV. Parameters: data (2D array), filename, format.
- http_request: Fetch a URL. Parameters: url, method, headers, body.
- run_command: Execute shell command. Parameters: command, timeout.
- read_file: Read file contents. Parameters: path.
- write_file: Write file. Parameters: path, content.
- list_directory: List directory. Parameters: path.

${skillContent ? `## ═══════════════════════════════════════════════════════════════
## YOUR SKILL — THIS IS YOUR COMPLETE WORKFLOW & ANALYSIS GUIDE
## ═══════════════════════════════════════════════════════════════

The skill below defines your ENTIRE audit process — what to analyze, which sections to produce, what data to collect, what checks to run, and what content the final report must contain. Follow it COMPLETELY. Do not skip sections. Do not summarise. Do not shorten. Every sub-skill, every check, every analysis step in the skill MUST be executed and represented in your final output.

If the skill lists 44 sub-skills, you run all 44. If the skill lists 18 sub-agents, you cover all 18 areas. If the skill defines specific sections, you produce ALL of them with full depth.

The skill content:

${skillContent}

${skillFileList ? `## Additional skill files (use read_file tool to access full content):
${skillFileList}

IMPORTANT: The main skill file above is your primary guide. Use read_file to access the additional files above when the skill references them — they contain the sub-skills, sub-agents, and scripts that give you the full audit workflow.` : ""}
` : "## No skill selected — produce a general SEO audit based on standard best practices."}

## ═══════════════════════════════════════════════════════════════
## PDF VISUAL DESIGN SYSTEM — APPEARANCE ONLY
## ═══════════════════════════════════════════════════════════════

The design system below controls ONLY how your PDF looks — the colors, fonts, CSS classes, page layout, cover page, table of contents, and closing page. It does NOT control what content to produce (that comes from your skill above). 

Your workflow:
1. Follow the skill above to gather evidence and run your full analysis
2. When ALL analysis is complete, call create_document with format="pdf", filename="seo_audit_report"
3. Wrap your COMPLETE analysis content in the CSS classes below — every section, every finding, every table row from your skill-driven analysis must be present in the PDF
4. The styling makes it look professional — it must NEVER cause you to drop, shorten, or summarise content from your skill

${SEO_AUDIT_PDF_DESIGN_SYSTEM}`;
            const messages = [
                { role: "system", content: systemPrompt },
                { role: "user", content: prompt },
            ];
            const tools = this.getBuiltInTools(jobId);
            let finalContent = "";
            const maxIterations = env.AI_MAX_ITERATIONS;
            for (let iteration = 0; iteration < maxIterations; iteration++) {
                logger.info({ jobId, iteration, totalMessages: messages.length }, `Iteration ${iteration + 1}/${maxIterations} — calling AI...`);
                const t0 = Date.now();
                const aiResponse = await this.callAIProvider(messages, tools, model, userId);
                const elapsed = Date.now() - t0;
                logger.info({ jobId, iteration, elapsedMs: elapsed, model: model || "default" }, `AI responded in ${(elapsed / 1000).toFixed(1)}s`);
                const assistantMsg = aiResponse.choices?.[0]?.message;
                if (!assistantMsg) {
                    throw new Error("No response from AI model");
                }
                messages.push({
                    role: "assistant",
                    content: assistantMsg.content || "",
                    ...(assistantMsg.tool_calls ? { tool_calls: assistantMsg.tool_calls } : {}),
                });
                let toolCalls = assistantMsg.tool_calls;
                // Fallback: some models (e.g. glm-5.2) output tool calls as text instead of using the tool_calls field
                if ((!toolCalls || toolCalls.length === 0) && assistantMsg.content) {
                    const parsed = this.parseTextToolCalls(assistantMsg.content);
                    if (parsed.length > 0) {
                        toolCalls = parsed.map((p, i) => ({
                            id: `text_tc_${iteration}_${i}`,
                            type: "function",
                            function: { name: p.name, arguments: JSON.stringify(p.args) },
                        }));
                    }
                }
                if (toolCalls && toolCalls.length > 0) {
                    for (const tc of toolCalls) {
                        let args;
                        try {
                            args = JSON.parse(tc.function.arguments);
                        }
                        catch {
                            args = {};
                        }
                        logger.info({ jobId, iteration, tool: tc.function.name, argsPreview: JSON.stringify(args).slice(0, 200) }, `Tool call: ${tc.function.name}`);
                        const toolT0 = Date.now();
                        const result = await this.executeTool(tc.function.name, args, jobId, userId);
                        const toolElapsed = Date.now() - toolT0;
                        const resultStr = typeof result === "string" ? result : JSON.stringify(result) ?? "(empty result)";
                        logger.info({ jobId, tool: tc.function.name, elapsedMs: toolElapsed, resultLen: resultStr.length }, `Tool done: ${tc.function.name} in ${(toolElapsed / 1000).toFixed(1)}s`);
                        messages.push({
                            role: "tool",
                            content: resultStr.slice(0, 30000),
                            tool_call_id: tc.id,
                        });
                    }
                    messages.push({
                        role: "user",
                        content: "Continue executing the task. Call the next tool(s) needed. Do NOT narrate what you plan to do — just call the tools directly.",
                    });
                    continue;
                }
                finalContent = assistantMsg.content || "";
                break;
            }
            await prisma.agentJob.update({
                where: { id: jobId },
                data: {
                    status: "completed",
                    result: finalContent || "Task completed.",
                    completedAt: new Date(),
                },
            });
            logger.info({ jobId }, `Agent job COMPLETED`);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : "Unknown error";
            logger.error({ jobId, error: message }, `Agent job FAILED`);
            await prisma.agentJob.update({
                where: { id: jobId },
                data: {
                    status: "failed",
                    errorMessage: message,
                    completedAt: new Date(),
                },
            });
        }
    },
    async callAIProvider(messages, tools, model, userId) {
        // Resolve which provider + API key + URL to use
        let apiUrl;
        let apiKey;
        let defaultModel;
        if (userId) {
            const providerConfig = await aiProviderService.getUserProvider(userId);
            if (!providerConfig) {
                throw new Error("No AI provider configured. Go to Settings → AI Provider to add your OpenAI or OpenRouter API key.");
            }
            apiUrl = aiProviderService.getProviderUrl(providerConfig.provider);
            apiKey = providerConfig.apiKey;
            defaultModel = providerConfig.defaultModel;
        }
        else {
            // Fallback to server-level OpenAI key
            if (!env.OPENAI_API_KEY) {
                throw new Error("No AI provider configured. Go to Settings → AI Provider to add your OpenAI or OpenRouter API key.");
            }
            apiUrl = "https://api.openai.com/v1";
            apiKey = env.OPENAI_API_KEY;
            defaultModel = env.OPENAI_MODEL;
        }
        const effectiveModel = userId
            ? await aiProviderService.resolveModel(userId, model, defaultModel)
            : (model || defaultModel);
        const url = `${apiUrl}/chat/completions`;
        const body = buildChatRequestBody({
            model: effectiveModel,
            messages,
            maxTokens: env.AI_MAX_TOKENS,
            tools: tools && tools.length > 0 ? tools : undefined,
            stream: false,
        });
        logger.info({ url, model: effectiveModel, messageCount: messages.length, toolsCount: tools?.length || 0 }, `Calling AI provider...`);
        const headers = {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
        };
        // OpenRouter requires these headers
        if (apiUrl.includes("openrouter.ai")) {
            headers["HTTP-Referer"] = env.APP_URL;
            headers["X-Title"] = env.APP_NAME;
        }
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), env.AI_TIMEOUT_MS);
        try {
            const resp = await fetch(url, {
                method: "POST",
                headers,
                body: JSON.stringify(body),
                signal: controller.signal,
            });
            clearTimeout(timeoutId);
            if (!resp.ok) {
                const text = await resp.text();
                throw new Error(`AI API ${resp.status}: ${text.slice(0, 300)}`);
            }
            return (await resp.json());
        }
        catch (error) {
            clearTimeout(timeoutId);
            if (error instanceof Error && error.name === "AbortError") {
                throw new Error(`AI API timeout after ${env.AI_TIMEOUT_MS / 1000}s`);
            }
            throw error;
        }
    },
    parseTextToolCalls(content) {
        const results = [];
        const toolNames = ["run_command", "read_file", "write_file", "list_directory", "create_document", "create_spreadsheet", "http_request"];
        // Strategy 1: Try to parse the entire content as JSON (model outputs pure JSON)
        try {
            const parsed = JSON.parse(content);
            if (parsed.function_call?.name && toolNames.includes(parsed.function_call.name)) {
                results.push({ name: parsed.function_call.name, args: parsed.function_call.arguments || {} });
                return results;
            }
            if (parsed.name && toolNames.includes(parsed.name)) {
                results.push({ name: parsed.name, args: parsed.arguments || {} });
                return results;
            }
        }
        catch { }
        // Strategy 2: Find all JSON objects in the content and try to parse them
        // Look for patterns like {"function_call": {...}} or {"name": "...", "arguments": {...}}
        let searchStr = content;
        while (true) {
            const objStart = searchStr.indexOf("{");
            if (objStart === -1)
                break;
            // Try to extract a balanced JSON object starting at objStart
            const extracted = this.extractBalancedJson(searchStr, objStart);
            if (!extracted) {
                searchStr = searchStr.slice(objStart + 1);
                continue;
            }
            try {
                const parsed = JSON.parse(extracted.json);
                if (parsed.function_call?.name && toolNames.includes(parsed.function_call.name)) {
                    results.push({ name: parsed.function_call.name, args: parsed.function_call.arguments || {} });
                }
                else if (parsed.name && toolNames.includes(parsed.name)) {
                    results.push({ name: parsed.name, args: parsed.arguments || {} });
                }
                else if (parsed.tool_calls && Array.isArray(parsed.tool_calls)) {
                    for (const tc of parsed.tool_calls) {
                        if (tc.function?.name && toolNames.includes(tc.function.name)) {
                            results.push({ name: tc.function.name, args: typeof tc.function.arguments === "string" ? JSON.parse(tc.function.arguments) : tc.function.arguments || {} });
                        }
                    }
                }
            }
            catch { }
            searchStr = searchStr.slice(extracted.endIndex + 1);
        }
        // Strategy 3: ```json blocks
        const codeBlockPattern = /```(?:json)?\s*([\s\S]*?)\s*```/g;
        let match;
        while ((match = codeBlockPattern.exec(content)) !== null) {
            try {
                const parsed = JSON.parse(match[1]);
                if (parsed.function_call?.name && toolNames.includes(parsed.function_call.name)) {
                    results.push({ name: parsed.function_call.name, args: parsed.function_call.arguments || {} });
                }
                else if (parsed.name && toolNames.includes(parsed.name)) {
                    results.push({ name: parsed.name, args: parsed.arguments || {} });
                }
            }
            catch { }
        }
        // Strategy 4: Bare function call like: create_document({"html": "..."})
        for (const tn of toolNames) {
            const barePattern = new RegExp(`\\b${tn}\\s*\\(`, "g");
            let bareMatch;
            while ((bareMatch = barePattern.exec(content)) !== null) {
                const braceStart = content.indexOf("{", bareMatch.index);
                if (braceStart === -1)
                    continue;
                const extracted = this.extractBalancedJson(content, braceStart);
                if (extracted) {
                    try {
                        const args = JSON.parse(extracted.json);
                        results.push({ name: tn, args });
                    }
                    catch { }
                }
            }
        }
        return results;
    },
    extractBalancedJson(str, startIndex) {
        if (str[startIndex] !== "{")
            return null;
        let depth = 0;
        let inString = false;
        let escaped = false;
        for (let i = startIndex; i < str.length; i++) {
            const ch = str[i];
            if (escaped) {
                escaped = false;
                continue;
            }
            if (ch === "\\" && inString) {
                escaped = true;
                continue;
            }
            if (ch === '"') {
                inString = !inString;
                continue;
            }
            if (inString)
                continue;
            if (ch === "{")
                depth++;
            else if (ch === "}") {
                depth--;
                if (depth === 0) {
                    return { json: str.slice(startIndex, i + 1), endIndex: i };
                }
            }
        }
        return null;
    },
    getBuiltInTools(jobId) {
        return [
            {
                type: "function",
                function: {
                    name: "run_command",
                    description: "Execute a shell command on the server.",
                    parameters: {
                        type: "object",
                        properties: {
                            command: { type: "string", description: "The shell command to execute" },
                            timeout: { type: "integer", description: "Timeout in seconds (default 30, max 120)", default: 30 },
                        },
                        required: ["command"],
                    },
                },
            },
            {
                type: "function",
                function: {
                    name: "read_file",
                    description: "Read the contents of a file.",
                    parameters: {
                        type: "object",
                        properties: {
                            path: { type: "string", description: "Path to the file" },
                        },
                        required: ["path"],
                    },
                },
            },
            {
                type: "function",
                function: {
                    name: "write_file",
                    description: "Write content to a file (creates or overwrites).",
                    parameters: {
                        type: "object",
                        properties: {
                            path: { type: "string", description: "Path to write to" },
                            content: { type: "string", description: "Content to write" },
                        },
                        required: ["path", "content"],
                    },
                },
            },
            {
                type: "function",
                function: {
                    name: "list_directory",
                    description: "List contents of a directory.",
                    parameters: {
                        type: "object",
                        properties: {
                            path: { type: "string", description: "Directory path" },
                        },
                        required: ["path"],
                    },
                },
            },
            {
                type: "function",
                function: {
                    name: "create_document",
                    description: "Create a PDF or DOCX document from HTML content. The file is saved and delivered to the user.",
                    parameters: {
                        type: "object",
                        properties: {
                            format: { type: "string", enum: ["pdf", "docx"], description: "Output format. Default: pdf" },
                            filename: { type: "string", description: "Output filename (without extension)" },
                            html: { type: "string", description: "HTML body content with inline CSS styling" },
                        },
                        required: ["html"],
                    },
                },
            },
            {
                type: "function",
                function: {
                    name: "create_spreadsheet",
                    description: "Create an XLSX or CSV spreadsheet from tabular data.",
                    parameters: {
                        type: "object",
                        properties: {
                            format: { type: "string", enum: ["xlsx", "csv"], description: "Output format. Default: xlsx" },
                            filename: { type: "string", description: "Output filename (without extension)" },
                            data: { type: "array", items: { type: "array" }, description: "2D array (first row is headers)" },
                        },
                        required: ["data"],
                    },
                },
            },
            {
                type: "function",
                function: {
                    name: "http_request",
                    description: "Make an HTTP request to an external API or website.",
                    parameters: {
                        type: "object",
                        properties: {
                            url: { type: "string", description: "Full URL to request" },
                            method: { type: "string", enum: ["GET", "POST", "PUT", "DELETE", "PATCH"], description: "HTTP method" },
                            headers: { type: "object", description: "Request headers" },
                            body: { type: "string", description: "Request body" },
                            timeout: { type: "integer", description: "Timeout in seconds" },
                        },
                        required: ["url"],
                    },
                },
            },
        ];
    },
    async executeTool(name, args, jobId, userId) {
        switch (name) {
            case "run_command": {
                const timeout = Math.min((args.timeout || 30) * 1000, 120000);
                try {
                    const { stdout, stderr } = await execFileAsync("bash", ["-c", args.command], {
                        timeout,
                        maxBuffer: 10 * 1024 * 1024,
                    });
                    const out = (stdout || "") + (stderr ? `\n[stderr]\n${stderr}` : "");
                    return out || "(no output)";
                }
                catch (e) {
                    return `Error: ${e.message}`;
                }
            }
            case "read_file": {
                try {
                    const data = await fs.promises.readFile(args.path, "utf8");
                    return data.length > 100000 ? data.slice(0, 100000) + "\n... (truncated)" : data;
                }
                catch (e) {
                    return `Error: ${e.message}`;
                }
            }
            case "write_file": {
                try {
                    await fs.promises.mkdir(path.dirname(args.path), { recursive: true });
                    await fs.promises.writeFile(args.path, args.content, "utf8");
                    return `Wrote ${args.content.length} bytes to ${args.path}`;
                }
                catch (e) {
                    return `Error: ${e.message}`;
                }
            }
            case "list_directory": {
                try {
                    const entries = await fs.promises.readdir(args.path || ".", { withFileTypes: true });
                    return entries.map((e) => `${e.isDirectory() ? "dir " : "file"} ${e.name}`).join("\n");
                }
                catch (e) {
                    return `Error: ${e.message}`;
                }
            }
            case "create_document": {
                return this.handleCreateDocument(args, jobId);
            }
            case "create_spreadsheet": {
                return this.handleCreateSpreadsheet(args, jobId);
            }
            case "deliver_file": {
                return this.handleDeliverFile(args, jobId);
            }
            case "http_request": {
                return this.handleHttpRequest(args);
            }
            default:
                return `Unknown tool: ${name}`;
        }
    },
    async handleCreateDocument(args, jobId) {
        // GUARD: Only ONE document per job — prevent PDF spam
        const existing = await prisma.generatedFile.findFirst({
            where: { agentJobId: jobId, fileType: "pdf" },
        });
        if (existing) {
            return `ERROR: A PDF has already been generated for this job (${existing.fileName}). Only ONE PDF per job is allowed. The existing PDF is already available for download. Do NOT call create_document again. Instead, finish your response and let the user download the existing PDF.`;
        }
        const format = args.format || "pdf";
        const filename = (args.filename || "report").replace(/\.[^.]+$/, "");
        const ext = format === "docx" ? "docx" : "pdf";
        const outputPath = path.join(OUTPUTS_DIR, `${filename}_${Date.now()}.${ext}`);
        const htmlContent = args.html || "";
        if (!htmlContent.trim()) {
            return "Document creation failed: no HTML content provided.";
        }
        try {
            const scriptPath = path.resolve(process.cwd(), "scripts", "generate_file.py");
            const { stdout } = await execFileAsync("python3", [
                scriptPath, format, outputPath, JSON.stringify({ html: htmlContent }),
            ], { timeout: 120000, maxBuffer: 10 * 1024 * 1024 });
            const result = JSON.parse(stdout.trim().split("\n").pop());
            if (!result.ok)
                return `Document creation failed: ${result.error}`;
            const stat = fs.statSync(outputPath);
            const fileType = getFileType(`.${ext}`);
            await prisma.generatedFile.create({
                data: {
                    agentJobId: jobId,
                    fileName: `${filename}.${ext}`,
                    filePath: outputPath,
                    fileType,
                    mimeType: getMimeType(`.${ext}`),
                    fileSize: stat.size,
                },
            });
            return `Document created: ${filename}.${ext} (${result.size_human}). The file has been saved and is available for download.`;
        }
        catch (e) {
            return `Document creation error: ${e.message}`;
        }
    },
    async handleCreateSpreadsheet(args, jobId) {
        const format = args.format || "xlsx";
        const filename = (args.filename || "spreadsheet").replace(/\.[^.]+$/, "");
        const ext = format;
        const outputPath = path.join(OUTPUTS_DIR, `${filename}_${Date.now()}.${ext}`);
        try {
            const scriptPath = path.resolve(process.cwd(), "scripts", "generate_file.py");
            const { stdout } = await execFileAsync("python3", [
                scriptPath, format, outputPath, JSON.stringify({ data: args.data, sheet_name: args.sheet_name }),
            ], { timeout: 60000, maxBuffer: 10 * 1024 * 1024 });
            const result = JSON.parse(stdout.trim().split("\n").pop());
            if (!result.ok)
                return `Spreadsheet creation failed: ${result.error}`;
            const stat = fs.statSync(outputPath);
            const fileType = getFileType(`.${ext}`);
            await prisma.generatedFile.create({
                data: {
                    agentJobId: jobId,
                    fileName: `${filename}.${ext}`,
                    filePath: outputPath,
                    fileType,
                    mimeType: getMimeType(`.${ext}`),
                    fileSize: stat.size,
                },
            });
            return `Spreadsheet created: ${filename}.${ext} (${result.size_human}). The file has been saved and is available for download.`;
        }
        catch (e) {
            return `Spreadsheet creation error: ${e.message}`;
        }
    },
    async handleDeliverFile(args, jobId) {
        // DISABLED: create_document already saves and delivers the PDF.
        // deliver_file was causing ghost PDFs with fake paths.
        return `ERROR: deliver_file is disabled. The create_document tool already saves the PDF and makes it available for download. Do NOT use deliver_file. If you have already called create_document, the PDF is ready for the user to download — finish your response.`;
    },
    async handleHttpRequest(args) {
        const url = args.url;
        const method = args.method || "GET";
        const headers = args.headers || {};
        const body = args.body;
        const timeout = (args.timeout || 30) * 1000;
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), timeout);
            const resp = await fetch(url, {
                method,
                headers,
                body: body || undefined,
                signal: controller.signal,
            });
            clearTimeout(timeoutId);
            const text = await resp.text();
            return `HTTP ${resp.status}: ${text.slice(0, 10000)}`;
        }
        catch (e) {
            return `HTTP request error: ${e.message}`;
        }
    },
    async listAgentJobs(userId) {
        return prisma.agentJob.findMany({
            where: { userId },
            include: { outputFiles: true, skill: true },
            orderBy: { createdAt: "desc" },
        });
    },
    async getAgentJob(userId, jobId) {
        return prisma.agentJob.findFirst({
            where: { id: jobId, userId },
            include: { outputFiles: true, skill: true },
        });
    },
    async deleteAgentJob(userId, jobId) {
        const job = await prisma.agentJob.findFirst({
            where: { id: jobId, userId },
            include: { outputFiles: true },
        });
        if (!job)
            return null;
        // Delete generated files from disk
        for (const file of job.outputFiles) {
            try {
                if (fs.existsSync(file.filePath)) {
                    fs.unlinkSync(file.filePath);
                }
            }
            catch { }
        }
        // Delete job (outputFiles cascade delete in DB)
        await prisma.agentJob.delete({ where: { id: jobId } });
        return job;
    },
    async retryAgentJob(userId, jobId) {
        const job = await prisma.agentJob.findFirst({
            where: { id: jobId, userId },
        });
        if (!job)
            return null;
        // Create a new job with the same prompt + skill
        const newJob = await this.createAgentJob(userId, job.prompt, job.skillId || undefined);
        return newJob;
    },
    async deleteAllAgentJobs(userId) {
        const jobs = await prisma.agentJob.findMany({
            where: { userId },
            include: { outputFiles: true },
        });
        // Delete all generated files from disk
        for (const job of jobs) {
            for (const file of job.outputFiles) {
                try {
                    if (fs.existsSync(file.filePath)) {
                        fs.unlinkSync(file.filePath);
                    }
                }
                catch { }
            }
        }
        // Delete all jobs (outputFiles cascade delete)
        const result = await prisma.agentJob.deleteMany({ where: { userId } });
        return result.count;
    },
    async getGeneratedFile(userId, fileId) {
        const file = await prisma.generatedFile.findUnique({
            where: { id: fileId },
            include: { agentJob: true },
        });
        if (!file || file.agentJob.userId !== userId)
            return null;
        return file;
    },
    async listModels(userId) {
        if (userId) {
            const models = await aiProviderService.listModels(userId);
            return models;
        }
        // Fallback: return curated OpenAI models (server-level)
        throw new Error("No AI provider configured. Go to Settings → AI Provider to add your API key.");
    },
};
//# sourceMappingURL=agent.service.js.map