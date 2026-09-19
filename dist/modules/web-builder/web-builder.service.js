import { prisma } from "../../lib/prisma.js";
import { logger } from "../../config/logger.js";
import { env } from "../../config/env.js";
import { aiProviderService, buildChatRequestBody } from "../ai-provider/ai-provider.service.js";
import { mcpCallTool } from "../mcp-connections/mcp-client.js";
// ─── Multi-Agent Code Generation System ───
/**
 * The Web Builder Agent uses a multi-agent loop:
 *
 *  1. CODE WRITER agent  — generates full HTML/CSS/JS for the landing page
 *  2. CODE REVIEWER agent — reviews the code for bugs, accessibility, responsiveness
 *  3. CODE FIXER agent    — if issues are found, fixes them
 *
 * The loop runs: write → review → (fix if needed) → review → ... until the
 * reviewer says "pass" or we hit the max iteration count.
 *
 * Once the code is clean, it can be published to WordPress.
 */
const MAX_ITERATIONS = 3;
// ─── Agent Prompts ───
function buildCodeWriterPrompt(designSpec, brandInfo, websiteUrl) {
    return `You are an expert front-end developer and web designer. Your job is to write production-ready HTML/CSS code for a landing page.

## DESIGN SPECIFICATION
${designSpec}

## BRAND INFO
${brandInfo}

## CURRENT WEBSITE
${websiteUrl}

## YOUR TASK
Write a COMPLETE, self-contained landing page as a single HTML document with embedded CSS (in a <style> tag) and any necessary JavaScript (in a <script> tag at the bottom).

## REQUIREMENTS
1. **Self-contained**: All CSS must be in a <style> tag inside the HTML. All JS must be in a <script> tag. No external CSS/JS files except Google Fonts and Font Awesome (CDN links are OK).
2. **Responsive**: Must work perfectly on mobile (320px), tablet (768px), and desktop (1200px+). Use CSS Grid and Flexbox. Use clamp() for fluid typography.
3. **Modern CSS**: Use CSS custom properties (variables) for colors, fonts, spacing. Use modern CSS features (grid, flexbox, clamp, gap, aspect-ratio).
4. **Accessibility**: Semantic HTML5 elements (header, nav, main, section, footer, article). Proper ARIA labels. Alt text on images. Sufficient color contrast. Keyboard-navigable.
5. **Performance**: No heavy frameworks. Vanilla HTML/CSS/JS only. Lazy-load images. Minimal JavaScript.
6. **SEO**: Proper heading hierarchy (single H1, then H2s, then H3s). Meta description in a comment. Open Graph tags in a comment. Schema.org JSON-LD in a <script type="application/ld+json"> tag.
7. **Conversion**: Clear CTA buttons with proper hover states. Trust signals. Social proof sections. Above-the-fold hero with strong value proposition.
8. **Colors**: Use the EXACT hex colors from the design specification. Set them as CSS custom properties.
9. **Typography**: Use the EXACT Google Fonts from the design specification. Load them via <link> in the head.
10. **Images**: Use placeholder images from Unsplash (https://images.unsplash.com/...) or use CSS gradients/SVGs for visual elements. Include width/height attributes for layout stability.
11. **Animations**: Subtle CSS animations for scroll reveal, hover effects, and transitions. Use Intersection Observer for scroll animations.
12. **Sections**: Include ALL sections from the design specification in the exact order specified.
13. **FULL-WIDTH LAYOUT (critical)**: Section backgrounds MUST stretch edge-to-edge across the viewport. NEVER wrap the whole page or multiple sections inside a single fixed-width container (e.g. `.container;
    {
        max - width;
        1180;
        px;
    }
    ` around everything). The correct pattern: ` ` takes full viewport width with its own background, and only the INNER content sits in a centered wrapper — e.g. `;
    section;
    {
        width: 100 % ;
        padding: 80;
        px;
        0;
    }
    ` + `.section - inner;
    {
        max - width;
        1180;
        px;
        margin: 0;
        auto;
        padding: 0;
        24;
        px;
    }
    `. Hero, feature bands, testimonial strips, CTA blocks must all bleed to the edges.

## OUTPUT FORMAT
Output ONLY the raw HTML code. Start with <!DOCTYPE html> and end with </html>. Do NOT wrap in markdown code blocks. Do NOT add any explanation text before or after the HTML. Just the raw HTML document.`;
}
function buildCodeReviewerPrompt() {
    return `You are a strict, thorough code reviewer. Your job is to review HTML/CSS/JS code for a landing page and find ALL bugs, issues, and improvements needed.

## REVIEW CHECKLIST
Check for ALL of the following:

### HTML Issues
- Missing or incorrect DOCTYPE
- Missing meta viewport tag
- Missing charset declaration
- Broken or unclosed tags
- Missing alt attributes on images
- Non-semantic HTML (divs where section/article/nav should be)
- Missing ARIA labels on interactive elements
- Heading hierarchy issues (multiple H1s, skipped levels)
- Missing form labels

### CSS Issues
- Unclosed braces or missing semicolons
- Invalid CSS properties or values
- Missing responsive breakpoints (mobile, tablet, desktop)
- Fixed widths that break on mobile
- Whole page or multiple sections trapped inside one fixed-width container — section backgrounds MUST reach the viewport edges; only inner content gets max-width
- Missing hover/focus states on interactive elements
- Insufficient color contrast (WCAG AA: 4.5:1 for normal text, 3:1 for large text)
- Missing CSS custom properties for colors/fonts
- Z-index issues
- Overflow issues

### JavaScript Issues
- Missing null checks
- Event listeners without cleanup
- Missing error handling
- Console.log left in code
- Variables used before declaration

### Responsive Design
- No mobile breakpoint
- Text too small on mobile (minimum 16px)
- Buttons too small for touch (minimum 44px)
- Horizontal scroll on mobile
- Images not responsive (missing max-width: 100%)

### SEO
- Missing or multiple H1 tags
- Missing meta description
- Missing Open Graph tags
- Missing JSON-LD schema
- Missing canonical link

### Performance
- Render-blocking resources
- Unoptimized images (no width/height)
- Excessive DOM nesting
- Unused CSS

## OUTPUT FORMAT
Respond in this EXACT format:

VERDICT: pass
or
VERDICT: fix

ISSUES:
- [issue category] description of the issue and how to fix it
- [issue category] another issue
(only list issues if verdict is "fix")

If the code is production-ready with no significant issues, output VERDICT: pass with no issues listed.
If there are ANY issues that would affect the rendering, functionality, accessibility, SEO, or user experience, output VERDICT: fix and list every issue.`;
}
function buildCodeFixerPrompt(issues) {
    return `You are an expert front-end developer. The code reviewer found the following issues in the landing page code. Fix ALL of them.

## ISSUES TO FIX
${issues.map((issue, i) => `${i + 1}. ${issue}`).join("\n")}

## YOUR TASK
Fix every single issue listed above. Output the COMPLETE, fixed HTML document. Do not output just the changed parts — output the entire HTML file from <!DOCTYPE html> to </html>.

## RULES
- Fix ALL listed issues, not just some
- Do not introduce new issues
- Keep all working code intact
- Maintain the same design and visual appearance
- Output ONLY the raw HTML code, no markdown code blocks, no explanations`;
}
// ─── AI Call Helper ───
async function callAi(userId, systemPrompt, userPrompt, model) {
    const providerConfig = await aiProviderService.getUserProvider(userId);
    if (!providerConfig) {
        throw new Error("No AI provider configured. Go to Settings → AI Provider to add your API key.");
    }
    const apiUrl = aiProviderService.getProviderUrl(providerConfig.provider);
    const apiKey = providerConfig.apiKey;
    const aiModel = model || providerConfig.defaultModel;
    logger.info({ userId, model: aiModel, provider: providerConfig.provider, apiUrl }, "Web Builder callAi: preparing AI call");
    const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
    };
    if (apiUrl.includes("openrouter.ai")) {
        headers["HTTP-Referer"] = env.APP_URL;
        headers["X-Title"] = env.APP_NAME;
    }
    // Landing pages are large documents (~10-20K tokens of HTML) and GPT-5.x
    // reasoning models count reasoning tokens against the same budget — a
    // small cap produces empty responses.
    const body = buildChatRequestBody({
        model: aiModel,
        messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
        ],
        maxTokens: 64000,
    });
    logger.info({ userId, model: aiModel, bodyKeys: Object.keys(body) }, "Web Builder callAi: sending fetch request");
    // Retry once on empty content — reasoning models occasionally exhaust the
    // completion budget on thinking and return "".
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const response = await fetch(`${apiUrl}/chat/completions`, {
                method: "POST",
                headers,
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(240000),
            });
            if (!response.ok) {
                const errText = await response.text();
                logger.error({ userId, status: response.status, errText: errText.slice(0, 500) }, "Web Builder callAi: AI API returned error");
                throw new Error(`AI call failed: HTTP ${response.status} — ${errText.slice(0, 300)}`);
            }
            const data = await response.json();
            const choice = data.choices?.[0];
            const content = choice?.message?.content || "";
            logger.info({
                userId,
                attempt,
                contentLength: content.length,
                finishReason: choice?.finish_reason,
                completionTokens: data.usage?.completion_tokens,
                reasoningTokens: data.usage?.completion_tokens_details?.reasoning_tokens,
            }, "Web Builder callAi: AI response received");
            if (content.trim().length > 0)
                return content;
            logger.warn({ userId, attempt, finishReason: choice?.finish_reason }, "Web Builder callAi: empty content, retrying");
        }
        catch (err) {
            if (attempt === 1) {
                logger.error({ userId, error: err instanceof Error ? err.message : String(err) }, "Web Builder callAi: fetch failed");
                throw err;
            }
            logger.warn({ userId, attempt, error: err instanceof Error ? err.message : String(err) }, "Web Builder callAi: attempt failed, retrying");
        }
    }
    return "";
}
// ─── HTML Extraction ───
function extractHtml(content) {
    // If the AI wrapped it in markdown code blocks, extract it
    const codeBlockMatch = content.match(/```(?:html)?\s*([\s\S]*?)```/i);
    if (codeBlockMatch) {
        return codeBlockMatch[1].trim();
    }
    // Find <!DOCTYPE html> ... </html>
    const docMatch = content.match(/(<!DOCTYPE html>[\s\S]*<\/html>)/i);
    if (docMatch) {
        return docMatch[1].trim();
    }
    return content.trim();
}
// ─── Review Parser ───
function parseReview(content) {
    const verdictMatch = content.match(/VERDICT:\s*(pass|fix)/i);
    const verdict = verdictMatch ? verdictMatch[1].toLowerCase() : "fix";
    const issues = [];
    const issuesMatch = content.match(/ISSUES:\s*([\s\S]*?)(?:$|(?=\n[A-Z]+:))/i);
    if (issuesMatch) {
        const issueLines = issuesMatch[1].split("\n").map((l) => l.trim()).filter((l) => l.startsWith("-") || l.match(/^\d+\./));
        for (const line of issueLines) {
            issues.push(line.replace(/^[-\d.\s]+/, "").trim());
        }
    }
    return { verdict, issues };
}
// ─── Main Build Function ───
export const webBuilderService = {
    /**
     * Multi-agent code generation loop:
     * 1. Code Writer writes the landing page HTML
     * 2. Code Reviewer reviews it
     * 3. If issues found, Code Fixer fixes them
     * 4. Loop until pass or max iterations
     */
    async buildLandingPage(userId, designSpec, brandInfo, websiteUrl, model) {
        logger.info({ userId, websiteUrl }, "Web Builder: starting multi-agent code generation");
        const reviews = [];
        let currentHtml = "";
        let iteration = 0;
        // ─── Step 1: Code Writer generates initial HTML ───
        logger.info({ userId, iteration: 1 }, "Web Builder: Code Writer agent generating initial HTML");
        const writerPrompt = buildCodeWriterPrompt(designSpec, brandInfo, websiteUrl);
        let writerResponse;
        try {
            writerResponse = await callAi(userId, writerPrompt, "Write the complete landing page HTML now.", model);
        }
        catch (err) {
            logger.error({ userId, error: err instanceof Error ? err.message : String(err) }, "Web Builder: Code Writer agent failed");
            return {
                success: false,
                html: "",
                iterations: 0,
                reviews: [],
                finalReview: { issues: [err instanceof Error ? err.message : "Unknown error"], verdict: "fix" },
                error: `Code Writer agent failed: ${err instanceof Error ? err.message : "Unknown error"}`,
            };
        }
        currentHtml = extractHtml(writerResponse);
        if (!currentHtml || !currentHtml.includes("<")) {
            return {
                success: false,
                html: "",
                iterations: 0,
                reviews: [],
                finalReview: { issues: ["Code writer produced no valid HTML"], verdict: "fix" },
                error: "Code writer agent failed to produce valid HTML",
            };
        }
        logger.info({ userId, htmlLength: currentHtml.length }, "Web Builder: initial HTML generated");
        // ─── Step 2-4: Review → Fix loop ───
        const reviewerSystemPrompt = buildCodeReviewerPrompt();
        for (iteration = 1; iteration <= MAX_ITERATIONS; iteration++) {
            logger.info({ userId, iteration }, "Web Builder: Code Reviewer agent reviewing code");
            const reviewResponse = await callAi(userId, reviewerSystemPrompt, `Review this landing page HTML code:\n\n${currentHtml}`, model);
            const review = parseReview(reviewResponse);
            reviews.push({ iteration, issues: review.issues, verdict: review.verdict });
            logger.info({ userId, iteration, verdict: review.verdict, issueCount: review.issues.length }, "Web Builder: review complete");
            if (review.verdict === "pass" || review.issues.length === 0) {
                // Code is clean — exit the loop
                logger.info({ userId, iteration }, "Web Builder: code passed review, exiting loop");
                return {
                    success: true,
                    html: currentHtml,
                    iterations: iteration,
                    reviews,
                    finalReview: { issues: [], verdict: "pass" },
                };
            }
            if (iteration === MAX_ITERATIONS) {
                // Hit max iterations — return what we have with warnings
                logger.warn({ userId, iteration }, "Web Builder: max iterations reached, returning best effort");
                return {
                    success: true,
                    html: currentHtml,
                    iterations: iteration,
                    reviews,
                    finalReview: { issues: review.issues, verdict: "fix" },
                };
            }
            // ─── Step 3: Code Fixer fixes the issues ───
            logger.info({ userId, iteration, issueCount: review.issues.length }, "Web Builder: Code Fixer agent fixing issues");
            const fixerPrompt = buildCodeFixerPrompt(review.issues);
            const fixerResponse = await callAi(userId, fixerPrompt, `Fix all issues in this landing page HTML:\n\n${currentHtml}`, model);
            currentHtml = extractHtml(fixerResponse);
            if (!currentHtml || !currentHtml.includes("<")) {
                // Fixer failed — keep the previous version
                logger.warn({ userId, iteration }, "Web Builder: fixer produced invalid output, keeping previous version");
            }
            else {
                logger.info({ userId, iteration, htmlLength: currentHtml.length }, "Web Builder: code fixed");
            }
        }
        return {
            success: true,
            html: currentHtml,
            iterations: MAX_ITERATIONS,
            reviews,
            finalReview: { issues: ["Max iterations reached"], verdict: "fix" },
        };
    },
    /**
     * Publish the generated HTML to WordPress as a page
     */
    async publishToWordPress(userId, html, pageTitle, status = "draft", renderOptions) {
        // Extract schema from the HTML (same logic as wordpress.service.ts)
        let schemaJson = null;
        let cleanHtml = html;
        cleanHtml = cleanHtml.replace(/<script\s+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi, (_match, json) => {
            const trimmed = String(json).trim();
            try {
                const parsed = JSON.parse(trimmed);
                if (parsed && (parsed["@context"] || (parsed["@graph"] && Array.isArray(parsed["@graph"])))) {
                    schemaJson = trimmed;
                }
            }
            catch { /* not valid JSON-LD */ }
            return "";
        });
        // Additional MCP: if the user has an enabled MCP connection, publish the
        // landing page through it — create_content accepts render_* fields so the
        // page gets full custom HTML rendering in a single call.
        const mcpConn = await prisma.mcpConnection.findFirst({
            where: { userId, enabled: true },
            orderBy: { createdAt: "asc" },
        });
        if (mcpConn) {
            try {
                const mcpArgs = {
                    post_type: "page",
                    title: pageTitle,
                    content: cleanHtml,
                    status,
                    render_enabled: true,
                    render_html: cleanHtml,
                    // Default to the site's extracted (live) header/footer so landing
                    // pages carry the site identity — 'none' for standalone pages.
                    header_type: renderOptions?.headerType || "extracted",
                    footer_type: renderOptions?.footerType || "extracted",
                };
                if (renderOptions?.headerElementorId)
                    mcpArgs.header_elementor_id = renderOptions.headerElementorId;
                if (renderOptions?.footerElementorId)
                    mcpArgs.footer_elementor_id = renderOptions.footerElementorId;
                if (schemaJson) {
                    mcpArgs.schema_json = schemaJson;
                }
                const mcpResult = await mcpCallTool(mcpConn.url, mcpConn.token, "create_content", mcpArgs);
                if (!mcpResult.ok) {
                    return { success: false, error: `MCP publish failed: ${mcpResult.text.slice(0, 300)}` };
                }
                // The plugin returns the formatted post as JSON text.
                let postId;
                let permalink;
                try {
                    const data = JSON.parse(mcpResult.text);
                    postId = typeof data.id === "number" ? data.id : (typeof data.post_id === "number" ? data.post_id : undefined);
                    permalink = typeof data.url === "string" ? data.url : (typeof data.permalink === "string" ? data.permalink : undefined);
                }
                catch { /* result was not JSON — still a success */ }
                // Record the post locally when a WordPress site record exists.
                const site = await prisma.wordPressSite.findFirst({
                    where: { userId, connected: true },
                    orderBy: { updatedAt: "desc" },
                });
                if (site && postId) {
                    await prisma.wordPressPost.create({
                        data: {
                            siteId: site.id,
                            wpPostId: postId,
                            title: pageTitle,
                            content: cleanHtml,
                            status: status === "publish" ? "publish" : "draft",
                            permalink: permalink || "",
                        },
                    });
                }
                logger.info({ userId, postId, permalink, mcpServer: mcpConn.name }, "Web Builder: landing page published via Additional MCP");
                return { success: true, postId, permalink };
            }
            catch (err) {
                logger.error({ err, mcpServer: mcpConn.name }, "Web Builder: MCP publish failed");
                return { success: false, error: `MCP publish error: ${err instanceof Error ? err.message : "Unknown"}` };
            }
        }
        // Fall back to the direct WordPress REST integration (legacy plugin).
        const site = await prisma.wordPressSite.findFirst({
            where: { userId, connected: true },
            orderBy: { updatedAt: "desc" },
        });
        if (!site) {
            return { success: false, error: "No connected WordPress site or MCP connection found. Connect your WordPress site first." };
        }
        const pluginHeaders = {
            "X-Quasar-Token": site.token,
            "Content-Type": "application/json",
        };
        const pageData = {
            title: pageTitle,
            content: cleanHtml,
            status,
            schema_json: schemaJson || "",
        };
        try {
            // Use the new /pages endpoint in the WordPress plugin
            const wpRes = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/pages`, {
                method: "POST",
                headers: pluginHeaders,
                body: JSON.stringify(pageData),
            });
            if (!wpRes.ok) {
                const errText = await wpRes.text();
                logger.error({ errText, status: wpRes.status }, "Web Builder: WordPress page creation failed");
                return { success: false, error: `WordPress rejected the page: HTTP ${wpRes.status} — ${errText.slice(0, 200)}` };
            }
            const wpResult = await wpRes.json();
            // Store in our database
            await prisma.wordPressPost.create({
                data: {
                    siteId: site.id,
                    wpPostId: wpResult.post_id,
                    title: pageTitle,
                    content: cleanHtml,
                    status: status === "publish" ? "publish" : "draft",
                    permalink: wpResult.permalink,
                },
            });
            logger.info({ userId, postId: wpResult.post_id, permalink: wpResult.permalink }, "Web Builder: page published to WordPress");
            return {
                success: true,
                postId: wpResult.post_id,
                permalink: wpResult.permalink,
            };
        }
        catch (err) {
            return { success: false, error: `Publish error: ${err instanceof Error ? err.message : "Unknown"}` };
        }
    },
    /**
     * Update an existing WordPress page with new content
     */
    async updateWordPressPage(userId, pageId, html, pageTitle, status = "publish") {
        const site = await prisma.wordPressSite.findFirst({
            where: { userId, connected: true },
            orderBy: { updatedAt: "desc" },
        });
        if (!site) {
            return { success: false, error: "No connected WordPress site found." };
        }
        const pluginHeaders = {
            "X-Quasar-Token": site.token,
            "Content-Type": "application/json",
        };
        // Extract schema
        let schemaJson = null;
        let cleanHtml = html;
        cleanHtml = cleanHtml.replace(/<script\s+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi, (_match, json) => {
            const trimmed = String(json).trim();
            try {
                const parsed = JSON.parse(trimmed);
                if (parsed && (parsed["@context"] || (parsed["@graph"] && Array.isArray(parsed["@graph"])))) {
                    schemaJson = trimmed;
                }
            }
            catch { /* not valid JSON-LD */ }
            return "";
        });
        const pageData = {
            title: pageTitle,
            content: cleanHtml,
            status,
            schema_json: schemaJson || "",
        };
        try {
            const wpRes = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/pages/${pageId}`, {
                method: "PATCH",
                headers: pluginHeaders,
                body: JSON.stringify(pageData),
            });
            if (!wpRes.ok) {
                const errText = await wpRes.text();
                logger.error({ errText, status: wpRes.status }, "Web Builder: WordPress page update failed");
                return { success: false, error: `WordPress rejected the update: HTTP ${wpRes.status}` };
            }
            const wpResult = await wpRes.json();
            return {
                success: true,
                postId: wpResult.post.id,
                permalink: wpResult.post.permalink,
            };
        }
        catch (err) {
            return { success: false, error: `Update error: ${err instanceof Error ? err.message : "Unknown"}` };
        }
    },
    /**
     * List WordPress pages (post_type = 'page') from the connected site
     */
    async listPages(userId) {
        const site = await prisma.wordPressSite.findFirst({
            where: { userId, connected: true },
            orderBy: { updatedAt: "desc" },
        });
        if (!site) {
            return { success: false, error: "No connected WordPress site found." };
        }
        try {
            const wpRes = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/pages`, {
                headers: { "X-Quasar-Token": site.token },
            });
            if (!wpRes.ok) {
                return { success: false, error: `Failed to list pages: HTTP ${wpRes.status}` };
            }
            const data = await wpRes.json();
            return { success: true, pages: data.pages };
        }
        catch (err) {
            return { success: false, error: `List pages error: ${err instanceof Error ? err.message : "Unknown"}` };
        }
    },
};
//# sourceMappingURL=web-builder.service.js.map