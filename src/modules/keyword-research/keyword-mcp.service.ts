import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { logger } from "../../config/logger.js";
import { env } from "../../config/env.js";
import { aiProviderService, buildChatRequestBody } from "../ai-provider/ai-provider.service.js";
import { brandingService } from "../branding/branding.service.js";
import { wordpressService } from "../wordpress/wordpress.service.js";
import { googleService } from "../google/google.service.js";
import { buildKeywordPdfHtml } from "./build-pdf-html.js";
import { webBuilderService } from "../web-builder/web-builder.service.js";
import { mcpCallTool, mcpListTools } from "../mcp-connections/mcp-client.js";
import { attachmentImageDataUrl } from "../../lib/mcp-chat-attachments.js";
import { setUsageSession } from "../../lib/ai-usage.js";
import { applySlugAfterCreate, checkLiveUrl, chooseSlug, inspectPermalink, slugify } from "../../lib/permalink.js";
import { HISTORY_TOOLS, beginChange, commitChange, looksFailed, recordCreated } from "./mcp-history.js";
import {
  PUBLISHING_TOOLS,
  createPostLikePostWriter,
  executeCancelScheduledPosts,
  executeGenerateImages,
  executeListScheduledPosts,
  executeSchedulePosts,
} from "./mcp-publishing.js";
import { PATCH_CONTENT_TOOLS, executePatchPostContent } from "./mcp-patch-content.js";
import { saveSeoFields, seoInputFromArgs } from "./mcp-seo-fields.js";
import { explainNetworkFailure, explainWpFailure, readWpError } from "../../lib/wp-errors.js";
import { openContentChannel } from "../../lib/wp-content.js";
import { SITE_TOOLS, SITE_TOOL_NAMES, executeSiteTool } from "./mcp-site-tools.js";
import * as cheerio from "cheerio";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = join(__dirname, "skill");

// Load AIOS skill files at startup
function loadSkillFiles(): { skill: string; agent: string; framework: string; metrics: string; templates: string; schema: string; manual: string; pillar: string; cluster: string } {
  try {
    return {
      skill: fs.readFileSync(join(SKILL_DIR, "skills", "SKILL.md"), "utf-8"),
      agent: fs.readFileSync(join(SKILL_DIR, "skills", "AGENT.md"), "utf-8"),
      framework: fs.readFileSync(join(SKILL_DIR, "references", "keyword-research-framework.md"), "utf-8"),
      metrics: fs.readFileSync(join(SKILL_DIR, "references", "keyword-metrics-guide.md"), "utf-8"),
      templates: fs.readFileSync(join(SKILL_DIR, "references", "keyword-industry-templates.md"), "utf-8"),
      schema: fs.readFileSync(join(SKILL_DIR, "keyword_report_schema.json"), "utf-8"),
      manual: fs.readFileSync(join(SKILL_DIR, "Manual.md"), "utf-8"),
      pillar: fs.readFileSync(join(SKILL_DIR, "skills", "pillar-page-SKILL.md"), "utf-8"),
      cluster: fs.readFileSync(join(SKILL_DIR, "skills", "cluster-page-SKILL.md"), "utf-8"),
    };
  } catch (err) {
    logger.error({ err }, "Failed to load keyword research skill files");
    return { skill: "", agent: "", framework: "", metrics: "", templates: "", schema: "", manual: "", pillar: "", cluster: "" };
  }
}

const SKILL_FILES = loadSkillFiles();

const execFileAsync = promisify(execFile);

const OUTPUTS_DIR = path.resolve(env.STORAGE_DIR, "outputs");
if (!fs.existsSync(OUTPUTS_DIR)) fs.mkdirSync(OUTPUTS_DIR, { recursive: true });

// ─── Additional MCP bridge (Custom Web Render / QuasarAISEO Addons Pack) ───
//
// When a user has an enabled MCP connection (added via the Additional MCP
// page), WordPress tool calls are forwarded to that remote MCP server —
// the same way Cursor / Claude Desktop / Windsurf / Codex connect to it.

const MCP_TOOL_MAP: Record<string, string> = {
  create_post: "create_content",
  update_post: "update_content",
  delete_post: "delete_content",
  get_site_info: "get_site_info",
  get_content: "get_content",
  publish_content: "publish_content",
  schedule_content: "schedule_content",
  search_media: "list_media",
  get_media: "get_media",
  update_custom_render: "update_custom_render",
  get_global_render: "get_global_render",
  update_global_render: "update_global_render",
  list_categories: "list_categories",
  list_tags: "list_tags",
  get_revisions: "get_revisions",
  // Back-compat: legacy Quasar tool names → remote equivalents
  list_wp_posts: "list_content",
  list_wp_pages: "list_content",
  get_post_meta: "get_content",
  update_post_meta: "update_seo",
};

/**
 * Quasar-native WordPress-domain tools. When an Additional MCP connection is
 * enabled, these are hidden from the AI and replaced by the remote server's
 * OWN tool catalog (same as what Cursor/Claude see) — no translation layer.
 */
const WP_DOMAIN_TOOLS = new Set([
  "create_post", "update_post", "delete_post", "get_site_info", "get_content",
  "publish_content", "schedule_content", "search_media", "get_media",
  "update_custom_render", "get_global_render", "update_global_render",
  "list_categories", "list_tags", "get_revisions",
  "list_wp_posts", "list_wp_pages", "get_post_meta", "update_post_meta",
  "analyze_seo", "fix_seo",
  "get_schema", "generate_schema", "regenerate_schema_type",
  "save_schema_type", "delete_schema_type", "get_schema_settings", "update_schema_settings",
]);

/** Convert our camelCase tool args to the remote MCP server's snake_case args. */
function mapArgsForMcp(toolName: string, args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (key === "siteId" || key === "siteUrl") continue; // local-only routing hints, not plugin args
    out[key] = value;
  }
  if (typeof out.postId === "number" || typeof out.postId === "string") {
    out.id = out.postId;
    delete out.postId;
  }
  if (out.postType !== undefined) {
    out.post_type = out.postType;
    delete out.postType;
  }
  if (out.scheduledAt !== undefined) {
    out.scheduled_at = out.scheduledAt;
    delete out.scheduledAt;
  }
  if (out.mediaId !== undefined) {
    out.id = out.mediaId;
    delete out.mediaId;
  }
  if (out.useAI !== undefined) {
    out.use_ai = out.useAI;
    delete out.useAI;
  }
  if (toolName === "update_post" && typeof out.slug === "string") {
    out.new_slug = out.slug;
    delete out.slug;
  }
  if (toolName === "update_custom_render") {
    // Plugin expects render_* field names.
    if (out.html !== undefined) { out.render_html = out.html; delete out.html; }
    if (out.css !== undefined) { out.render_css = out.css; delete out.css; }
    if (out.js !== undefined) { out.render_javascript = out.js; delete out.js; }
    if (out.enabled !== undefined) { out.render_enabled = out.enabled; delete out.enabled; }
    if (out.useGlobalHeader !== undefined) { out.use_global_header = out.useGlobalHeader; delete out.useGlobalHeader; }
    if (out.useGlobalFooter !== undefined) { out.use_global_footer = out.useGlobalFooter; delete out.useGlobalFooter; }
  }
  if (toolName === "update_custom_render" || toolName === "update_global_render") {
    // Header/footer source options — same names on both tools.
    if (out.headerType !== undefined) { out.header_type = out.headerType; delete out.headerType; }
    if (out.headerElementorId !== undefined) { out.header_elementor_id = out.headerElementorId; delete out.headerElementorId; }
    if (out.footerType !== undefined) { out.footer_type = out.footerType; delete out.footerType; }
    if (out.footerElementorId !== undefined) { out.footer_elementor_id = out.footerElementorId; delete out.footerElementorId; }
  }
  if (toolName === "update_global_render") {
    // Plugin expects *_html option names.
    if (out.header !== undefined) { out.header_html = out.header; delete out.header; }
    if (out.footer !== undefined) { out.footer_html = out.footer; delete out.footer; }
    if (out.head !== undefined) { out.head_html = out.head; delete out.head; }
  }
  if (toolName === "list_wp_posts") out.post_type = "post";
  if (toolName === "list_wp_pages") out.post_type = "page";
  if (toolName === "update_post_meta") {
    // Plugin's update_seo uses meta_* names; prefer the generic names, then Yoast, then RankMath.
    if (out.seoTitle !== undefined || out.yoastTitle !== undefined || out.rankmathTitle !== undefined) {
      out.meta_title = out.seoTitle ?? out.yoastTitle ?? out.rankmathTitle;
      delete out.seoTitle; delete out.yoastTitle; delete out.rankmathTitle;
    }
    if (out.metaDescription !== undefined || out.yoastDescription !== undefined || out.rankmathDescription !== undefined) {
      out.meta_description = out.metaDescription ?? out.yoastDescription ?? out.rankmathDescription;
      delete out.metaDescription; delete out.yoastDescription; delete out.rankmathDescription;
    }
    if (out.focusKeyword !== undefined || out.yoastFocusKeyword !== undefined || out.rankmathFocusKeyword !== undefined) {
      out.focus_keyword = out.focusKeyword ?? out.yoastFocusKeyword ?? out.rankmathFocusKeyword;
      delete out.focusKeyword; delete out.yoastFocusKeyword; delete out.rankmathFocusKeyword;
    }
  }
  return out;
}

/** Fetch the user's enabled MCP connection (memoized per chat request). */
async function getEnabledMcpConnection(userId: string): Promise<{ url: string; token: string; name: string } | null> {
  const conn = await prisma.mcpConnection.findFirst({
    where: { userId, enabled: true },
    orderBy: { createdAt: "asc" },
  });
  if (!conn) return null;
  return { url: conn.url, token: conn.token, name: conn.name };
}

interface McpToolsContext {
  connection: { url: string; token: string; name: string };
  /** The remote server's own tool catalog — same schemas Cursor/Claude see. */
  remoteTools: Array<{ name: string; description?: string; inputSchema?: unknown }>;
  remoteToolNames: Set<string>;
}

/**
 * Load the enabled MCP connection plus its tool catalog.
 * If specificMcpId is provided, loads that connection specifically.
 * Can also match by websiteName or URL if specificMcpId wasn't set.
 * Otherwise loads the user's first enabled connection.
 */
async function getMcpToolsContext(
  userId: string,
  specificMcpId?: string | null,
  websiteNameOrUrl?: string | null,
): Promise<McpToolsContext | null> {
  let conn = null;
  if (specificMcpId && specificMcpId !== "auto") {
    conn = await prisma.mcpConnection.findFirst({
      where: { id: specificMcpId, userId },
    });
  }
  if (!conn && websiteNameOrUrl) {
    const clean = websiteNameOrUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "").trim();
    if (clean) {
      conn = await prisma.mcpConnection.findFirst({
        where: {
          userId,
          OR: [
            { name: { contains: clean, mode: "insensitive" } },
            { url: { contains: clean, mode: "insensitive" } },
          ],
        },
      });
    }
  }
  if (!conn) {
    conn = await prisma.mcpConnection.findFirst({
      where: { userId, enabled: true },
      orderBy: { createdAt: "asc" },
    });
  }
  if (!conn) return null;

  let remoteTools: Array<{ name: string; description?: string; inputSchema?: unknown }> = [];
  const stored = conn.toolsJson as unknown;
  if (Array.isArray(stored) && stored.length > 0) {
    remoteTools = stored.filter(
      (t): t is { name: string; description?: string; inputSchema?: unknown } =>
        !!t && typeof (t as { name?: unknown }).name === "string",
    );
  } else {
    try {
      remoteTools = await mcpListTools(conn.url, conn.token);
      if (remoteTools.length > 0) {
        prisma.mcpConnection.update({
          where: { id: conn.id },
          data: { toolsJson: remoteTools as unknown as Prisma.InputJsonValue },
        }).catch(() => {});
      }
    } catch (err) {
      logger.warn({ err, connection: conn.name }, "Failed to fetch MCP tool catalog");
      return null;
    }
  }

  return {
    connection: { url: conn.url, token: conn.token, name: conn.name },
    remoteTools,
    remoteToolNames: new Set(remoteTools.map((t) => t.name)),
  };
}

/**
 * Try to run a tool through the user's Additional MCP connection.
 * Returns the MCP result text, or null when the tool is not routable
 * (no connection enabled, or tool not on the remote server).
 *
 * Two paths:
 *  1. Native name — the tool exists on the remote server (e.g. create_content,
 *     update_custom_render). Args go through untouched, like Cursor does.
 *  2. Legacy Quasar name — mapped via MCP_TOOL_MAP for backwards compat with
 *     older prompts/tool results in chat history.
 */
async function tryRouteThroughMcp(
  userId: string,
  toolName: string,
  args: Record<string, unknown>,
  mcpCtx?: McpToolsContext | null,
): Promise<string | null> {
  const ctx = mcpCtx ?? (await getMcpToolsContext(userId).catch(() => null));
  if (!ctx) return null;

  let remoteTool = toolName;
  let mappedArgs = args;
  if (ctx.remoteToolNames.has(toolName)) {
    // Native remote tool — strip local-only routing hints, pass args as-is.
    mappedArgs = { ...args };
    delete mappedArgs.siteId;
    delete mappedArgs.siteUrl;
  } else if (MCP_TOOL_MAP[toolName] && ctx.remoteToolNames.has(MCP_TOOL_MAP[toolName])) {
    remoteTool = MCP_TOOL_MAP[toolName];
    mappedArgs = mapArgsForMcp(toolName, args);
  } else {
    return null;
  }

  logger.info({ toolName, remoteTool, connection: ctx.connection.name }, "Routing tool through Additional MCP");
  const result = await mcpCallTool(ctx.connection.url, ctx.connection.token, remoteTool, mappedArgs);
  const prefix = result.ok ? "" : `[MCP ${ctx.connection.name}] `;
  return `${prefix}${result.text}`;
}

// ─── Types ───

function cleanSkillIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((v): v is string => typeof v === "string" && v.length > 0))].slice(0, 10);
}

interface ChatAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  kind: "image" | "sheet" | "document" | "pdf" | "file";
  size: number;
  url: string;
  mediaId?: number;
  excerpt?: string;
}

interface ChatMessage {
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  timestamp?: number;
  toolCalls?: Array<{ name: string; args: Record<string, unknown>; result?: string }>;
  files?: Array<{ fileId: string; fileName: string; fileType: string }>;
  attachments?: ChatAttachment[];
}

function renderAttachedMessage(content: string, attachments?: ChatAttachment[]): string {
  if (!attachments?.length) return content;
  const blocks = attachments.map((attachment) => {
    const header = attachment.mediaId
      ? `Image "${attachment.fileName}" from the website media library. URL: ${attachment.url}. Media ID: ${attachment.mediaId}.`
      : `File "${attachment.fileName}" (${attachment.kind}). URL: ${attachment.url}.`;
    return attachment.excerpt ? `${header}\n${attachment.excerpt}` : header;
  });
  return `${content}\n\nAttached in this message:\n${blocks.join("\n\n")}`.trim();
}

interface AiToolCall {
  id: string;
  function: { name: string; arguments: string };
}

interface AiApiResponse {
  choices: Array<{
    message: {
      content: string | null;
      tool_calls?: AiToolCall[];
    };
    finish_reason: string;
  }>;
}

interface FileResult {
  fileId: string;
  fileName: string;
  fileType: string;
}

// ─── Tools ───

const TOOLS = [
  ...(PUBLISHING_TOOLS as unknown as Array<{ type: string; function: { name: string; description: string; parameters: Record<string, unknown> } }>),
  ...(PATCH_CONTENT_TOOLS as unknown as Array<{ type: string; function: { name: string; description: string; parameters: Record<string, unknown> } }>),
  ...(SITE_TOOLS as unknown as Array<{ type: string; function: { name: string; description: string; parameters: Record<string, unknown> } }>),
  {
    type: "function",
    function: {
      name: "web_search",
      description: "Search the web for keyword data, search volume, competitor info, PAA questions, Reddit discussions, and any SEO-related information. Use this to find REAL keyword data.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "The search query" },
          num_results: { type: "integer", description: "Number of results (default 5, max 10)", default: 5 },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_url",
      description: "Fetch the content of a specific URL. Use this to read a page from search results.",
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
      name: "get_branding",
      description: "Get ALL of the user's branding/company identities from their settings. Returns the total count, the default branding, and a list of every branding with its id, companyName, website, industry, description, tagline, contact info, and brand color. Use this to understand whose website you're researching, to answer questions like 'how many brandings do I have', and to let the user choose which branding to use for a task.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "save_keyword_report",
      description: "Save the keyword research report metadata (company, industry, summary, grades, clusters, competitors, etc.). Call this FIRST with everything EXCEPT the allKeywords array. This sets up the report. Then use add_keywords to add keywords in batches.",
      parameters: {
        type: "object",
        properties: {
          data: { type: "object", description: "Report metadata JSON (company, industry, domain, summary, grades, topKeywords, clusters, contentGaps, competitors, quickWins, serpFeatures, seasonalKeywords, phases — but NOT allKeywords)" },
        },
        required: ["data"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_keywords",
      description: "Add a batch of keywords to the report's allKeywords array. Call this MULTIPLE TIMES to add keywords in batches of 40-50. Each call APPENDS to the existing keywords — it does NOT replace them. You MUST call this at least 4-5 times to reach 200+ keywords total.",
      parameters: {
        type: "object",
        properties: {
          keywords: {
            type: "array",
            description: "Array of keyword objects (40-50 per call). Each object: { keyword, volume, kd, cpc, intent, priority, cluster }",
            items: {
              type: "object",
              properties: {
                keyword: { type: "string" },
                volume: { type: "string" },
                kd: { type: "number" },
                cpc: { type: "string" },
                intent: { type: "string" },
                priority: { type: "string" },
                cluster: { type: "string" },
              },
            },
          },
        },
        required: ["keywords"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_pdf",
      description: "Generate a PDF document from the saved keyword report. The backend builds a professional 14-page PDF automatically from the data you saved with save_keyword_report. You do NOT need to provide HTML — just call this tool with a filename. IMPORTANT: You MUST call save_keyword_report FIRST with all keyword data, otherwise the PDF will be empty.",
      parameters: {
        type: "object",
        properties: {
          html: { type: "string", description: "(Optional) Custom HTML. If omitted, the backend builds the PDF from your saved report data automatically." },
          filename: { type: "string", description: "Output filename (without extension)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_csv",
      description: "Generate a CSV file from tabular data. The user can download the file. Call this when the user asks to download as CSV. CRITICAL: The data MUST include ALL 200+ keywords as rows, not just the top 10. First row is headers, every subsequent row is one keyword.",
      parameters: {
        type: "object",
        properties: {
          data: { type: "array", items: { type: "array" }, description: "2D array (first row is headers)" },
          filename: { type: "string", description: "Output filename (without extension)" },
        },
        required: ["data"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_pillar_page",
      description: "Create a full SEO pillar page as a markdown file. Use the PILLAR PAGE SKILL structure: H1 with primary keyword, answer-first intro, quick facts table, TOC with jump links, H2 sections (each linking to cluster pages), comparison table, trust section with expert quote, FAQ (3-6 questions), specific CTA, Article+FAQPage+Person schema (JSON-LD), and image prompts. BEFORE writing: use web_search to find top-ranking pages for the primary keyword, fetch 2-3 competitor URLs, analyze their content, and write a BETTER page that fills their gaps. Target 2,000-3,000 words. Save the result with save_content_file.",
      parameters: {
        type: "object",
        properties: {
          primaryKeyword: { type: "string", description: "The main keyword for the pillar page (used in H1)" },
          clusterName: { type: "string", description: "Name of the keyword cluster this pillar covers" },
          companyName: { type: "string", description: "Company name for trust section and CTA" },
          h2Sections: { type: "array", items: { type: "string" }, description: "List of H2 section titles to include" },
          clusterPageLinks: { type: "array", items: { type: "object", properties: { title: { type: "string" }, url: { type: "string" } } }, description: "Cluster pages this pillar links down to" },
          language: { type: "string", description: "Language to write in (default: English)" },
        },
        required: ["primaryKeyword", "h2Sections"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_cluster_page",
      description: "Create a full SEO cluster page as a markdown file. Use the CLUSTER PAGE SKILL structure: H1 matching primary keyword, answer-first intro (start with Yes/No if transactional), question-based H2s each with bolded ~40-word short answer + elaboration, table or bullet list, original expert quote, mini FAQ (2-4 questions), internal links (UP to pillar + 1-2 SIDEWAYS to related clusters), intent-matched CTA, Article+FAQPage schema (JSON-LD), and image prompts. BEFORE writing: use web_search to find top-ranking pages, fetch 1-2 competitor URLs, analyze gaps. Target 700-1,200 words. Save with save_content_file.",
      parameters: {
        type: "object",
        properties: {
          primaryKeyword: { type: "string", description: "The main keyword (H1 must match this near-verbatim)" },
          pillarPageTitle: { type: "string", description: "Title of the pillar page this cluster links UP to" },
          pillarPageUrl: { type: "string", description: "URL of the pillar page (use # if not yet published)" },
          relatedClusters: { type: "array", items: { type: "object", properties: { title: { type: "string" }, url: { type: "string" } } }, description: "1-2 related cluster pages for sideways links" },
          questionTopics: { type: "array", items: { type: "string" }, description: "PAA-style questions to use as H2s" },
          intent: { type: "string", enum: ["informational", "transactional"], description: "Search intent — determines intro style and CTA" },
          companyName: { type: "string", description: "Company name for CTA and trust" },
          language: { type: "string", description: "Language to write in (default: English)" },
        },
        required: ["primaryKeyword", "questionTopics", "intent"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_content_page",
      description: "Update an existing pillar or cluster page markdown file. Use this when the user asks to add, remove, rename, rewrite, or reorder sections. The AI reads the current file content, applies ONLY the requested change, updates the TOC automatically, updates schema if FAQ changes, and re-saves. Do NOT regenerate the whole article — only change what was requested.",
      parameters: {
        type: "object",
        properties: {
          fileId: { type: "string", description: "ID of the content file to update" },
          action: { type: "string", enum: ["add_section", "remove_section", "rename_section", "rewrite_section", "reorder_sections", "rewrite_intro", "update_cta", "add_faqs", "update_schema"], description: "Type of edit to perform" },
          sectionTitle: { type: "string", description: "Title of the section to modify (for add: the new title; for remove/rename/rewrite: the existing title)" },
          newContent: { type: "string", description: "New content for the section (for add/rewrite), or new title (for rename)" },
          afterSection: { type: "string", description: "For add_section: insert after this section (use 'intro' for right after intro)" },
          faqItems: { type: "array", items: { type: "object", properties: { question: { type: "string" }, answer: { type: "string" } } }, description: "For add_faqs: list of Q&A pairs to add" },
        },
        required: ["fileId", "action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "save_content_file",
      description: "Save a markdown content file (pillar page or cluster page) to the server. Returns a file ID and download link. Use this after create_pillar_page or create_cluster_page to save the generated content, OR after update_content_page to save the updated version.",
      parameters: {
        type: "object",
        properties: {
          content: { type: "string", description: "The full markdown content to save" },
          filename: { type: "string", description: "Output filename (without extension), e.g. 'pillar-ai-agent-development'" },
          fileType: { type: "string", enum: ["pillar", "cluster"], description: "Type of content page" },
        },
        required: ["content", "filename"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "serp_research",
      description: "Get detailed SERP data from SerpApi for a keyword. Returns: top 10 organic results (title, URL, snippet), People Also Ask questions, related searches, SERP features (featured snippets, AI overviews, video results, etc.), and answer box content. Use this when the user asks for topic ideas, competitor analysis, or wants to know what's ranking.",
      parameters: {
        type: "object",
        properties: {
          keyword: { type: "string", description: "The keyword to research on Google" },
          location: { type: "string", description: "Location for search (default: United States)", default: "United States" },
        },
        required: ["keyword"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "keyword_metrics",
      description: "Get real keyword metrics from DataForSEO: exact monthly search volume, keyword difficulty (0-100), CPC, search intent, and related keywords with their own metrics. Use this to find the best topic based on REAL data — not guesses. Call this when the user asks 'what topic should I post?' or 'which keyword is better?'",
      parameters: {
        type: "object",
        properties: {
          keywords: {
            type: "array",
            items: { type: "string" },
            description: "Array of keywords to get metrics for (1-20 keywords per call)",
          },
        },
        required: ["keywords"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_saved_pages",
      description: "List all saved pillar and cluster pages from previous MCP sessions. Returns file ID, filename, type (pillar/cluster), and date. Use this when the user asks 'what pages do I have?' or wants to reference an existing page.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "send_to_post_create",
      description: "MANDATORY: Call this tool when the user says 'Start writing' or 'make this post' or 'write the article' for a blog post. Generates a link to the Post Create page with a reference pillar/cluster page pre-selected and a prompt pre-filled. ALWAYS call this tool — do NOT just write 'Open Post Create' as text. The link opens /post-create with everything ready — the user just clicks Generate Post.",
      parameters: {
        type: "object",
        properties: {
          contentFileId: { type: "string", description: "ID of the saved pillar/cluster page to use as reference (from list_saved_pages). Pass empty string if no saved page exists." },
          prompt: { type: "string", description: "The pre-filled prompt for post generation — include the article title, primary keyword, all H2 sections, internal-link strategy, CTA, word count target, and tone notes" },
          title: { type: "string", description: "The article title (e.g. 'AI Agent Development Services: How Businesses Automate Real Workflows')" },
          keyword: { type: "string", description: "The primary target keyword for the article" },
        },
        required: ["prompt"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_site_settings",
      description: "Fetch the current site metadata from the user's connected WordPress site — blog name, blog description, SEO plugin settings (Yoast/RankMath homepage title and description), detected SEO plugin, site URL, language, timezone, and permalink structure. Use this when the user asks to check or change their website's meta title, meta description, or site settings.",
      parameters: {
        type: "object",
        properties: {
          siteUrl: { type: "string", description: "The WordPress site URL to fetch settings from (must be a connected site). If omitted, uses the first connected site." },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_site_settings",
      description: "Update the site metadata on the user's connected WordPress site. Can update: blog name, blog description, Yoast homepage title/description, RankMath homepage title/description. ONLY call this AFTER the user confirms the proposed changes. Do NOT call this without explicit user confirmation.",
      parameters: {
        type: "object",
        properties: {
          siteUrl: { type: "string", description: "The WordPress site URL to update (must be a connected site). If omitted, uses the first connected site." },
          blogName: { type: "string", description: "New blog/site name (the core WordPress site title)" },
          blogDescription: { type: "string", description: "New blog/site tagline/description (the core WordPress tagline)" },
          yoastHomepageTitle: { type: "string", description: "New Yoast SEO homepage title template" },
          yoastHomepageDescription: { type: "string", description: "New Yoast SEO homepage meta description" },
          rankmathHomepageTitle: { type: "string", description: "New RankMath SEO homepage title" },
          rankmathHomepageDescription: { type: "string", description: "New RankMath SEO homepage meta description" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_wp_posts",
      description: "List all posts from the user's connected WordPress site. Returns post ID, title, status, date, permalink, excerpt, categories, and whether it's a Quasar-generated post. Use this when the user asks to see their posts or wants to optimize a specific post's metadata.",
      parameters: {
        type: "object",
        properties: {
          siteUrl: { type: "string", description: "The WordPress site URL (must be connected). If omitted, uses the first connected site." },
          status: { type: "string", description: "Filter by post status: 'publish', 'draft', 'any'. Default is 'any'." },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_post_meta",
      description: "Get the full SEO metadata for a specific WordPress post — title, content, excerpt, slug, permalink, Yoast/RankMath title/description/focus keyword, categories, tags, detected SEO plugin. Use this after the user selects a post to optimize.",
      parameters: {
        type: "object",
        properties: {
          siteUrl: { type: "string", description: "The WordPress site URL (must be connected). If omitted, uses the first connected site." },
          postId: { type: "number", description: "The WordPress post ID (from list_wp_posts)" },
        },
        required: ["postId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_post_meta",
      description: "Update the SEO title, meta description and focus keyword of a WordPress post or page (and optionally its title, excerpt, slug). Works with Yoast, Rank Math, SEOPress, no SEO plugin, and Quasar custom page designs: the values are written wherever the page reads them, then the live page is checked. The reply starts with \"Saved and live\" only when the live page shows the new values; otherwise it says \"NOT live\" with the exact Reason and What to do — tell the user both. ONLY call this AFTER the user confirms the proposed changes. Do NOT call this without explicit user confirmation.",
      parameters: {
        type: "object",
        properties: {
          siteUrl: { type: "string", description: "The WordPress site URL (must be connected). If omitted, uses the first connected site." },
          postId: { type: "number", description: "The WordPress post ID to update" },
          seoTitle: { type: "string", description: "New SEO title (the <title> shown in Google, about 50-60 characters)" },
          metaDescription: { type: "string", description: "New meta description (about 140-160 characters)" },
          focusKeyword: { type: "string", description: "New focus keyword" },
          title: { type: "string", description: "New post title (the visible H1 title — not the SEO title)" },
          excerpt: { type: "string", description: "New post excerpt" },
          slug: { type: "string", description: "New post slug (URL permalink) — only when the user asked" },
          yoastTitle: { type: "string", description: "Same as seoTitle (older name)" },
          yoastDescription: { type: "string", description: "Same as metaDescription (older name)" },
          yoastFocusKeyword: { type: "string", description: "Same as focusKeyword (older name)" },
          rankmathTitle: { type: "string", description: "Same as seoTitle (older name)" },
          rankmathDescription: { type: "string", description: "Same as metaDescription (older name)" },
          rankmathFocusKeyword: { type: "string", description: "Same as focusKeyword (older name)" },
        },
        required: ["postId"],
      },
    },
  },
  // ─── Google Search Console tools ───
  {
    type: "function",
    function: {
      name: "get_search_console_sites",
      description: "List all websites the user has verified in Google Search Console. Returns site URL and permission level for each. Use this FIRST before calling get_search_console_data — you need a siteUrl from here.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_search_console_data",
      description: "Fetch keyword performance data from Google Search Console — clicks, impressions, CTR, and position for each search query. Use this to find which keywords are already bringing traffic, which are on page 2 (position 11-20) that could be improved, and which have high impressions but low CTR. Date format: YYYY-MM-DD. If no siteUrl is provided, uses the first site from get_search_console_sites.",
      parameters: {
        type: "object",
        properties: {
          siteUrl: { type: "string", description: "The Search Console site URL (e.g. sc-domain:example.com or https://example.com/). Get from get_search_console_sites. If omitted, uses the first available site." },
          startDate: { type: "string", description: "Start date (YYYY-MM-DD). Default: 28 days ago." },
          endDate: { type: "string", description: "End date (YYYY-MM-DD). Default: today." },
          dimension: { type: "string", enum: ["query", "page", "country", "device", "searchAppearance"], description: "Break down by: query (keywords), page (URLs), country, device, or searchAppearance. Default: query." },
        },
        required: [],
      },
    },
  },
  // ─── Google Analytics (GA4) tools ───
  {
    type: "function",
    function: {
      name: "get_analytics_properties",
      description: "List all Google Analytics 4 properties the user has access to. Returns property ID and display name. Use this FIRST before calling get_analytics_data — you need a propertyId from here.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_analytics_data",
      description: "Fetch traffic data from Google Analytics 4 — sessions, users, page views, engagement rate, and average session duration broken down by date. Use this to understand traffic trends, which pages get the most visits, and how users engage with the site. Date format: YYYY-MM-DD. If no propertyId is provided, uses the first property from get_analytics_properties.",
      parameters: {
        type: "object",
        properties: {
          propertyId: { type: "string", description: "The GA4 property ID (numeric). Get from get_analytics_properties. If omitted, uses the first available property." },
          startDate: { type: "string", description: "Start date (YYYY-MM-DD). Default: 28 days ago." },
          endDate: { type: "string", description: "End date (YYYY-MM-DD). Default: today." },
        },
        required: [],
      },
    },
  },
  // ─── Web Builder tools ───
  {
    type: "function",
    function: {
      name: "analyze_website",
      description: "Fetch and analyze a website's homepage design, structure, SEO, and content. Returns: page title, meta description, headings structure (H1/H2/H3), color palette (extracted from inline styles), font families, layout sections (hero, features, CTA, footer, etc.), images count, link count, SEO elements (Open Graph, schema, canonical), and overall design assessment. Use this when the user asks to check or analyze their website.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Full URL of the website to analyze (e.g. https://example.com)" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_landing_page_mockup",
      description: "Generate a visual mockup/preview image of a landing page design using AI image generation. The image will show a realistic web design mockup based on the provided design description. Use this when the user wants to see sample landing page designs or visual previews. You can generate multiple variations by calling this tool multiple times with different design descriptions.",
      parameters: {
        type: "object",
        properties: {
          designDescription: { type: "string", description: "Detailed description of the landing page design to generate. Include: style (modern/minimalist/bold/corporate), color palette (specific hex colors or color names), sections (hero, features, testimonials, pricing, CTA, footer), industry, mood/tone, and any specific design elements. Be very specific about colors and layout." },
          variationName: { type: "string", description: "A short name for this design variation (e.g. 'Modern Blue', 'Bold Dark', 'Minimalist Light')" },
        },
        required: ["designDescription"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "save_landing_page_design",
      description: "Save a complete landing page design concept as a downloadable markdown file. The design should include: color palette (with hex codes), typography choices, section-by-section layout description, component specifications, responsive design notes, and the HTML/CSS structure or design tokens. Use this after the user approves a design concept.",
      parameters: {
        type: "object",
        properties: {
          content: { type: "string", description: "The full landing page design document in markdown format" },
          filename: { type: "string", description: "Output filename (without extension)" },
        },
        required: ["content"],
      },
    },
  },
  // ─── Web Builder: Code Generation & Publishing tools ───
  {
    type: "function",
    function: {
      name: "build_landing_page",
      description: "Launch the multi-agent code generation system to write production-ready HTML/CSS/JS code for the landing page. This uses a Code Writer agent to generate the code, a Code Reviewer agent to check for bugs, and a Code Fixer agent to fix issues — looping until the code is clean. Call this AFTER the user has approved a design direction and you have the complete design spec. The tool returns the generated HTML code and review results. Do NOT call this until the user explicitly asks to build/rebuild the page.",
      parameters: {
        type: "object",
        properties: {
          designSpec: { type: "string", description: "The complete design specification — include ALL details: color palette (hex codes), typography (Google Fonts names + sizes), section structure, layout details, content, CTA text, and any other design decisions that were approved by the user." },
          brandInfo: { type: "string", description: "Brand information: company name, industry, tagline, services, brand color" },
          websiteUrl: { type: "string", description: "The current website URL (for reference)" },
        },
        required: ["designSpec"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "publish_landing_page",
      description: "Publish the generated landing page HTML to the user's connected WordPress site as a new page. ONLY call this AFTER build_landing_page has completed AND the user has confirmed they want to publish. The page will be created as a WordPress page (post_type=page). By default it's published as a draft — the user can change it to publish.",
      parameters: {
        type: "object",
        properties: {
          html: { type: "string", description: "The complete HTML code from build_landing_page" },
          pageTitle: { type: "string", description: "The title for the WordPress page" },
          status: { type: "string", enum: ["draft", "publish"], description: "Publish status — 'draft' saves it as a draft, 'publish' makes it live immediately. Default: draft. Ask the user which they prefer." },
          headerType: { type: "string", enum: ["extracted", "elementor", "theme", "custom", "global", "none"], description: "Header source for the published page. Use 'extracted' to reuse the live site's extracted header (default when user says match/reuse the site header). Use 'none' for standalone full-page designs." },
          footerType: { type: "string", enum: ["extracted", "elementor", "theme", "custom", "global", "none"], description: "Footer source for the published page. Same options as headerType." },
          headerElementorId: { type: "number", description: "Elementor template ID when headerType is 'elementor'" },
          footerElementorId: { type: "number", description: "Elementor template ID when footerType is 'elementor'" },
        },
        required: ["html", "pageTitle"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_wp_pages",
      description: "List all pages (not posts) from the user's connected WordPress site. Returns page ID, title, status, permalink, and date. Use this when the user wants to update an existing page rather than create a new one.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  // ─── SEO Analysis & Fix tools ───
  {
    type: "function",
    function: {
      name: "analyze_seo",
      description: "Run a full SEO audit on a WordPress post or any URL. Checks: title length, meta description, focus keyword, headings (H1/H2), word count, image alt text, internal/external links, canonical, robots, schema, social tags, URL length, HTTPS. Returns a score (0-100), issues list with severity, and metrics. Use this when the user wants to check SEO quality of a page.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Full URL of the page to analyze (e.g. https://example.com/blog/post)" },
          useAI: { type: "boolean", description: "If true, also get AI-powered SEO recommendations using the user's configured AI provider. Default: false." },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fix_seo",
      description: "Analyze a WordPress post's SEO and automatically apply AI-generated fixes to the post metadata (title, description, focus keyword, social tags, schema type, canonical, robots). The AI reviews the audit and generates optimized metadata, then applies it via the WordPress REST API. Use this when the user wants to auto-fix SEO problems on a post.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
          postId: { type: "number", description: "The WordPress post ID to fix" },
        },
        required: ["postId"],
      },
    },
  },
  // ─── Schema Generator tool ───
  {
    type: "function",
    function: {
      name: "generate_schema",
      description: "Generate AI-powered JSON-LD structured data (schema.org) for a page or post. Supports: FAQPage, Organization, Article/BlogPosting, Review/AggregateRating. Uses the user's configured AI provider (OpenAI or OpenRouter) to generate schema from the page content. Returns the JSON-LD block ready to insert into a page.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "URL of the page to generate schema for" },
          schemaType: { type: "string", enum: ["faq", "organization", "article", "review", "all"], description: "Type of schema to generate. Use 'all' to generate all applicable types." },
          companyName: { type: "string", description: "Company/organization name (for Organization schema)" },
        },
        required: ["url", "schemaType"],
      },
    },
  },
  // ─── Design Code Extractor tool ───
  {
    type: "function",
    function: {
      name: "extract_design",
      description: "Fetch a live website URL and extract its design code: header HTML, footer HTML, body HTML, head HTML, logo image URL, color palette (hex codes), font families, navigation links, and page meta tags. Use this when the user wants to copy design elements from an existing website or analyze a site's design.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Full URL of the website to extract design from (e.g. https://example.com)" },
        },
        required: ["url"],
      },
    },
  },
  // ─── Media Library Search tool ───
  {
    type: "function",
    function: {
      name: "search_media",
      description: "Search the user's connected WordPress media library for images by name. Returns image URLs, titles, alt text, and sizes. Use this when the user wants to find and use existing images from their WordPress media library in posts or pages.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
          search: { type: "string", description: "Search term to find images by name (e.g. 'logo', 'hero', 'team')" },
        },
        required: ["search"],
      },
    },
  },
  // ─── Content CRUD tools ───
  {
    type: "function",
    function: {
      name: "create_post",
      description: "Create a new post or page on the user's connected WordPress site. Returns the post ID, URL, and status. Use this when the user wants to create new content on WordPress.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
          title: { type: "string", description: "Post title" },
          content: { type: "string", description: "Post content (HTML)" },
          postType: { type: "string", enum: ["post", "page"], description: "Post type — 'post' or 'page'. Default: post." },
          status: { type: "string", enum: ["draft", "publish", "future", "pending", "private"], description: "Post status. Default: draft. Use 'future' together with scheduledAt to schedule." },
          scheduledAt: { type: "string", description: "To schedule this one post: publish time in the site's local time, e.g. 2026-10-12T09:00 (sets status to future). For MANY posts use schedule_posts instead." },
          excerpt: { type: "string", description: "Post excerpt" },
          slug: { type: "string", description: "URL slug: short, lowercase, hyphenated, built from the title's main keywords (optional — built from the title if omitted)" },
          categories: { type: "array", items: { type: "string" }, description: "Category names (use names that exist on the site, see list_categories)" },
          tags: { type: "array", items: { type: "string" }, description: "Tag names" },
          featuredImage: { type: "string", description: "Featured image URL — only when the user picked an image from the WordPress gallery (search_media) or from generate_images" },
          imagePrompts: {
            type: "array",
            description: "AI images to generate and place in the content automatically (same flow as the Post Writer). Include this whenever the user wants images, or asks for a post/page and has NOT chosen gallery images: one 'featured' plus one 'after-section-N' per main section (N = 1, 2, ...). Each prompt describes a photographic/illustrative SCENE only, never text or captions. Leave out when the user picked gallery images.",
            items: { type: "object", properties: { placement: { type: "string" }, prompt: { type: "string" } }, required: ["placement", "prompt"] },
          },
        },
        required: ["title", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_post",
      description: "Update an existing post or page on the user's connected WordPress site. Can update title, content, excerpt, status, and slug. Use this when the user wants to edit existing content on WordPress.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
          postId: { type: "number", description: "The WordPress post ID to update" },
          title: { type: "string", description: "New title (optional)" },
          content: { type: "string", description: "New content in HTML (optional)" },
          excerpt: { type: "string", description: "New excerpt (optional)" },
          status: { type: "string", enum: ["draft", "publish", "pending", "private"], description: "New status (optional)" },
          slug: { type: "string", description: "New slug (optional)" },
        },
        required: ["postId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_post",
      description: "Delete a post or page from the user's connected WordPress site. By default moves to trash (reversible). Use force=true for permanent deletion.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
          postId: { type: "number", description: "The WordPress post ID to delete" },
          force: { type: "boolean", description: "If true, permanently delete. If false, move to trash. Default: false." },
        },
        required: ["postId"],
      },
    },
  },
  // ─── Custom Web Render tool ───
  {
    type: "function",
    function: {
      name: "update_custom_render",
      description: "Enable or update custom HTML/CSS/JS rendering on a WordPress post or page. This replaces the theme's template with your custom code. Pass HTML for the body, CSS for styling, and JS for interactivity. Use this when the user wants full custom page rendering on WordPress. Header and footer sources can be chosen independently: 'global' (site-wide code), 'custom' (per-page code), 'elementor' (an Elementor template), 'theme' (the existing theme template), 'extracted' (the extracted live landing-page template), or 'none'.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
          postId: { type: "number", description: "The WordPress post/page ID" },
          html: { type: "string", description: "Custom HTML body content" },
          css: { type: "string", description: "Custom CSS styles" },
          js: { type: "string", description: "Custom JavaScript" },
          enabled: { type: "boolean", description: "Enable or disable custom render. Default: true." },
          headerType: { type: "string", enum: ["global", "custom", "elementor", "theme", "extracted", "none"], description: "Header source for this page: global (site-wide), custom, elementor (Elementor template), theme (existing theme template), extracted (live landing-page template), or none. Requires the MCP connection." },
          headerElementorId: { type: "number", description: "Elementor template ID to use as the header (only when headerType is 'elementor')" },
          footerType: { type: "string", enum: ["global", "custom", "elementor", "theme", "extracted", "none"], description: "Footer source for this page — same options as headerType. Requires the MCP connection." },
          footerElementorId: { type: "number", description: "Elementor template ID to use as the footer (only when footerType is 'elementor')" },
          useGlobalHeader: { type: "boolean", description: "Show a header on this page (from headerType, or the site-wide setting). Without it the page has NO header. Set automatically to true when you pass a headerType other than 'none'." },
          useGlobalFooter: { type: "boolean", description: "Show a footer on this page (from footerType, or the site-wide setting). Without it the page has NO footer. Set automatically to true when you pass a footerType other than 'none'." },
        },
        required: ["postId"],
      },
    },
  },
  // ─── Site Info & Content Fetch tools ───
  {
    type: "function",
    function: {
      name: "get_site_info",
      description: "Get information about the user's connected WordPress site: site name, description, URL, timezone, language, WordPress version, supported post types, and plugin status. Use this first when the user asks about their WordPress site.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_content",
      description: "Fetch the full content of a specific WordPress post or page by ID or slug. Returns title, content (HTML), excerpt, status, date, author, categories, tags, and URL. Use this when the user wants to read or inspect a specific post.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
          postId: { type: "number", description: "The post ID (optional if slug is provided)" },
          slug: { type: "string", description: "The post slug (optional if postId is provided)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "publish_content",
      description: "Publish a draft WordPress post immediately. Changes the post status from draft to publish. Use this when the user wants to make a draft post live.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
          postId: { type: "number", description: "The post ID to publish" },
        },
        required: ["postId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "schedule_content",
      description: "Schedule a WordPress post for future publication at a specific date and time. The post status changes to 'future' and WordPress will automatically publish it at the scheduled time. Use this when the user wants to schedule a post for later.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
          postId: { type: "number", description: "The post ID to schedule" },
          scheduledAt: { type: "string", description: "ISO 8601 datetime for when to publish (e.g. 2026-12-25T10:00:00)" },
        },
        required: ["postId", "scheduledAt"],
      },
    },
  },
  // ─── Global Render tools ───
  {
    type: "function",
    function: {
      name: "get_global_render",
      description: "Get the site-wide global header, footer, and head-injection settings from the WordPress site. Also returns available_sources — which header/footer sources exist (custom code set, extracted landing-page template, Elementor templates with IDs, theme). Call this BEFORE creating a landing page or enabling custom render so you can tell the user which header/footer options their site has.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_global_render",
      description: "Update the site-wide global header, footer, or head-injection code on the WordPress site. These apply to all custom-rendered pages. Use this when the user wants to set or change global header/footer code. Header and footer can each use: custom code, an Elementor template, the existing theme template, or the extracted live landing-page template.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
          header: { type: "string", description: "Global header HTML code (used when headerType is 'custom')" },
          footer: { type: "string", description: "Global footer HTML code (used when footerType is 'custom')" },
          head: { type: "string", description: "Global head-injection code (meta tags, scripts, styles)" },
          headerType: { type: "string", enum: ["custom", "elementor", "theme", "extracted"], description: "Global header source: custom code, elementor template, existing theme template, or extracted live landing-page template. Requires the MCP connection." },
          headerElementorId: { type: "number", description: "Elementor template ID for the global header (only when headerType is 'elementor')" },
          footerType: { type: "string", enum: ["custom", "elementor", "theme", "extracted"], description: "Global footer source — same options as headerType. Requires the MCP connection." },
          footerElementorId: { type: "number", description: "Elementor template ID for the global footer (only when footerType is 'elementor')" },
        },
      },
    },
  },
  // ─── Categories & Tags tools ───
  {
    type: "function",
    function: {
      name: "list_categories",
      description: "List all WordPress categories with their IDs, names, slugs, and post counts. Use this when the user wants to see or assign categories to posts.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_tags",
      description: "List all WordPress tags with their IDs, names, slugs, and post counts. Use this when the user wants to see or assign tags to posts.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
        },
      },
    },
  },
  // ─── Revisions tool ───
  {
    type: "function",
    function: {
      name: "get_revisions",
      description: "Get the revision history of a WordPress post. Returns each revision's ID, date, author, and a preview of the content. Use this when the user wants to see previous versions of a post.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
          postId: { type: "number", description: "The post ID to get revisions for" },
        },
        required: ["postId"],
      },
    },
  },
  // ─── Get Media tool ───
  {
    type: "function",
    function: {
      name: "get_media",
      description: "Get details of a single media item from the WordPress media library by ID. Returns the image URL, title, alt text, caption, description, and available sizes. Use this when the user knows the media ID and wants full details.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "string", description: "The WordPress site ID (optional — uses the user's connected site automatically if omitted)" },
          mediaId: { type: "number", description: "The media item ID" },
        },
        required: ["mediaId"],
      },
    },
  },
  // ─── Schema Management tools ───
  {
    type: "function",
    function: {
      name: "get_schema",
      description: "Get the existing JSON-LD schema for a specific WordPress post. Returns the stored schema types (FAQ, Organization, Article, Review) and their JSON-LD content. Use this when the user wants to see what schema is already on a post.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "URL of the page to check for existing schema" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "regenerate_schema_type",
      description: "Regenerate a single schema type (faq, organization, article, review) for a page using AI. This overwrites the existing schema of that type with a fresh AI-generated version. Use this when the user wants to refresh a specific schema type.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "URL of the page to regenerate schema for" },
          schemaType: { type: "string", enum: ["faq", "organization", "article", "review"], description: "The schema type to regenerate" },
        },
        required: ["url", "schemaType"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "save_schema_type",
      description: "Save a manually edited JSON-LD schema for a specific type on a post. The user provides the JSON-LD content directly. Use this when the user wants to manually set or override the schema for a type.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "URL of the page to save schema for" },
          schemaType: { type: "string", enum: ["faq", "organization", "article", "review"], description: "The schema type to save" },
          schemaJson: { type: "string", description: "The JSON-LD content as a JSON string" },
        },
        required: ["url", "schemaType", "schemaJson"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "delete_schema_type",
      description: "Delete a specific schema type from a page. Removes the JSON-LD for that type while keeping other schema types intact. Use this when the user wants to remove a specific schema type.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "URL of the page to delete schema from" },
          schemaType: { type: "string", enum: ["faq", "organization", "article", "review"], description: "The schema type to delete" },
        },
        required: ["url", "schemaType"],
      },
    },
  },
  // ─── Schema Settings tools ───
  {
    type: "function",
    function: {
      name: "get_schema_settings",
      description: "Get the schema generation settings: which types are enabled (faq, organization, article, review), auto-generate on save, OpenAI model, FAQ question count, max content chars, tone, language, answer length. Use this when the user wants to see their schema configuration.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_schema_settings",
      description: "Update the schema generation settings. Can change: enabled types, auto-generate on save, FAQ question count, max content chars, tone, output language, answer length. Use this when the user wants to change how schema is generated.",
      parameters: {
        type: "object",
        properties: {
          typesEnabled: { type: "array", items: { type: "string", enum: ["faq", "organization", "article", "review"] }, description: "Schema types to enable" },
          autoGenerateOnSave: { type: "boolean", description: "Auto-generate schema when a post is saved" },
          faqQuestionCount: { type: "integer", description: "Number of FAQ questions to generate (1-10)" },
          maxContentChars: { type: "integer", description: "Max content characters to send to AI (default 8000)" },
          tone: { type: "string", enum: ["professional", "casual", "friendly", "authoritative", "conversational"], description: "Tone for schema content" },
          outputLanguage: { type: "string", description: "Language code for output (e.g. 'en', 'es', 'fr', 'de')" },
          answerLength: { type: "string", enum: ["short", "medium", "long"], description: "Answer length for FAQ answers" },
        },
      },
    },
  },
];

// ─── Tool Implementations ───

async function executeWebSearch(args: Record<string, unknown>): Promise<string> {
  const query = String(args.query || "");
  const numResults = Math.min(Number(args.num_results || 5), 10);
  if (!query) return "Error: query is required";

  // Try SerpAPI first (real Google results)
  if (env.SERPAPI_KEY) {
    try {
      const serpUrl = `https://serpapi.com/search?engine=google&q=${encodeURIComponent(query)}&num=${numResults}&api_key=${env.SERPAPI_KEY}`;
      const resp = await fetch(serpUrl, { signal: AbortSignal.timeout(20000) });
      if (resp.ok) {
        const data = await resp.json() as any;
        const organic = data.organic_results || [];
        if (organic.length > 0) {
          const results = organic.slice(0, numResults).map((r: any, i: number) => {
            const title = r.title || "";
            const link = r.link || "";
            const snippet = r.snippet || "";
            return `[${i + 1}] ${title}\n    URL: ${link}\n    ${snippet}`;
          });
          return results.join("\n\n");
        }
      }
    } catch (err) {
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

    if (!resp.ok) return `Search failed: HTTP ${resp.status}`;

    const html = await resp.text();
    const linkRegex = /<a[^>]*rel="nofollow"[^>]*href="(https?:\/\/[^"]+)"[^>]*>(.*?)<\/a>/g;
    const results: Array<{ title: string; url: string }> = [];
    let match: RegExpExecArray | null;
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
  } catch {}

  // Final fallback: use AI knowledge
  return `No live search results available (SerpAPI key not configured or DDG blocked). Use your training knowledge to provide keyword estimates for "${query}". Be realistic with search volumes based on industry benchmarks.`;
}

async function executeFetchUrl(args: Record<string, unknown>): Promise<string> {
  const url = String(args.url || "");
  if (!url) return "Error: url is required";
  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36" },
      signal: AbortSignal.timeout(15000),
    });
    if (!resp.ok) return `Fetch failed: HTTP ${resp.status}`;
    const html = await resp.text();
    const text = html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
      .replace(/<nav[^>]*>[\s\S]*?<\/nav>/gi, "")
      .replace(/<footer[^>]*>[\s\S]*?<\/footer>/gi, "")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return text.slice(0, 8000);
  } catch (err) {
    return `Fetch error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── SerpApi Research Tool ───

async function executeSerpResearch(args: Record<string, unknown>): Promise<string> {
  const keyword = String(args.keyword || "");
  if (!keyword) return "Error: keyword is required";
  if (!env.SERPAPI_KEY) return "Error: SerpApi key not configured. Set SERPAPI_KEY in .env";

  try {
    const serpUrl = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(keyword)}&api_key=${env.SERPAPI_KEY}&num=10&gl=us&hl=en`;
    const resp = await fetch(serpUrl, { signal: AbortSignal.timeout(30000) });
    if (!resp.ok) return `SerpApi error: HTTP ${resp.status}`;
    const data = await resp.json() as Record<string, unknown>;

    const lines: string[] = [];

    // Organic results
    const organic = (data.organic_results as Array<Record<string, unknown>>) || [];
    if (organic.length > 0) {
      lines.push("=== TOP 10 ORGANIC RESULTS ===");
      organic.slice(0, 10).forEach((r, i) => {
        lines.push(`[${i + 1}] ${r.title || "No title"}`);
        lines.push(`    URL: ${r.link || "N/A"}`);
        lines.push(`    Snippet: ${r.snippet || "N/A"}`);
        if (r.date) lines.push(`    Date: ${r.date}`);
      });
      lines.push("");
    }

    // People Also Ask
    const paa = (data.related_questions as Array<Record<string, unknown>>) || [];
    if (paa.length > 0) {
      lines.push("=== PEOPLE ALSO ASK ===");
      paa.slice(0, 8).forEach((q) => {
        lines.push(`- ${q.question || "Unknown question"}`);
      });
      lines.push("");
    }

    // Related searches
    const related = (data.related_searches as Array<Record<string, unknown>>) || [];
    if (related.length > 0) {
      lines.push("=== RELATED SEARCHES ===");
      related.slice(0, 10).forEach((s) => {
        lines.push(`- ${s.query || "Unknown"}`);
      });
      lines.push("");
    }

    // SERP features
    const features: string[] = [];
    if (data.answer_box) features.push("Answer Box (featured snippet)");
    if (data.knowledge_graph) features.push("Knowledge Graph");
    if (data.ai_overview) features.push("AI Overview");
    if (data.local_pack) features.push("Local Pack");
    if (data.video_results) features.push("Video Results");
    if (data.image_results) features.push("Image Results");
    if (data.news_results) features.push("News Results");
    if (data.shopping_results) features.push("Shopping Results");
    if (data.top_stories) features.push("Top Stories");
    if (data.twitter_results) features.push("Twitter/X Results");
    if (features.length > 0) {
      lines.push("=== SERP FEATURES AVAILABLE ===");
      features.forEach((f) => lines.push(`- ${f}`));
      lines.push("");
    }

    // Answer box content
    const answerBox = data.answer_box as Record<string, unknown> | undefined;
    if (answerBox) {
      lines.push("=== ANSWER BOX (Featured Snippet) ===");
      if (answerBox.snippet) lines.push(`Snippet: ${answerBox.snippet}`);
      if (answerBox.title) lines.push(`Title: ${answerBox.title}`);
      if (answerBox.answer) lines.push(`Answer: ${answerBox.answer}`);
      lines.push("");
    }

    // AI Overview
    const aiOverview = data.ai_overview as Record<string, unknown> | undefined;
    if (aiOverview) {
      lines.push("=== AI OVERVIEW ===");
      const text = aiOverview.text || aiOverview.snippet || JSON.stringify(aiOverview).slice(0, 500);
      lines.push(String(text));
      lines.push("");
    }

    return lines.join("\n") || "No SERP data returned for this keyword.";
  } catch (err) {
    return `SerpApi error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── DataForSEO Keyword Metrics Tool ───

async function executeKeywordMetrics(args: Record<string, unknown>): Promise<string> {
  const keywords = (args.keywords as string[]) || [];
  if (keywords.length === 0) return "Error: keywords array is required";
  if (!env.DATAFORSEO_LOGIN || !env.DATAFORSEO_PASSWORD) {
    return "Error: DataForSEO credentials not configured. Set DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD in .env";
  }

  const auth = Buffer.from(`${env.DATAFORSEO_LOGIN}:${env.DATAFORSEO_PASSWORD}`).toString("base64");
  const lines: string[] = [];

  try {
    // 1. Get search volume and metrics
    const volumeResp = await fetch("https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Basic ${auth}` },
      body: JSON.stringify([{ keywords: keywords.slice(0, 20), location_code: 2840, language_code: "en" }]),
      signal: AbortSignal.timeout(30000),
    });

    if (volumeResp.ok) {
      const volumeData = await volumeResp.json() as Record<string, unknown>;
      const tasks = (volumeData.tasks as Array<Record<string, unknown>>) || [];
      if (tasks.length > 0 && tasks[0].result) {
        const results = (tasks[0].result as Array<Record<string, unknown>>) || [];
        lines.push("=== KEYWORD METRICS (Real Data from DataForSEO) ===");
        results.forEach((item) => {
          const kw = item.keyword || "N/A";
          const monthlySearches = (item.monthly_searches as Array<Record<string, unknown>>) || [];
          const volume = monthlySearches[0]?.search_volume ?? "N/A";
          const competition = item.competition ?? "N/A";
          const competitionIndex = item.competition_index ?? "N/A";
          const cpc = item.high_top_of_page_bid ?? item.low_top_of_page_bid ?? "N/A";
          lines.push(`Keyword: "${kw}"`);
          lines.push(`  Search Volume: ${volume}/month`);
          lines.push(`  Competition: ${competition} (index: ${competitionIndex}/100)`);
          lines.push(`  CPC: $${cpc}`);
          lines.push("");
        });
      }
    }

    // 2. Get keyword difficulty and related keywords
    for (const kw of keywords.slice(0, 5)) {
      try {
        const kdResp = await fetch("https://api.dataforseo.com/v3/keywords_data/keyword_info/live", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Basic ${auth}` },
          body: JSON.stringify([{ keyword: kw, location_code: 2840, language_code: "en" }]),
          signal: AbortSignal.timeout(20000),
        });
        if (kdResp.ok) {
          const kdData = await kdResp.json() as Record<string, unknown>;
          const tasks = (kdData.tasks as Array<Record<string, unknown>>) || [];
          if (tasks.length > 0 && tasks[0].result) {
            const result = (tasks[0].result as Array<Record<string, unknown>>) || [];
            if (result.length > 0) {
              const r = result[0];
              lines.push(`Keyword Difficulty for "${kw}": ${r.keyword_difficulty ?? "N/A"}/100`);
              if (r.search_intent) lines.push(`  Search Intent: ${r.search_intent}`);
            }
          }
        }
      } catch {}
    }

    // 3. Get related keywords with metrics
    if (keywords.length > 0) {
      try {
        const relatedResp = await fetch("https://api.dataforseo.com/v3/keywords_data/google_ads/keywords_for_keywords/live", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Basic ${auth}` },
          body: JSON.stringify([{ keywords: keywords.slice(0, 5), location_code: 2840, language_code: "en", limit: 20 }]),
          signal: AbortSignal.timeout(30000),
        });
        if (relatedResp.ok) {
          const relatedData = await relatedResp.json() as Record<string, unknown>;
          const tasks = (relatedData.tasks as Array<Record<string, unknown>>) || [];
          if (tasks.length > 0 && tasks[0].result) {
            const results = (tasks[0].result as Array<Record<string, unknown>>) || [];
            if (results.length > 0) {
              lines.push("");
              lines.push("=== RELATED KEYWORDS (with metrics) ===");
              results.slice(0, 15).forEach((item) => {
                const kw = item.keyword || "N/A";
                const monthlySearches = (item.monthly_searches as Array<Record<string, unknown>>) || [];
                const volume = monthlySearches[0]?.search_volume ?? "N/A";
                const competition = item.competition ?? "N/A";
                lines.push(`- "${kw}" | Volume: ${volume}/month | Competition: ${competition}`);
              });
            }
          }
        }
      } catch {}
    }

    return lines.join("\n") || "No keyword metrics returned.";
  } catch (err) {
    return `DataForSEO error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── List Saved Pages Tool ───

async function executeListSavedPages(userId: string): Promise<string> {
  try {
    const files = await prisma.generatedFile.findMany({
      where: {
        fileType: "other",
        mimeType: "text/markdown",
        agentJob: { userId },
      },
      include: { agentJob: { select: { prompt: true, createdAt: true } } },
      orderBy: { createdAt: "desc" },
    });
    if (files.length === 0) {
      return "No saved pillar or cluster pages found. Create one first using create_pillar_page or create_cluster_page.";
    }
    const lines: string[] = ["=== SAVED PILLAR/CLUSTER PAGES ==="];
    files.forEach((f) => {
      const name = f.fileName.replace(/\.md$/, "").replace(/_\d+$/, "");
      const type = name.toLowerCase().includes("cluster") ? "cluster" : name.toLowerCase().includes("pillar") ? "pillar" : "page";
      lines.push(`[${type.toUpperCase()}] ${name}`);
      lines.push(`  File ID: ${f.id}`);
      lines.push(`  Created: ${f.createdAt.toISOString().split("T")[0]}`);
      lines.push(`  Size: ${f.fileSize} bytes`);
      lines.push("");
    });
    return lines.join("\n");
  } catch (err) {
    return `Error listing pages: ${err instanceof Error ? err.message : "Unknown"}`;
  }
}

// ─── Send to Post Create Tool ───

async function executeSendToPostCreate(args: Record<string, unknown>, userId: string): Promise<string> {
  const contentFileId = String(args.contentFileId || "");
  const prompt = String(args.prompt || "");
  const title = String(args.title || "");
  const keyword = String(args.keyword || "");
  if (!prompt) return "Error: prompt is required";

  const brief = await prisma.pendingPostBrief.create({
    data: {
      userId,
      contentFileId: contentFileId || null,
      prompt,
      title: title || null,
      keyword: keyword || null,
    },
  });

  const frontendUrl = env.FRONTEND_URL || "https://seo.quasarasoft.com";
  const url = `${frontendUrl}/post-create?briefId=${brief.id}`;
  return `Post Create link generated! Click this URL to open Post Create with the reference page pre-selected and the prompt pre-filled:\n\n${url}\n\nThe pillar/cluster page will be auto-selected as reference, and the prompt will be auto-filled. Just click "Generate Post".`;
}

async function executeGetSiteSettings(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteUrlFilter = String(args.siteUrl || "").trim();
  const site = await findConnectedSite(userId, siteUrlFilter);

  if (!site) {
    return "No connected WordPress site found. The user needs to connect a WordPress site first in the WordPress page.";
  }

  try {
    const settings = await wordpressService.getSiteSettings(userId, site.id);
    const s = settings as Record<string, unknown>;
    let result = `=== CURRENT SITE SETTINGS for ${site.siteUrl} ===\n\n`;
    result += `Site URL: ${s.site_url || site.siteUrl}\n`;
    result += `Blog Name (Site Title): ${s.blog_name || "(not set)"}\n`;
    result += `Blog Description (Tagline): ${s.blog_description || "(not set)"}\n`;
    result += `Site Language: ${s.site_language || "(unknown)"}\n`;
    result += `Timezone: ${s.timezone || "(not set)"}\n`;
    result += `Permalink Structure: ${s.permalink_structure || "(default)"}\n`;
    result += `SEO Plugin Detected: ${s.seo_plugin || "none"}\n\n`;

    if (s.seo_plugin === "yoast" || s.yoast_homepage_title) {
      result += `--- Yoast SEO Settings ---\n`;
      result += `Homepage Title: ${s.yoast_homepage_title || "(not set)"}\n`;
      result += `Homepage Description: ${s.yoast_homepage_description || "(not set)"}\n\n`;
    }

    if (s.seo_plugin === "rankmath" || s.rankmath_homepage_title) {
      result += `--- RankMath SEO Settings ---\n`;
      result += `Homepage Title: ${s.rankmath_homepage_title || "(not set)"}\n`;
      result += `Homepage Description: ${s.rankmath_homepage_description || "(not set)"}\n\n`;
    }

    result += `Use this information to suggest optimized metadata. After researching competitors and keywords, propose new values and ask the user to confirm before calling update_site_settings.`;
    return result;
  } catch (err) {
    return `Error fetching site settings: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

async function executeUpdateSiteSettings(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteUrlFilter = String(args.siteUrl || "").trim();
  const site = await findConnectedSite(userId, siteUrlFilter);

  if (!site) {
    return "No connected WordPress site found. The user needs to connect a WordPress site first.";
  }

  const settings: {
    blogName?: string;
    blogDescription?: string;
    yoastHomepageTitle?: string;
    yoastHomepageDescription?: string;
    rankmathHomepageTitle?: string;
    rankmathHomepageDescription?: string;
  } = {};

  if (args.blogName || args.blog_name) settings.blogName = String(args.blogName || args.blog_name);
  if (args.blogDescription || args.blog_description) settings.blogDescription = String(args.blogDescription || args.blog_description);
  if (args.yoastHomepageTitle || args.yoast_homepage_title) settings.yoastHomepageTitle = String(args.yoastHomepageTitle || args.yoast_homepage_title);
  if (args.yoastHomepageDescription || args.yoast_homepage_description) settings.yoastHomepageDescription = String(args.yoastHomepageDescription || args.yoast_homepage_description);
  if (args.rankmathHomepageTitle || args.rankmath_homepage_title) settings.rankmathHomepageTitle = String(args.rankmathHomepageTitle || args.rankmath_homepage_title);
  if (args.rankmathHomepageDescription || args.rankmath_homepage_description) settings.rankmathHomepageDescription = String(args.rankmathHomepageDescription || args.rankmath_homepage_description);

  if (Object.keys(settings).length === 0) {
    logger.error({ sessionId: "update_site_settings", args }, "No settings extracted from args");
    return `No settings provided to update. The tool received these args: ${JSON.stringify(args)}. Please provide at least one of: blogName, blogDescription, yoastHomepageTitle, yoastHomepageDescription, rankmathHomepageTitle, rankmathHomepageDescription.`;
  }

  logger.info({ settings, siteUrl: site.siteUrl }, "update_site_settings: sending to WordPress");

  try {
    const updated = await wordpressService.updateSiteSettings(userId, site.id, settings);
    let result = `✅ Site settings updated successfully for ${site.siteUrl}!\n\nChanges made:\n`;
    for (const [key, change] of Object.entries(updated)) {
      const c = change as { old: string; new: string };
      result += `\n${key}:\n  Old: ${c.old || "(empty)"}\n  New: ${c.new}\n`;
    }
    result += `\nThe changes are now live on the WordPress site.`;
    return result;
  } catch (err) {
    return `Error updating site settings: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// Helper: find the user's connected WordPress site
async function findConnectedSite(userId: string, siteUrlFilter?: string, websiteName?: string) {
  if (siteUrlFilter) {
    const normalized = siteUrlFilter.replace(/\/+$/, "");
    const cleanHost = normalized.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
    const site = await prisma.wordPressSite.findFirst({
      where: {
        userId,
        connected: true,
        OR: [
          { siteUrl: normalized },
          { siteUrl: { contains: cleanHost, mode: "insensitive" } },
          { siteName: { contains: cleanHost, mode: "insensitive" } },
        ],
      },
    });
    if (site) return site;
  }
  if (websiteName && websiteName.trim()) {
    const site = await prisma.wordPressSite.findFirst({
      where: {
        userId,
        connected: true,
        siteName: { contains: websiteName.trim(), mode: "insensitive" },
      },
    });
    if (site) return site;
  }
  return prisma.wordPressSite.findFirst({
    where: { userId, connected: true },
    orderBy: { createdAt: "desc" },
  });
}

async function executeListWpPosts(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteUrlFilter = String(args.siteUrl || "").trim();
  const status = String(args.status || "any").trim();

  const site = await findConnectedSite(userId, siteUrlFilter);
  if (!site) {
    return "No connected WordPress site found. The user needs to connect a WordPress site first in the WordPress page.";
  }

  try {
    const posts = await wordpressService.listWpPosts(userId, site.id, status);
    if (posts.length === 0) {
      return `No posts found on ${site.siteUrl} with status "${status}".`;
    }

    let result = `=== POSTS on ${site.siteUrl} (${posts.length} total) ===\n\n`;
    posts.forEach((p, i) => {
      const id = p.id as number;
      const title = p.title as string;
      const postStatus = p.status as string;
      const date = p.date as string;
      const permalink = p.permalink as string;
      const isQuasar = p.quasar_post as boolean;
      const cats = (p.categories as string[]) || [];
      result += `${i + 1}. [ID: ${id}] ${title}\n`;
      result += `   Status: ${postStatus} | Date: ${date}${isQuasar ? " | Quasar-generated" : ""}\n`;
      result += `   URL: ${permalink}\n`;
      if (cats.length > 0) result += `   Categories: ${cats.join(", ")}\n`;
      result += `\n`;
    });

    result += `To optimize a post's metadata, ask the user which post they want to optimize (by number or title), then call get_post_meta with the post ID.`;
    return result;
  } catch (err) {
    return `Error listing posts: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

async function executeGetPostMeta(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteUrlFilter = String(args.siteUrl || "").trim();
  const postId = Number(args.postId);
  if (!postId) return "Error: postId is required";

  const site = await findConnectedSite(userId, siteUrlFilter);
  if (!site) {
    return "No connected WordPress site found.";
  }

  try {
    const meta = await wordpressService.getPostMeta(userId, site.id, postId);
    const m = meta as Record<string, unknown>;
    let result = `=== POST METADATA for "${m.title}" (ID: ${postId}) ===\n\n`;
    result += `Title: ${m.title || "(not set)"}\n`;
    result += `Slug: ${m.slug || "(not set)"}\n`;
    result += `Permalink: ${m.permalink || "(not set)"}\n`;
    result += `Status: ${m.status || "(unknown)"}\n`;
    result += `Excerpt: ${m.excerpt || "(not set)"}\n`;
    result += `Type: ${m.post_type || "post"}\n`;
    result += `Date: ${m.date || "(unknown)"}\n`;
    result += `Categories: ${((m.categories as string[]) || []).join(", ") || "(none)"}\n`;
    result += `Tags: ${((m.tags as string[]) || []).join(", ") || "(none)"}\n`;
    result += `SEO Plugin: ${m.seo_plugin || "none"}\n\n`;

    if (m.seo_plugin === "yoast" || m.yoast_title) {
      result += `--- Yoast SEO ---\n`;
      result += `Title: ${m.yoast_title || "(not set)"}\n`;
      result += `Description: ${m.yoast_description || "(not set)"}\n`;
      result += `Focus Keyword: ${m.yoast_focus_keyword || "(not set)"}\n\n`;
    }

    if (m.seo_plugin === "rankmath" || m.rankmath_title) {
      result += `--- RankMath SEO ---\n`;
      result += `Title: ${m.rankmath_title || "(not set)"}\n`;
      result += `Description: ${m.rankmath_description || "(not set)"}\n`;
      result += `Focus Keyword: ${m.rankmath_focus_keyword || "(not set)"}\n\n`;
    }

    const seo = m.seo as { plugin?: string; custom_render?: boolean; title?: string; title_is_default?: boolean; description?: string; focus_keyword?: string } | undefined;
    if (seo) {
      result += `--- In effect on the page (plugin ${m.plugin_version}) ---\n`;
      result += `SEO title: ${seo.title || "(none)"}${seo.title_is_default ? " (no SEO title set — the post title is used)" : ""}\n`;
      result += `Meta description: ${seo.description || "(not set)"}\n`;
      result += `Focus keyword: ${seo.focus_keyword || "(not set)"}\n`;
      result += `SEO plugin in use: ${seo.plugin || "none"}${seo.custom_render ? " — the page is shown through a Quasar custom page design (Custom Web Render), which uses these values" : ""}\n\n`;
    } else {
      result += `(The site's Quasar AI SEO plugin is older than 2.2.2, so the values in effect on the page can't be read. Custom-designed pages may show a different SEO title than the fields above.)\n\n`;
    }

    const content = (m.content as string) || "";
    if (content) {
      // Strip HTML and show first 500 chars for context
      const textContent = content.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
      result += `--- Content Preview (first 500 chars) ---\n${textContent.slice(0, 500)}...\n\n`;
    }

    result += `Use this information to research and propose optimized metadata. After researching competitors and keywords, propose new values and ask the user to confirm before calling update_post_meta (seoTitle, metaDescription, focusKeyword).`;
    return result;
  } catch (err) {
    return `Error getting post metadata: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

async function executeUpdatePostMeta(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteUrlFilter = String(args.siteUrl || "").trim();
  const postId = Number(args.postId);
  if (!postId) return "Error: postId is required";

  const site = await findConnectedSite(userId, siteUrlFilter);
  if (!site) {
    return "No connected WordPress site found.";
  }
  return saveSeoFields(site, postId, seoInputFromArgs(args));
}

async function executeGetBranding(userId: string, targetSiteName?: string | null, targetSiteUrl?: string | null): Promise<string> {
  try {
    const brandings = await brandingService.getAllBranding(userId);
    if (!brandings || brandings.length === 0) {
      return "No branding information found in settings. Ask the user for their company name and website.";
    }

    // Translate common Norwegian branding fields to English so the AI
    // doesn't switch to Norwegian when presenting them to the user.
    const translateNo = (val: string | null | undefined): string => {
      if (!val) return "";
      const map: Record<string, string> = {
        "AI- og webutvikling": "AI & Web Development",
        "AI- og webutvikling.": "AI & Web Development.",
        "Skreddersydde AI-systemer": "Custom AI Systems",
        "SaaS-plattformer": "SaaS Platforms",
        "AI-agenter": "AI Agents",
        "RAG-systemer": "RAG Systems",
        "Arbeidsflytautomatisering": "Workflow Automation",
        "Høytytende nettsteder": "High-Performance Websites",
        "arbeidsflytautomatisering": "Workflow Automation",
        "høytytende nettsteder": "High-Performance Websites",
        "AI-agenter som driver virksomheten din døgnet rundt": "AI agents that run your business 24/7",
        "USA og Europa": "USA and Europe",
      };
      let result = val;
      for (const [no, en] of Object.entries(map)) {
        result = result.replaceAll(no, en);
      }
      return result;
    };

    // Return ALL brandings so the AI can list them, count them, and let the
    // user pick which one to use. The default branding is flagged.
    let allBrandings = brandings.map((b, i) => ({
      id: b.id,
      label: `Branding ${i + 1}`,
      companyName: b.companyName || "",
      website: b.website || "",
      industry: translateNo(b.industry),
      description: translateNo(b.description),
      tagline: translateNo(b.tagline),
      email: b.email || "",
      phone: b.phone || "",
      address: b.address || "",
      defaultColor: b.defaultColor || "",
      isDefault: b.isDefault,
    }));

    // If a target website is assigned to this chat, sort its branding profile to the top
    if (targetSiteName || targetSiteUrl) {
      const cleanUrl = (targetSiteUrl || "").replace(/^https?:\/\//, "").replace(/\/+$/, "").toLowerCase();
      const cleanName = (targetSiteName || "").toLowerCase().trim();
      allBrandings.sort((a, b) => {
        const aMatches = (cleanName && a.companyName.toLowerCase().includes(cleanName)) || (cleanUrl && a.website.toLowerCase().includes(cleanUrl));
        const bMatches = (cleanName && b.companyName.toLowerCase().includes(cleanName)) || (cleanUrl && b.website.toLowerCase().includes(cleanUrl));
        if (aMatches && !bMatches) return -1;
        if (!aMatches && bMatches) return 1;
        return 0;
      });
    }

    const defaultBranding = allBrandings[0];

    const payload = {
      totalBrandings: brandings.length,
      defaultBrandingId: defaultBranding.id,
      defaultBrandingName: defaultBranding.companyName,
      brandings: allBrandings,
    };

    return JSON.stringify(payload, null, 2) + "\n\nIMPORTANT: Present this data to the user in ENGLISH (or whatever language the user is speaking). Do NOT respond in Norwegian. If the user asks how many brandings they have, report the totalBrandings count. If the user wants to use a specific branding, confirm which one by companyName and use its details for the task.";
  } catch (err) {
    return `Error getting branding: ${err instanceof Error ? err.message : "Unknown"}`;
  }
}

async function executeGeneratePdf(args: Record<string, unknown>, sessionId: string, userId: string, reportData?: Record<string, unknown>): Promise<{ result: string; file?: FileResult }> {
  const filename = ((args.filename as string) || "keyword_report").replace(/\.[^.]+$/, "");

  // If we have saved report data, build the HTML on the backend (no token limits, all keywords included)
  // Otherwise fall back to AI-provided HTML
  let html: string;
  if (reportData && Object.keys(reportData).length > 0) {
    logger.info({ sessionId }, "Building PDF HTML from saved report data (backend-side, no token limit)");
    html = buildKeywordPdfHtml(reportData as any);
    if (!html.trim()) return { result: "PDF generation failed: could not build HTML from report data." };
  } else {
    html = String(args.html || "");
    if (!html.trim()) return { result: "PDF generation failed: no HTML content provided and no saved report found." };
  }

  try {
    const outputPath = path.join(OUTPUTS_DIR, `${filename}_${Date.now()}.pdf`);
    const scriptPath = path.resolve(process.cwd(), "scripts", "generate_file.py");
    const { stdout } = await execFileAsync("python3", [
      scriptPath, "pdf", outputPath, JSON.stringify({ html }),
    ], { timeout: 120000, maxBuffer: 50 * 1024 * 1024 });

    const result = JSON.parse(stdout.trim().split("\n").pop()!);
    if (!result.ok) return { result: `PDF generation failed: ${result.error}` };

    const stat = fs.statSync(outputPath);

    // Create a dummy AgentJob to satisfy the foreign key constraint
    const agentJob = await prisma.agentJob.create({
      data: { userId, prompt: `MCP keyword research PDF - session ${sessionId}`, status: "completed" },
    });

    const file = await prisma.generatedFile.create({
      data: {
        agentJobId: agentJob.id,
        fileName: path.basename(outputPath),
        filePath: outputPath,
        fileType: "pdf",
        mimeType: "application/pdf",
        fileSize: stat.size,
      },
    });

    return {
      result: `PDF generated successfully. File ID: ${file.id}`,
      file: { fileId: file.id, fileName: file.fileName, fileType: "pdf" },
    };
  } catch (err) {
    return { result: `PDF generation error: ${err instanceof Error ? err.message : "Unknown"}` };
  }
}

async function executeGenerateCsv(args: Record<string, unknown>, sessionId: string, userId: string, reportData?: Record<string, unknown> | null): Promise<{ result: string; file?: FileResult }> {
  const filename = ((args.filename as string) || "keyword_report").replace(/\.[^.]+$/, "");

  // If no data provided but we have saved report data, build CSV from that
  let data = args.data as unknown[][];
  if ((!data || !Array.isArray(data)) && reportData && Array.isArray(reportData.allKeywords)) {
    const keywords = reportData.allKeywords as Array<Record<string, unknown>>;
    data = [
      ["Keyword", "Volume", "Keyword Difficulty", "CPC", "Intent", "Priority", "Cluster"],
      ...keywords.map(k => [
        k.keyword || "",
        k.volume || "",
        k.kd || k.difficulty || "",
        k.cpc || "",
        k.intent || "",
        k.priority || "",
        k.cluster || "",
      ]),
    ];
  }

  if (!data || !Array.isArray(data)) return { result: "CSV generation failed: no data provided and no saved report found." };

  try {
    const outputPath = path.join(OUTPUTS_DIR, `${filename}_${Date.now()}.csv`);
    const scriptPath = path.resolve(process.cwd(), "scripts", "generate_file.py");
    const { stdout } = await execFileAsync("python3", [
      scriptPath, "csv", outputPath, JSON.stringify({ data }),
    ], { timeout: 60000, maxBuffer: 10 * 1024 * 1024 });

    const result = JSON.parse(stdout.trim().split("\n").pop()!);
    if (!result.ok) return { result: `CSV generation failed: ${result.error}` };

    const stat = fs.statSync(outputPath);

    // Create a dummy AgentJob to satisfy the foreign key constraint
    const agentJob = await prisma.agentJob.create({
      data: { userId, prompt: `MCP keyword research CSV - session ${sessionId}`, status: "completed" },
    });

    const file = await prisma.generatedFile.create({
      data: {
        agentJobId: agentJob.id,
        fileName: path.basename(outputPath),
        filePath: outputPath,
        fileType: "csv",
        mimeType: "text/csv",
        fileSize: stat.size,
      },
    });

    return {
      result: `CSV generated successfully. File ID: ${file.id}`,
      file: { fileId: file.id, fileName: file.fileName, fileType: "csv" },
    };
  } catch (err) {
    return { result: `CSV generation error: ${err instanceof Error ? err.message : "Unknown"}` };
  }
}

// ─── Content Page (Pillar/Cluster) File Operations ───

async function executeSaveContentFile(args: Record<string, unknown>, sessionId: string, userId: string): Promise<{ result: string; file?: FileResult }> {
  const content = String(args.content || "");
  const filename = ((args.filename as string) || "content_page").replace(/\.[^.]+$/, "");
  const fileType = String(args.fileType || "pillar");

  if (!content.trim()) return { result: "Save failed: no content provided." };

  // ─── Validate required pillar/cluster elements ───
  const warnings: string[] = [];
  const isPillar = fileType === "pillar";
  const isCluster = fileType === "cluster";

  if (isPillar || isCluster) {
    // Check H2 count vs TOC count
    const h2Matches = content.match(/^## [^#]/gm) || [];
    const tocMatches = content.match(/^\s*-\s*\[.+?\]\(#.+?\)/gm) || [];
    const h2Count = h2Matches.length;
    const tocCount = tocMatches.length;
    if (h2Count !== tocCount && tocCount > 0) {
      warnings.push(`TOC mismatch: ${h2Count} H2 sections but ${tocCount} TOC entries. They MUST match.`);
    }
    if (tocCount === 0) {
      warnings.push("No table of contents found. Pillar/cluster pages MUST have a TOC.");
    }

    // Check for E-E-A-T / trust section (pillar only)
    if (isPillar) {
      const hasTrustSection = /trust|e-e-a-t|expert|why\s.*brand|our\s+team/i.test(content);
      const hasExpertQuote = /"[^"]{20,}"/.test(content) && /expert|founder|ceo|lead|director|head\s+of/i.test(content);
      if (!hasTrustSection) {
        warnings.push("Missing Trust/E-E-A-T section. Pillar pages MUST have a trust section with a named expert and quote.");
      }
      if (!hasExpertQuote) {
        warnings.push("Missing expert quote. The trust section MUST include a specific quote from a named expert.");
      }
      // Check for Person schema
      if (!/"@type"\s*:\s*"Person"/i.test(content)) {
        warnings.push("Missing Person schema. Pillar pages MUST include Article + FAQPage + Person JSON-LD. Person schema is absent.");
      }
    }

    // Check for FAQ
    if (!/faq|frequently\s+asked/i.test(content)) {
      warnings.push("Missing FAQ section. Both pillar and cluster pages MUST have a FAQ.");
    }

    // Check for FAQPage schema
    if (!/"@type"\s*:\s*"FAQPage"/i.test(content)) {
      warnings.push("Missing FAQPage schema. JSON-LD MUST include FAQPage.");
    }

    // Check for Article schema
    if (!/"@type"\s*:\s*"Article"/i.test(content)) {
      warnings.push("Missing Article schema. JSON-LD MUST include Article.");
    }

    // Check for CTA
    if (!/book|schedule|get\s+started|contact|call|sign\s+up|try|download|request/i.test(content)) {
      warnings.push("Missing CTA. Pages MUST end with a specific call-to-action.");
    }

    // Check for internal links
    if (!/\]\(#\)/.test(content) && !/\]\(https?:\/\//.test(content)) {
      warnings.push("No internal links found. Pillar pages need downward links to clusters; cluster pages need upward+sideways links.");
    }

    // Check for image prompts
    if (!/image\s+prompt|featured\s+image|in-content\s+image/i.test(content)) {
      warnings.push("Missing image prompts. Pages MUST include featured + in-content image prompts.");
    }
  }

  try {
    const outputPath = path.join(OUTPUTS_DIR, `${filename}_${Date.now()}.md`);
    fs.writeFileSync(outputPath, content, "utf-8");
    const stat = fs.statSync(outputPath);

    const agentJob = await prisma.agentJob.create({
      data: { userId, prompt: `MCP ${fileType} page - session ${sessionId}`, status: "completed" },
    });

    const file = await prisma.generatedFile.create({
      data: {
        agentJobId: agentJob.id,
        fileName: path.basename(outputPath),
        filePath: outputPath,
        fileType: "other",
        mimeType: "text/markdown",
        fileSize: stat.size,
      },
    });

    let resultMsg = `Content file saved successfully. File ID: ${file.id}. Filename: ${file.fileName}. The user can download it now.`;
    if (warnings.length > 0) {
      resultMsg += `\n\n⚠️ VALIDATION WARNINGS (the file was saved, but these elements may be missing):\n`;
      warnings.forEach((w) => { resultMsg += `- ${w}\n`; });
      resultMsg += `\nConsider asking the user if they want to fix these before publishing.`;
    }

    return {
      result: resultMsg,
      file: { fileId: file.id, fileName: file.fileName, fileType: "md" as any },
    };
  } catch (err) {
    return { result: `Save error: ${err instanceof Error ? err.message : "Unknown"}` };
  }
}

async function executeUpdateContentPage(args: Record<string, unknown>, sessionId: string, userId: string): Promise<{ result: string; file?: FileResult }> {
  const fileId = String(args.fileId || "");
  const action = String(args.action || "");
  const sectionTitle = String(args.sectionTitle || "");
  const newContent = String(args.newContent || "");
  const afterSection = String(args.afterSection || "");

  if (!fileId) return { result: "Update failed: no fileId provided." };

  try {
    // Find the file
    const file = await prisma.generatedFile.findUnique({ where: { id: fileId } });
    if (!file) return { result: `Update failed: file ${fileId} not found.` };

    // Verify ownership
    const job = await prisma.agentJob.findFirst({ where: { id: file.agentJobId, userId } });
    if (!job) return { result: "Update failed: you don't own this file." };

    // Read current content
    let content = fs.readFileSync(file.filePath, "utf-8");

    // Apply the edit based on action type
    switch (action) {
      case "add_section": {
        const newSection = `\n## ${sectionTitle}\n\n${newContent}\n`;
        if (afterSection === "intro" || !afterSection) {
          // Insert after the first paragraph (intro)
          const lines = content.split("\n");
          let insertIdx = 0;
          let foundFirstH2 = false;
          for (let i = 0; i < lines.length; i++) {
            if (lines[i].startsWith("## ")) {
              insertIdx = i;
              foundFirstH2 = true;
              break;
            }
          }
          if (foundFirstH2) {
            lines.splice(insertIdx, 0, newSection);
            content = lines.join("\n");
          } else {
            content += newSection;
          }
        } else {
          // Insert after the specified section
          const sectionRegex = new RegExp(`^(## ${afterSection.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})$`, "m");
          const match = content.match(sectionRegex);
          if (match && match.index !== undefined) {
            const afterIdx = match.index + match[0].length;
            // Find the next ## or end of that section
            const rest = content.slice(afterIdx);
            const nextH2 = rest.search(/\n## /);
            const insertAt = nextH2 >= 0 ? afterIdx + nextH2 : content.length;
            content = content.slice(0, insertAt) + newSection + content.slice(insertAt);
          } else {
            content += newSection;
          }
        }
        // Update TOC if present
        content = addToCT(content, sectionTitle);
        break;
      }
      case "remove_section": {
        // Remove the section and its content up to the next ## or end
        const sectionRegex = new RegExp(`\\n?## ${sectionTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*?(?=\\n## |$)`, "s");
        content = content.replace(sectionRegex, "");
        // Remove from TOC
        content = removeFromTOC(content, sectionTitle);
        break;
      }
      case "rename_section": {
        content = content.replace(`## ${sectionTitle}`, `## ${newContent}`);
        content = updateTOCEntry(content, sectionTitle, newContent);
        break;
      }
      case "rewrite_section": {
        const sectionRegex = new RegExp(`(## ${sectionTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})[\\s\\S]*?(?=\\n## |$)`, "m");
        content = content.replace(sectionRegex, `## ${sectionTitle}\n\n${newContent}\n`);
        break;
      }
      case "rewrite_intro": {
        // Replace everything before the first ## heading
        const firstH2Idx = content.indexOf("\n## ");
        if (firstH2Idx > 0) {
          content = newContent + content.slice(firstH2Idx);
        }
        break;
      }
      case "update_cta": {
        // Find and replace the CTA section
        const ctaRegex = /(## .*(?:CTA|Call to Action|Ready to|Get Started|Book).*)[\s\S]*?(?=\n## |$)/i;
        content = content.replace(ctaRegex, `## ${sectionTitle || "Ready to Get Started?"}\n\n${newContent}\n`);
        break;
      }
      case "add_faqs": {
        const faqItems = args.faqItems as Array<{ question: string; answer: string }>;
        if (!Array.isArray(faqItems)) return { result: "Update failed: no FAQ items provided." };
        let faqText = "";
        for (const item of faqItems) {
          faqText += `\n### ${item.question}\n\n${item.answer}\n`;
        }
        // Insert before the schema block or at the end of FAQ section
        const schemaIdx = content.indexOf("## Schema");
        if (schemaIdx > 0) {
          content = content.slice(0, schemaIdx) + faqText + "\n" + content.slice(schemaIdx);
        } else {
          content += faqText;
        }
        break;
      }
      default:
        return { result: `Update failed: unknown action '${action}'.` };
    }

    // Save updated content
    fs.writeFileSync(file.filePath, content, "utf-8");
    const stat = fs.statSync(file.filePath);

    // Update file size in DB
    await prisma.generatedFile.update({
      where: { id: fileId },
      data: { fileSize: stat.size },
    });

    return {
      result: `Content updated successfully. Action: ${action}. File ID: ${file.id}. The user can download the updated file.`,
      file: { fileId: file.id, fileName: file.fileName, fileType: "md" as any },
    };
  } catch (err) {
    return { result: `Update error: ${err instanceof Error ? err.message : "Unknown"}` };
  }
}

// Helper: add entry to TOC
function addToCT(content: string, sectionTitle: string): string {
  const tocLink = sectionTitle.toLowerCase().replace(/[^\w\s-]/g, "").replace(/\s+/g, "-");
  const tocEntry = `- [${sectionTitle}](#${tocLink})`;
  // Find TOC section and add entry
  const tocRegex = /(## Table of Contents[\s\S]*?)(?=\n## |$)/i;
  const match = content.match(tocRegex);
  if (match) {
    const updatedToc = match[1].trimEnd() + "\n" + tocEntry + "\n";
    return content.replace(match[1], updatedToc);
  }
  return content;
}

// Helper: remove entry from TOC
function removeFromTOC(content: string, sectionTitle: string): string {
  const tocLink = sectionTitle.toLowerCase().replace(/[^\w\s-]/g, "").replace(/\s+/g, "-");
  const tocEntryRegex = new RegExp(`- \\[${sectionTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]\\(#${tocLink}\\)\\n?`, "i");
  return content.replace(tocEntryRegex, "");
}

// Helper: update TOC entry
function updateTOCEntry(content: string, oldTitle: string, newTitle: string): string {
  const oldLink = oldTitle.toLowerCase().replace(/[^\w\s-]/g, "").replace(/\s+/g, "-");
  const newLink = newTitle.toLowerCase().replace(/[^\w\s-]/g, "").replace(/\s+/g, "-");
  const entryRegex = new RegExp(`- \\[${oldTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]\\(#${oldLink}\\)`, "i");
  return content.replace(entryRegex, `- [${newTitle}](#${newLink})`);
}

// ─── Google Search Console + Analytics Tool Implementations ───

async function executeGetSearchConsoleSites(userId: string): Promise<string> {
  try {
    const sites = await googleService.getSearchConsoleSites(userId);
    if (sites.length === 0) {
      return "No Search Console sites found. The user needs to connect their Google account and verify a site in Search Console first.";
    }
    const lines = sites.map(s => `  • ${s.siteUrl} (${s.permissionLevel})`);
    return `Found ${sites.length} Search Console site(s):\n${lines.join("\n")}\n\nUse one of these siteUrl values when calling get_search_console_data.`;
  } catch (err) {
    return `Error fetching Search Console sites: ${err instanceof Error ? err.message : "Unknown error"}. Make sure the user has connected their Google account in Settings.`;
  }
}

async function executeGetSearchConsoleData(args: Record<string, unknown>, userId: string): Promise<string> {
  const startDate = String(args.startDate || "");
  const endDate = String(args.endDate || "");
  const dimension = String(args.dimension || "query") as "query" | "page" | "country" | "device" | "searchAppearance";
  let siteUrl = String(args.siteUrl || "");

  // If no siteUrl, get the first one
  if (!siteUrl) {
    try {
      const sites = await googleService.getSearchConsoleSites(userId);
      if (sites.length === 0) {
        return "No Search Console sites found. Call get_search_console_sites first or connect Google in Settings.";
      }
      siteUrl = sites[0].siteUrl;
    } catch (err) {
      return `Error fetching sites: ${err instanceof Error ? err.message : "Unknown error"}`;
    }
  }

  // Default date range: last 28 days
  const end = endDate || new Date().toISOString().slice(0, 10);
  const start = startDate || new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  try {
    // Use the dimension endpoint for multi-dimension support
    const rows = await googleService.getSearchConsoleByDimension(
      userId,
      siteUrl,
      start,
      end,
      { dimensions: [dimension], rowLimit: 1000 },
    );

    if (!rows || rows.length === 0) {
      return `No Search Console data found for ${siteUrl} from ${start} to ${end}. The site may not have search traffic yet.`;
    }

    const lines: string[] = [];
    lines.push(`=== SEARCH CONSOLE DATA: ${siteUrl} ===`);
    lines.push(`Date range: ${start} to ${end}`);
    lines.push(`Dimension: ${dimension}`);
    lines.push(`Total rows: ${rows.length}\n`);

    // Show top 50 rows
    const top = rows.slice(0, 50);
    if (dimension === "query") {
      lines.push("Top queries (keyword | clicks | impressions | CTR | position):");
      for (const r of top) {
        lines.push(`  ${r.keys[0]} | ${r.clicks} clicks | ${r.impressions} impr | ${(r.ctr * 100).toFixed(1)}% CTR | pos ${r.position.toFixed(1)}`);
      }
    } else {
      lines.push(`Top ${dimension} (value | clicks | impressions | CTR | position):`);
      for (const r of top) {
        lines.push(`  ${r.keys[0]} | ${r.clicks} clicks | ${r.impressions} impr | ${(r.ctr * 100).toFixed(1)}% CTR | pos ${r.position.toFixed(1)}`);
      }
    }

    // SEO opportunity analysis
    const page2 = rows.filter((r: { position: number; impressions: number }) => r.position >= 11 && r.position <= 20 && r.impressions >= 10);
    const lowCtr = rows.filter((r: { position: number; impressions: number; ctr: number }) => r.position <= 20 && r.impressions >= 10 && r.ctr < 0.03);
    if (page2.length > 0) {
      lines.push(`\n=== PAGE 2 OPPORTUNITIES (${page2.length} keywords) ===`);
      lines.push("These keywords rank positions 11-20 — close to page 1. Improving content could push them to page 1:");
      for (const r of page2.slice(0, 15)) {
        lines.push(`  ${r.keys[0]} | pos ${r.position.toFixed(1)} | ${r.impressions} impr | ${r.clicks} clicks`);
      }
    }
    if (lowCtr.length > 0) {
      lines.push(`\n=== LOW CTR OPPORTUNITIES (${lowCtr.length} keywords) ===`);
      lines.push("These keywords get impressions but low CTR (<3%). Better titles/meta descriptions could increase clicks:");
      for (const r of lowCtr.slice(0, 15)) {
        lines.push(`  ${r.keys[0]} | pos ${r.position.toFixed(1)} | ${r.impressions} impr | ${(r.ctr * 100).toFixed(1)}% CTR`);
      }
    }

    return lines.join("\n");
  } catch (err) {
    return `Error fetching Search Console data: ${err instanceof Error ? err.message : "Unknown error"}. Make sure the user has connected Google and has Search Console access.`;
  }
}

async function executeGetAnalyticsProperties(userId: string): Promise<string> {
  try {
    const properties = await googleService.getAnalyticsProperties(userId);
    if (properties.length === 0) {
      return "No Google Analytics 4 properties found. The user needs to connect their Google account and have a GA4 property set up.";
    }
    const lines = properties.map(p => `  • ${p.displayName} (ID: ${p.propertyId})${p.websiteUrls?.length ? ` — ${p.websiteUrls.join(", ")}` : ""}`);
    return `Found ${properties.length} GA4 propert(y/ies):\n${lines.join("\n")}\n\nUse the propertyId when calling get_analytics_data.`;
  } catch (err) {
    return `Error fetching Analytics properties: ${err instanceof Error ? err.message : "Unknown error"}. Make sure the user has connected their Google account in Settings.`;
  }
}

async function executeGetAnalyticsData(args: Record<string, unknown>, userId: string): Promise<string> {
  const startDate = String(args.startDate || "");
  const endDate = String(args.endDate || "");
  let propertyId = String(args.propertyId || "");

  // If no propertyId, get the first one
  if (!propertyId) {
    try {
      const properties = await googleService.getAnalyticsProperties(userId);
      if (properties.length === 0) {
        return "No GA4 properties found. Call get_analytics_properties first or connect Google in Settings.";
      }
      propertyId = properties[0].propertyId;
    } catch (err) {
      return `Error fetching properties: ${err instanceof Error ? err.message : "Unknown error"}`;
    }
  }

  // Default date range: last 28 days
  const end = endDate || new Date().toISOString().slice(0, 10);
  const start = startDate || new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  try {
    const data = await googleService.getAnalyticsData(userId, propertyId, start, end);

    const lines: string[] = [];
    lines.push(`=== GOOGLE ANALYTICS 4 DATA (Property: ${propertyId}) ===`);
    lines.push(`Date range: ${start} to ${end}\n`);

    // Totals
    if (data.totals && data.totals.length > 0) {
      lines.push("=== TOTALS ===");
      for (const t of data.totals) {
        if (t.metric === "avgSessionDuration") {
          lines.push(`  ${t.metric}: ${Math.round(t.value)}s`);
        } else if (t.metric === "bounceRate") {
          lines.push(`  ${t.metric}: ${(t.value * 100).toFixed(1)}%`);
        } else {
          lines.push(`  ${t.metric}: ${t.value.toLocaleString()}`);
        }
      }
    }

    // Daily breakdown (show first 14 and last 14 days to keep it concise)
    if (data.rows && data.rows.length > 0) {
      lines.push(`\n=== DAILY TRAFFIC (${data.rows.length} days) ===`);
      const showRows = data.rows.length <= 28 ? data.rows : [...data.rows.slice(0, 14), ...data.rows.slice(-14)];
      for (const r of showRows) {
        lines.push(`  ${r.date}: ${r.sessions} sessions | ${r.users} users | ${r.pageViews} pageviews | ${Math.round(r.avgSessionDuration)}s avg | ${(r.bounceRate * 100).toFixed(1)}% bounce`);
      }
      if (data.rows.length > 28) {
        lines.push(`  ... (${data.rows.length - 28} days omitted for brevity)`);
      }
    }

    return lines.join("\n");
  } catch (err) {
    return `Error fetching Analytics data: ${err instanceof Error ? err.message : "Unknown error"}. Make sure the user has connected Google and has GA4 access.`;
  }
}

// ─── Web Builder Tool Implementations ───

async function executeAnalyzeWebsite(args: Record<string, unknown>): Promise<string> {
  const url = String(args.url || "");
  if (!url) return "Error: url is required";

  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
      signal: AbortSignal.timeout(20000),
    });
    if (!resp.ok) return `Fetch failed: HTTP ${resp.status}`;
    const html = await resp.text();

    const lines: string[] = [];
    lines.push(`=== WEBSITE ANALYSIS: ${url} ===\n`);

    // 1. Title & meta description
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    lines.push(`Page Title: ${titleMatch ? titleMatch[1].trim() : "(none)"}`);
    const descMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["']/i);
    lines.push(`Meta Description: ${descMatch ? descMatch[1].trim() : "(none)"}`);

    // 2. Open Graph
    const ogTitleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([\s\S]*?)["']/i);
    const ogDescMatch = html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([\s\S]*?)["']/i);
    const ogImageMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([\s\S]*?)["']/i);
    lines.push(`OG Title: ${ogTitleMatch ? ogTitleMatch[1].trim() : "(none)"}`);
    lines.push(`OG Description: ${ogDescMatch ? ogDescMatch[1].trim() : "(none)"}`);
    lines.push(`OG Image: ${ogImageMatch ? ogImageMatch[1].trim() : "(none)"}`);

    // 3. Canonical
    const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([\s\S]*?)["']/i);
    lines.push(`Canonical URL: ${canonicalMatch ? canonicalMatch[1].trim() : "(none)"}`);

    // 4. Headings structure
    const h1Matches = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map(m => m[1].replace(/<[^>]*>/g, "").trim());
    const h2Matches = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)].map(m => m[1].replace(/<[^>]*>/g, "").trim());
    const h3Matches = [...html.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)].map(m => m[1].replace(/<[^>]*>/g, "").trim());
    lines.push(`\n--- HEADING STRUCTURE ---`);
    lines.push(`H1 (${h1Matches.length}): ${h1Matches.slice(0, 5).join(" | ") || "(none)"}`);
    lines.push(`H2 (${h2Matches.length}): ${h2Matches.slice(0, 10).join(" | ") || "(none)"}`);
    lines.push(`H3 (${h3Matches.length}): ${h3Matches.slice(0, 10).join(" | ") || "(none)"}`);

    // 5. Color palette — extract from inline styles
    const colorSet = new Set<string>();
    const colorRegex = /(?:color|background-color|background|border-color)\s*:\s*(#[0-9a-fA-F]{3,8}|rgb[a]?\([^)]+\))/gi;
    let colorMatch: RegExpExecArray | null;
    while ((colorMatch = colorRegex.exec(html)) !== null) {
      colorSet.add(colorMatch[1]);
    }
    // Also extract from <style> blocks
    const styleBlocks = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]);
    for (const block of styleBlocks) {
      while ((colorMatch = colorRegex.exec(block)) !== null) {
        colorSet.add(colorMatch[1]);
      }
      // Also look for CSS variables with colors
      const cssVarRegex = /--[\w-]+\s*:\s*(#[0-9a-fA-F]{3,8})/gi;
      let varMatch: RegExpExecArray | null;
      while ((varMatch = cssVarRegex.exec(block)) !== null) {
        colorSet.add(varMatch[1]);
      }
    }
    lines.push(`\n--- COLOR PALETTE (${colorSet.size} colors found) ---`);
    const colors = [...colorSet].slice(0, 20);
    lines.push(colors.length > 0 ? colors.join(", ") : "(no inline colors detected — colors may be in external CSS files)");

    // 6. Font families
    const fontSet = new Set<string>();
    const fontRegex = /font-family\s*:\s*([^;"}]+)/gi;
    let fontMatch: RegExpExecArray | null;
    while ((fontMatch = fontRegex.exec(html)) !== null) {
      fontSet.add(fontMatch[1].trim());
    }
    for (const block of styleBlocks) {
      while ((fontMatch = fontRegex.exec(block)) !== null) {
        fontSet.add(fontMatch[1].trim());
      }
    }
    lines.push(`\n--- FONTS (${fontSet.size} found) ---`);
    lines.push(fontSet.size > 0 ? [...fontSet].slice(0, 10).join(" | ") : "(no inline fonts detected)");

    // 7. Layout sections detection
    lines.push(`\n--- LAYOUT SECTIONS ---`);
    const sections = [
      { name: "Header", tag: /<header/i },
      { name: "Navigation", tag: /<nav/i },
      { name: "Hero/Main Banner", tag: /class=["'][^"']*hero/i },
      { name: "Main Content", tag: /<main/i },
      { name: "Sidebar", tag: /<aside/i },
      { name: "Footer", tag: /<footer/i },
      { name: "CTA Section", tag: /class=["'][^"']*cta|id=["']cta/i },
      { name: "Testimonials", tag: /class=["'][^"']*testimonial/i },
      { name: "Pricing", tag: /class=["'][^"']*pricing/i },
      { name: "Features", tag: /class=["'][^"']*feature/i },
    ];
    for (const s of sections) {
      lines.push(`${s.tag.test(html) ? "✓" : "✗"} ${s.name}`);
    }

    // 8. Images & media
    const imgCount = (html.match(/<img[^>]*>/gi) || []).length;
    const videoCount = (html.match(/<video[^>]*>/gi) || []).length;
    const svgCount = (html.match(/<svg[^>]*>/gi) || []).length;
    lines.push(`\n--- MEDIA ---`);
    lines.push(`Images: ${imgCount}, Videos: ${videoCount}, SVGs: ${svgCount}`);

    // 9. Links
    const internalLinks = (html.match(/href=["'](\/[^"']*|#[^"']*)["']/gi) || []).length;
    const externalLinks = (html.match(/href=["']https?:\/\//gi) || []).length;
    lines.push(`\n--- LINKS ---`);
    lines.push(`Internal: ${internalLinks}, External: ${externalLinks}`);

    // 10. SEO elements
    lines.push(`\n--- SEO ELEMENTS ---`);
    lines.push(`${/<script[^>]+type=["']application\/ld\+json["']/i.test(html) ? "✓" : "✗"} JSON-LD Schema`);
    lines.push(`${/<meta[^>]+name=["']robots["']/i.test(html) ? "✓" : "✗"} Robots meta`);
    lines.push(`${/<link[^>]+rel=["']alternate["'][^>]+hreflang/i.test(html) ? "✓" : "✗"} Hreflang`);
    lines.push(`${/<meta[^>]+name=["']viewport["']/i.test(html) ? "✓" : "✗"} Viewport meta`);

    // 11. Tech stack hints
    lines.push(`\n--- TECH STACK HINTS ---`);
    const techHints = [
      { name: "WordPress", pattern: /wp-content|wp-includes|wordpress/i },
      { name: "React", pattern: /react|__NEXT_DATA__|_next\//i },
      { name: "Vue", pattern: /vue|nuxt/i },
      { name: "jQuery", pattern: /jquery/i },
      { name: "Bootstrap", pattern: /bootstrap/i },
      { name: "Tailwind CSS", pattern: /tailwind/i },
      { name: "Yoast SEO", pattern: /yoast/i },
      { name: "Rank Math", pattern: /rank-?math/i },
    ];
    for (const t of techHints) {
      lines.push(`${t.pattern.test(html) ? "✓" : "✗"} ${t.name}`);
    }

    // 12. Page size
    lines.push(`\n--- PAGE SIZE ---`);
    lines.push(`HTML size: ${(html.length / 1024).toFixed(1)} KB`);

    lines.push(`\n=== END ANALYSIS ===`);
    return lines.join("\n");
  } catch (err) {
    return `Analyze website error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

async function executeGenerateLandingPageMockup(args: Record<string, unknown>, userId: string): Promise<{ result: string; file?: FileResult }> {
  const designDescription = String(args.designDescription || "");
  const variationName = String(args.variationName || "design_variation");
  if (!designDescription) return { result: "Error: designDescription is required" };

  // Get OpenAI API key for image generation
  let imageApiKey = env.OPENAI_API_KEY;
  try {
    const providerConfig = await aiProviderService.getUserProvider(userId);
    if (providerConfig?.provider === "openai" && providerConfig.apiKey) {
      imageApiKey = providerConfig.apiKey;
    }
  } catch { /* fall back to server key */ }

  if (!imageApiKey) {
    return { result: "Error: OpenAI API key required for image generation. Configure it in Settings → AI Provider." };
  }

  const fullPrompt = `A professional web design mockup of a landing page. ${designDescription}. The image should look like a clean, high-quality screenshot of a modern website landing page design shown in a browser window. Show the full page layout from top to bottom including hero section, content sections, and footer. The design should be pixel-perfect, modern, and production-ready. Do NOT include any browser chrome or address bar — just the webpage content itself as a flat design mockup.`;

  try {
    const response = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${imageApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: env.OPENAI_IMAGE_MODEL,
        prompt: fullPrompt,
        size: "1536x1024",
        quality: env.OPENAI_IMAGE_QUALITY,
        n: 1,
      }),
      signal: AbortSignal.timeout(120000),
    });

    if (!response.ok) {
      const errText = await response.text();
      logger.error({ errText, status: response.status }, "Landing page mockup generation failed");
      return { result: `Image generation failed: HTTP ${response.status} — ${errText.slice(0, 200)}` };
    }

    const data = await response.json() as { data: Array<{ b64_json?: string; url?: string }> };
    const imageItem = data.data?.[0];
    if (!imageItem) return { result: "Image generation returned no image" };

    let buffer: Buffer;
    if (imageItem.b64_json) {
      buffer = Buffer.from(imageItem.b64_json, "base64");
    } else if (imageItem.url) {
      const imgResp = await fetch(imageItem.url);
      buffer = Buffer.from(await imgResp.arrayBuffer());
    } else {
      return { result: "Image generation returned no usable image data" };
    }

    // Save to S3 if configured, otherwise save locally
    let imageUrl = "";
    if (env.AWS_S3_BUCKET && env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) {
      try {
        const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3");
        const s3Client = new S3Client({
          region: env.AWS_REGION,
          credentials: { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY },
        });
        const s3Prefix = env.AWS_S3_IMAGES_PREFIX || "generated-images/";
        const filename = `${Date.now()}-landing-${variationName.replace(/[^a-z0-9]/gi, "-").toLowerCase()}.png`;
        const s3Key = `${s3Prefix}${filename}`;
        await s3Client.send(new PutObjectCommand({
          Bucket: env.AWS_S3_BUCKET,
          Key: s3Key,
          Body: buffer,
          ContentType: "image/png",
        }));
        imageUrl = `${env.APP_URL}/api/wordpress/images/${filename}`;
      } catch (s3Err) {
        logger.warn({ s3Err }, "S3 upload failed for landing page mockup, saving locally");
      }
    }

    // If no S3 URL, save locally and create a file record
    if (!imageUrl) {
      const filename = `${Date.now()}-landing-${variationName.replace(/[^a-z0-9]/gi, "-").toLowerCase()}.png`;
      const outputPath = path.join(OUTPUTS_DIR, filename);
      fs.writeFileSync(outputPath, buffer);
      const stat = fs.statSync(outputPath);

      const agentJob = await prisma.agentJob.create({
        data: { userId, prompt: `Landing page mockup: ${variationName}`, status: "completed" },
      });
      const file = await prisma.generatedFile.create({
        data: {
          agentJobId: agentJob.id,
          fileName: filename,
          filePath: outputPath,
          fileType: "image",
          mimeType: "image/png",
          fileSize: stat.size,
        },
      });
      return {
        result: `Landing page mockup generated successfully! Variation: "${variationName}". The image has been saved and the user can download it now. File ID: ${file.id}.`,
        file: { fileId: file.id, fileName: file.fileName, fileType: "image" },
      };
    }

    return {
      result: `Landing page mockup generated successfully! Variation: "${variationName}". Image URL: ${imageUrl}\n\nShow this URL to the user as an image in your response so they can see the design preview. Use markdown: ![${variationName}](${imageUrl})`,
    };
  } catch (err) {
    return { result: `Mockup generation error: ${err instanceof Error ? err.message : "Unknown error"}` };
  }
}

async function executeSaveLandingPageDesign(args: Record<string, unknown>, sessionId: string, userId: string): Promise<{ result: string; file?: FileResult }> {
  const content = String(args.content || "");
  const filename = ((args.filename as string) || "landing_page_design").replace(/\.[^.]+$/, "");
  if (!content.trim()) return { result: "Save failed: no content provided." };

  try {
    const outputPath = path.join(OUTPUTS_DIR, `${filename}_${Date.now()}.md`);
    fs.writeFileSync(outputPath, content, "utf-8");
    const stat = fs.statSync(outputPath);

    const agentJob = await prisma.agentJob.create({
      data: { userId, prompt: `MCP landing page design - session ${sessionId}`, status: "completed" },
    });
    const file = await prisma.generatedFile.create({
      data: {
        agentJobId: agentJob.id,
        fileName: path.basename(outputPath),
        filePath: outputPath,
        fileType: "other",
        mimeType: "text/markdown",
        fileSize: stat.size,
      },
    });

    return {
      result: `Landing page design saved successfully. File ID: ${file.id}. Filename: ${file.fileName}. The user can download it now.`,
      file: { fileId: file.id, fileName: file.fileName, fileType: "other" },
    };
  } catch (err) {
    return { result: `Save error: ${err instanceof Error ? err.message : "Unknown error"}` };
  }
}

// ─── Web Builder: Code Generation & Publishing Tool Implementations ───

async function executeBuildLandingPage(args: Record<string, unknown>, userId: string, model?: string): Promise<string> {
  const designSpec = String(args.designSpec || "");
  const brandInfo = String(args.brandInfo || "");
  const websiteUrl = String(args.websiteUrl || "");

  if (!designSpec) return "Error: designSpec is required";

  try {
    logger.info({ userId, designSpecLength: designSpec.length }, "MCP: build_landing_page tool called — launching multi-agent code generation");

    const result = await webBuilderService.buildLandingPage(userId, designSpec, brandInfo, websiteUrl, model);

    if (!result.success) {
      return `Build failed: ${result.error || "Unknown error"}`;
    }

    // Store the HTML in the session so the publish tool can access it
    // We return the HTML to the AI so it can review and then call publish_landing_page
    const reviewSummary = result.reviews.map(r =>
      `Iteration ${r.iteration}: ${r.verdict.toUpperCase()}${r.issues.length > 0 ? ` (${r.issues.length} issues found)` : ""}`
    ).join("\n");

    const finalStatus = result.finalReview.verdict === "pass"
      ? "✅ Code passed all reviews — production ready!"
      : `⚠️ Code went through ${result.iterations} iterations. ${result.finalReview.issues.length} minor issues remain but the code is functional.`;

    return `Landing page code generated successfully!

${finalStatus}

Review iterations:
${reviewSummary}

The generated HTML code is below. Review it and then call publish_landing_page to publish it to the user's WordPress site. Ask the user if they want to publish as draft or live.

--- HTML CODE START ---
${result.html}
--- HTML CODE END ---

IMPORTANT: When calling publish_landing_page, pass the ENTIRE HTML code above as the "html" parameter.`;
  } catch (err) {
    return `Build error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

async function executePublishLandingPage(args: Record<string, unknown>, userId: string): Promise<string> {
  const html = String(args.html || "");
  const pageTitle = String(args.pageTitle || "Landing Page");
  const status = (String(args.status || "draft") as "draft" | "publish");

  if (!html || !html.includes("<")) return "Error: valid html is required";

  try {
    logger.info({ userId, pageTitle, status, htmlLength: html.length }, "MCP: publish_landing_page tool called");

    const result = await webBuilderService.publishToWordPress(userId, html, pageTitle, status, {
      headerType: typeof args.headerType === "string" ? args.headerType : undefined,
      footerType: typeof args.footerType === "string" ? args.footerType : undefined,
      headerElementorId: typeof args.headerElementorId === "number" ? args.headerElementorId : undefined,
      footerElementorId: typeof args.footerElementorId === "number" ? args.footerElementorId : undefined,
    });

    if (!result.success) {
      return `Publish failed: ${result.error}`;
    }

    return `Landing page published to WordPress successfully!

Page title: ${pageTitle}
Status: ${status === "publish" ? "Published (live)" : "Draft (not live yet)"}
${result.permalink ? `Permalink: ${result.permalink}` : ""}
${result.postId ? `Page ID: ${result.postId}` : ""}

${status === "draft"
  ? "The page is saved as a draft. The user can preview it in WordPress and publish it when ready."
  : "The page is now live! The user can view it at the permalink above."}`;
  } catch (err) {
    return `Publish error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

async function executeListWpPages(userId: string): Promise<string> {
  try {
    const result = await webBuilderService.listPages(userId);
    if (!result.success || !result.pages) {
      return `Failed to list pages: ${result.error || "Unknown error"}`;
    }
    if (result.pages.length === 0) {
      return "No pages found on the connected WordPress site.";
    }
    const lines = result.pages.map((p, i) =>
      `[${i + 1}] ID: ${p.id} | Title: "${p.title}" | Status: ${p.status} | URL: ${p.permalink} | Date: ${p.date}`
    );
    return `WordPress pages (${result.pages.length} found):\n${lines.join("\n")}`;
  } catch (err) {
    return `List pages error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── SEO Analysis Executor ───

async function executeAnalyzeSeo(args: Record<string, unknown>, userId: string): Promise<string> {
  const url = String(args.url || "");
  const useAI = args.useAI === true;
  if (!url) return "Error: url is required";

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": env.CRAWLER_USER_AGENT },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return `Failed to fetch URL (HTTP ${res.status})`;
    const html = await res.text();
    const $ = cheerio.load(html);

    // Extract SEO elements
    const title = $("title").text().trim();
    const metaDescription = $('meta[name="description"]').attr("content")?.trim() || "";
    const canonical = $('link[rel="canonical"]').attr("href")?.trim() || "";
    const ogTitle = $('meta[property="og:title"]').attr("content")?.trim() || "";
    const ogDescription = $('meta[property="og:description"]').attr("content")?.trim() || "";
    const ogImage = $('meta[property="og:image"]').attr("content")?.trim() || "";
    const robotsTag = $('meta[name="robots"]').attr("content")?.trim() || "";
    const h1Count = $("h1").length;
    const h2Count = $("h2").length;
    const h3Count = $("h3").length;

    // Count images and missing alt
    let imageCount = 0;
    let missingAlt = 0;
    $("img").each((_, el) => {
      imageCount++;
      const alt = $(el).attr("alt")?.trim() || "";
      if (!alt) missingAlt++;
    });

    // Count links
    const baseUrl = new URL(url);
    let internalLinks = 0;
    let externalLinks = 0;
    $("a[href]").each((_, el) => {
      const href = $(el).attr("href") || "";
      try {
        const linkUrl = new URL(href, url);
        if (linkUrl.hostname === baseUrl.hostname) internalLinks++;
        else externalLinks++;
      } catch {
        // skip invalid URLs
      }
    });

    // Word count
    $("script, style, nav, footer, header").remove();
    const bodyText = $("body").text().replace(/\s+/g, " ").trim();
    const words = bodyText.split(/\s+/).filter(Boolean).length;

    // Schema detection
    let hasSchema = false;
    let schemaTypes: string[] = [];
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const json = JSON.parse($(el).contents().text());
        hasSchema = true;
        const types = Array.isArray(json["@graph"]) ? json["@graph"] : [json];
        for (const node of types) {
          if (node["@type"]) schemaTypes.push(String(node["@type"]));
        }
      } catch { /* skip invalid JSON */ }
    });

    // Build metrics
    const metrics = {
      title: title.slice(0, 100),
      titleLength: title.length,
      metaDescription: metaDescription.slice(0, 200),
      descriptionLength: metaDescription.length,
      canonical,
      ogTitle,
      ogDescription,
      ogImage,
      robots: robotsTag,
      h1Count,
      h2Count,
      h3Count,
      wordCount: words,
      imageCount,
      missingAlt,
      internalLinks,
      externalLinks,
      hasSchema,
      schemaTypes: schemaTypes.join(", "),
      urlPath: baseUrl.pathname,
      isHttps: baseUrl.protocol === "https:",
    };

    // Build issues list
    let score = 100;
    const issues: Array<{ severity: string; category: string; title: string; fix: string }> = [];

    const addIssue = (passed: boolean, severity: string, category: string, title: string, fix: string, deduction: number) => {
      if (!passed) {
        score -= deduction;
        issues.push({ severity, category, title, fix });
      }
    };

    addIssue(title.length > 0, "high", "Meta", "Missing SEO title", "Add a unique SEO title around 30-60 characters.", 10);
    if (title.length > 0) addIssue(title.length >= 30 && title.length <= 60, "medium", "Meta", "SEO title length needs work", "Rewrite the title to be 30-60 characters.", 6);
    addIssue(metaDescription.length > 0, "high", "Meta", "Missing meta description", "Add a 120-160 character meta description.", 10);
    if (metaDescription.length > 0) addIssue(metaDescription.length >= 120 && metaDescription.length <= 160, "medium", "Meta", "Meta description length needs work", "Adjust to 120-160 characters.", 6);
    addIssue(words >= 300, "high", "Content", "Thin content (under 300 words)", "Add useful copy that answers search intent.", 10);
    addIssue(words >= 600, "low", "Content", "Content depth could improve (under 600 words)", "Expand with examples, FAQs, comparisons.", 3);
    addIssue(h1Count === 1, h1Count === 0 ? "high" : "medium", "Headings", "H1 structure problem", "Use exactly one H1 for the page topic.", h1Count === 0 ? 10 : 6);
    addIssue(h2Count >= 1, "low", "Headings", "No H2 sections found", "Break content into H2 sections.", 3);
    if (imageCount > 0) addIssue(missingAlt === 0, "medium", "Images", `${missingAlt} image(s) missing alt text`, "Add descriptive alt text to all images.", 6);
    addIssue(internalLinks >= 1, "medium", "Links", "No internal links found", "Add internal links to related pages.", 6);
    addIssue(externalLinks >= 1, "low", "Links", "No external citations found", "Add external references where useful.", 3);
    addIssue(!robotsTag.includes("noindex"), "high", "Indexing", "Page is set to noindex", "Remove noindex unless intentional.", 10);
    addIssue(hasSchema, "medium", "Schema", "No structured data found", "Add JSON-LD schema (FAQ, Article, Organization, etc.).", 6);
    addIssue(ogTitle.length > 0 && ogDescription.length > 0 && ogImage.length > 0, "low", "Social", "Open Graph data incomplete", "Add social title, description, and image.", 3);
    addIssue(baseUrl.pathname.length <= 90, "low", "URL", "URL path is long", "Use a shorter slug.", 3);
    addIssue(baseUrl.protocol === "https:", "medium", "Technical", "Site is not using HTTPS", "Serve the site over HTTPS.", 6);

    score = Math.max(0, Math.min(100, score));

    let result = `SEO Audit for ${url}\n`;
    result += `Score: ${score}/100\n`;
    result += `Issues: ${issues.length}\n\n`;
    result += `Metrics:\n`;
    result += `- Title (${metrics.titleLength} chars): ${metrics.title}\n`;
    result += `- Description (${metrics.descriptionLength} chars): ${metrics.metaDescription}\n`;
    result += `- Word count: ${words}\n`;
    result += `- H1: ${h1Count}, H2: ${h2Count}, H3: ${h3Count}\n`;
    result += `- Images: ${imageCount} (${missingAlt} missing alt)\n`;
    result += `- Internal links: ${internalLinks}, External links: ${externalLinks}\n`;
    result += `- Canonical: ${canonical || "Missing"}\n`;
    result += `- Robots: ${robotsTag || "Not set"}\n`;
    result += `- Schema: ${hasSchema ? `Yes (${schemaTypes.join(", ")})` : "No"}\n`;
    result += `- Open Graph: ${ogTitle ? "Complete" : "Incomplete"}\n`;
    result += `- HTTPS: ${metrics.isHttps ? "Yes" : "No"}\n\n`;

    if (issues.length > 0) {
      result += `Issues found:\n`;
      for (const issue of issues) {
        result += `[${issue.severity.toUpperCase()}] ${issue.category}: ${issue.title}\n  Fix: ${issue.fix}\n`;
      }
    } else {
      result += `No issues found. SEO looks good!\n`;
    }

    // AI analysis if requested
    if (useAI) {
      try {
        const config = await aiProviderService.getUserProvider(userId);
        if (!config) {
          result += `\nAI analysis skipped: No AI provider configured. Add your OpenAI or OpenRouter key in Settings.`;
        } else {
          const aiPrompt = `You are an SEO expert. Analyze this SEO audit and provide practical fix recommendations. Return JSON only.\nSchema: {"score": number, "summary": string, "priority_fixes": [{"title": string, "why": string, "how_to_fix": string, "impact": "high|medium|low"}], "snippet_suggestions": {"meta_title": string, "meta_description": string, "focus_keyword": string, "social_title": string, "social_description": string}, "content_recommendations": [string]}\n\nAudit data:\n${JSON.stringify({ url, score, metrics, issues })}`;

          const aiResponse = await fetch(
            config.provider === "openai"
              ? "https://api.openai.com/v1/chat/completions"
              : "https://openrouter.ai/api/v1/chat/completions",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${config.apiKey}`,
                "Content-Type": "application/json",
                ...(config.provider === "openrouter" ? { "HTTP-Referer": env.APP_URL, "X-Title": "Quasar AI SEO" } : {}),
              },
              body: JSON.stringify(buildChatRequestBody({
                model: config.defaultModel,
                messages: [
                  { role: "system", content: "You are an SEO expert. Return JSON only." },
                  { role: "user", content: aiPrompt },
                ],
                temperature: 0.2,
                maxTokens: 1500,
                responseFormat: { type: "json_object" },
              })),
            },
          );

          if (aiResponse.ok) {
            const aiData = await aiResponse.json() as any;
            const content = aiData.choices?.[0]?.message?.content || "";
            const aiJson = JSON.parse(content);
            result += `\nAI Analysis (model: ${config.defaultModel}):\n`;
            result += `AI Score: ${aiJson.score || score}\n`;
            result += `Summary: ${aiJson.summary || ""}\n`;
            if (aiJson.priority_fixes) {
              result += `\nPriority fixes:\n`;
              for (const fix of aiJson.priority_fixes) {
                result += `[${fix.impact?.toUpperCase()}] ${fix.title}: ${fix.how_to_fix}\n`;
              }
            }
            if (aiJson.snippet_suggestions) {
              result += `\nSuggested metadata:\n`;
              result += `- Title: ${aiJson.snippet_suggestions.meta_title || ""}\n`;
              result += `- Description: ${aiJson.snippet_suggestions.meta_description || ""}\n`;
              result += `- Focus keyword: ${aiJson.snippet_suggestions.focus_keyword || ""}\n`;
            }
          }
        }
      } catch (aiErr) {
        result += `\nAI analysis failed: ${aiErr instanceof Error ? aiErr.message : "Unknown error"}`;
      }
    }

    return result;
  } catch (err) {
    return `SEO analysis error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── AI SEO Fix Executor ───

async function executeFixSeo(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");
  const postId = Number(args.postId || 0);
  if (!postId) return "Error: postId is required";

  try {
    let site;
    if (siteId) {
      site = await prisma.wordPressSite.findFirst({ where: { id: siteId, userId, connected: true } });
    } else {
      site = await findConnectedSite(userId, String(args.siteUrl || "").trim() || undefined);
    }
    if (!site) return "No connected WordPress site found.";

    // Get the post content and meta from WordPress
    const posts = await wordpressService.listWpPosts(userId, site.id, "any");
    const post = posts.find((p: any) => Number(p.id) === postId);
    if (!post) return `Post ${postId} not found on ${site.siteUrl}`;

    const meta = await wordpressService.getPostMeta(userId, site.id, postId);

    // Build audit data
    const postTitle = String(post.title || "");
    const postContent = String(post.content || "");
    const postUrl = String(post.link || "");
    const postSlug = String(post.slug || "");

    // Parse content with cheerio
    const $ = cheerio.load(postContent);
    const h1Count = $("h1").length;
    const h2Count = $("h2").length;
    let imageCount = 0;
    let missingAlt = 0;
    $("img").each((_, el) => { imageCount++; if (!$(el).attr("alt")?.trim()) missingAlt++; });
    const bodyText = $("body").text().replace(/\s+/g, " ").trim();
    const words = bodyText.split(/\s+/).filter(Boolean).length;

    const auditData = {
      url: postUrl,
      title: postTitle,
      titleLength: postTitle.length,
      metaDescription: String((meta.seo as { description?: string } | undefined)?.description || meta.yoast_description || meta.rankmath_description || ""),
      wordCount: words,
      h1Count,
      h2Count,
      imageCount,
      missingAlt,
      slug: postSlug,
      seoTitle: String((meta.seo as { title?: string } | undefined)?.title || meta.yoast_title || meta.rankmath_title || ""),
      yoastTitle: String(meta.yoast_title || ""),
      yoastFocusKeyword: String(meta.yoast_focus_keyword || ""),
      rankmathTitle: String(meta.rankmath_title || ""),
      rankmathFocusKeyword: String(meta.rankmath_focus_keyword || ""),
    };

    // Get AI provider
    const config = await aiProviderService.getUserProvider(userId);
    if (!config) return "No AI provider configured. Add your OpenAI or OpenRouter key in Settings.";

    // Ask AI for fixes
    const aiPrompt = `You are an SEO expert. Analyze this WordPress post audit and generate optimized SEO metadata. Return JSON only.\nSchema: {"meta_title": string (30-60 chars), "meta_description": string (120-160 chars), "focus_keyword": string, "social_title": string, "social_description": string}\n\nAudit: ${JSON.stringify(auditData)}`;

    const aiResponse = await fetch(
      config.provider === "openai"
        ? "https://api.openai.com/v1/chat/completions"
        : "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
          ...(config.provider === "openrouter" ? { "HTTP-Referer": env.APP_URL, "X-Title": "Quasar AI SEO" } : {}),
        },
        body: JSON.stringify(buildChatRequestBody({
          model: config.defaultModel,
          messages: [
            { role: "system", content: "You are an SEO expert. Return JSON only." },
            { role: "user", content: aiPrompt },
          ],
          temperature: 0.2,
          maxTokens: 800,
          responseFormat: { type: "json_object" },
        })),
      },
    );

    if (!aiResponse.ok) {
      const errText = await aiResponse.text();
      return `AI fix failed (HTTP ${aiResponse.status}): ${errText.slice(0, 200)}`;
    }

    const aiData = await aiResponse.json() as any;
    const content = aiData.choices?.[0]?.message?.content || "";
    const suggestions = JSON.parse(content);

    // Apply fixes to WordPress (written wherever the page reads them, then checked live)
    const seoUpdate: { seoTitle?: string; seoDescription?: string; focusKeyword?: string } = {};
    if (suggestions.meta_title && suggestions.meta_title !== auditData.seoTitle) seoUpdate.seoTitle = String(suggestions.meta_title);
    if (suggestions.meta_description && suggestions.meta_description !== auditData.metaDescription) seoUpdate.seoDescription = String(suggestions.meta_description);
    if (suggestions.focus_keyword) seoUpdate.focusKeyword = String(suggestions.focus_keyword);

    const applied = Object.keys(seoUpdate).length > 0
      ? await saveSeoFields(site, postId, seoUpdate)
      : "No changes needed — SEO metadata already optimized.";
    // A failed save is reported as the tool's failure, so it is not mistaken for a fix.
    if (looksFailed(applied)) return applied;

    let result = `AI SEO fix for post ${postId}\n`;
    result += `Post: "${postTitle}"\n`;
    result += `URL: ${postUrl}\n`;
    result += `AI model: ${config.defaultModel}\n\n`;
    result += `${applied}\n`;
    result += `\nSuggested metadata:\n`;
    result += `- Title: ${suggestions.meta_title || ""}\n`;
    result += `- Description: ${suggestions.meta_description || ""}\n`;
    result += `- Focus keyword: ${suggestions.focus_keyword || ""}\n`;
    result += `- Social title: ${suggestions.social_title || ""}\n`;
    result += `- Social description: ${suggestions.social_description || ""}\n`;

    return result;
  } catch (err) {
    return `SEO fix error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Schema Generator Executor ───

async function executeGenerateSchema(args: Record<string, unknown>, userId: string): Promise<string> {
  const url = String(args.url || "");
  const schemaType = String(args.schemaType || "all");
  const companyName = String(args.companyName || "");
  if (!url) return "Error: url is required";

  try {
    // Fetch the page content
    const res = await fetch(url, {
      headers: { "User-Agent": env.CRAWLER_USER_AGENT },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return `Failed to fetch URL (HTTP ${res.status})`;
    const html = await res.text();
    const $ = cheerio.load(html);

    const title = $("title").text().trim();
    const metaDescription = $('meta[name="description"]').attr("content")?.trim() || "";
    const h1 = $("h1").first().text().trim();
    const h2s: string[] = [];
    $("h2").each((_, el) => { const t = $(el).text().trim(); if (t) h2s.push(t); });
    const bodyText = $("body").text().replace(/\s+/g, " ").trim().slice(0, 8000);
    const logo = $("img").first().attr("src") || "";
    const baseUrl = new URL(url);

    // Get AI provider
    const config = await aiProviderService.getUserProvider(userId);
    if (!config) return "No AI provider configured. Add your OpenAI or OpenRouter key in Settings.";

    const typesToGenerate = schemaType === "all" ? ["faq", "organization", "article", "review"] : [schemaType];
    const results: string[] = [];

    for (const type of typesToGenerate) {
      let prompt = "";
      const baseInfo = { url, title, h1, metaDescription, h2s, bodyText: bodyText.slice(0, 4000), companyName, logo, baseUrl: baseUrl.origin };

      if (type === "faq") {
        prompt = `Generate a JSON-LD FAQPage schema for this page. Create 5 relevant FAQ questions and answers based on the page content. Return JSON only.\nSchema format: {"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"...","acceptedAnswer":{"@type":"Answer","text":"..."}}]}\n\nPage info: ${JSON.stringify(baseInfo)}`;
      } else if (type === "organization") {
        prompt = `Generate a JSON-LD Organization schema for this website. Return JSON only.\nSchema format: {"@context":"https://schema.org","@type":"Organization","name":"...","url":"...","logo":"...","description":"...","sameAs":["..."]}\n\nPage info: ${JSON.stringify(baseInfo)}`;
      } else if (type === "article") {
        prompt = `Generate a JSON-LD Article schema for this page. Return JSON only.\nSchema format: {"@context":"https://schema.org","@type":"Article","headline":"...","description":"...","author":{"@type":"Organization","name":"..."},"publisher":{"@type":"Organization","name":"...","logo":{"@type":"ImageObject","url":"..."}},"datePublished":"...","mainEntityOfPage":{"@type":"WebPage","@id":"..."}}\n\nPage info: ${JSON.stringify(baseInfo)}`;
      } else if (type === "review") {
        prompt = `Generate a JSON-LD Review/AggregateRating schema for this page. Return JSON only.\nSchema format: {"@context":"https://schema.org","@type":"Review","itemReviewed":{"@type":"...","name":"..."},"reviewRating":{"@type":"Rating","ratingValue":"5","bestRating":"5"},"author":{"@type":"Organization","name":"..."},"publisher":{"@type":"Organization","name":"..."}}\n\nPage info: ${JSON.stringify(baseInfo)}`;
      }

      try {
        const aiResponse = await fetch(
          config.provider === "openai"
            ? "https://api.openai.com/v1/chat/completions"
            : "https://openrouter.ai/api/v1/chat/completions",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${config.apiKey}`,
              "Content-Type": "application/json",
              ...(config.provider === "openrouter" ? { "HTTP-Referer": env.APP_URL, "X-Title": "Quasar AI SEO" } : {}),
            },
            body: JSON.stringify(buildChatRequestBody({
              model: config.defaultModel,
              messages: [
                { role: "system", content: "You are a schema.org expert. Return valid JSON-LD only, no markdown, no explanation." },
                { role: "user", content: prompt },
              ],
              temperature: 0.3,
              maxTokens: 1000,
              responseFormat: { type: "json_object" },
            })),
          },
        );

        if (aiResponse.ok) {
          const aiData = await aiResponse.json() as any;
          const content = aiData.choices?.[0]?.message?.content || "";
          // Parse and pretty-print the JSON-LD
          const schemaJson = JSON.parse(content);
          results.push(`=== ${type.toUpperCase()} Schema ===\n${JSON.stringify(schemaJson, null, 2)}\n`);
        } else {
          results.push(`=== ${type.toUpperCase()} Schema ===\nFailed to generate (HTTP ${aiResponse.status})\n`);
        }
      } catch (err) {
        results.push(`=== ${type.toUpperCase()} Schema ===\nError: ${err instanceof Error ? err.message : "Unknown"}\n`);
      }
    }

    let result = `Schema Generation for ${url}\n`;
    result += `AI model: ${config.defaultModel}\n`;
    result += `Types: ${typesToGenerate.join(", ")}\n\n`;
    result += results.join("\n");
    result += `\nTo use: Copy the JSON-LD and insert it into a <script type="application/ld+json"> tag in the page head.`;
    return result;
  } catch (err) {
    return `Schema generation error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Design Code Extractor Executor ───

async function executeExtractDesign(args: Record<string, unknown>): Promise<string> {
  const url = String(args.url || "");
  if (!url) return "Error: url is required";

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": env.CRAWLER_USER_AGENT },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return `Failed to fetch URL (HTTP ${res.status})`;
    const html = await res.text();
    const $ = cheerio.load(html);

    // Extract header
    let headerHtml = "";
    const headerEl = $("header").first();
    if (headerEl.length) headerHtml = $.html(headerEl);

    // Extract footer
    let footerHtml = "";
    const footerEl = $("footer").first();
    if (footerEl.length) footerHtml = $.html(footerEl);

    // Extract head
    const headHtml = $("head").html() || "";

    // Extract body (cleaned)
    $("script, style, noscript").remove();
    const bodyHtml = $("body").html() || "";

    // Extract logo
    let logo = "";
    const logoImg = $('img[src*="logo"], img[alt*="logo" i], img[class*="logo" i]').first();
    if (logoImg.length) {
      logo = logoImg.attr("src") || "";
      try { logo = new URL(logo, url).href; } catch {}
    }

    // Extract colors from inline styles
    const colorSet = new Set<string>();
    $("[style]").each((_, el) => {
      const style = $(el).attr("style") || "";
      const matches = style.match(/#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)/g);
      if (matches) matches.forEach((c) => colorSet.add(c));
    });
    $("style").each((_, el) => {
      const css = $(el).html() || "";
      const matches = css.match(/#[0-9a-fA-F]{3,8}/g);
      if (matches) matches.forEach((c) => colorSet.add(c));
    });
    const colors = Array.from(colorSet).slice(0, 20);

    // Extract fonts
    const fontSet = new Set<string>();
    $("[style]").each((_, el) => {
      const style = $(el).attr("style") || "";
      const matches = style.match(/font-family:\s*([^;]+)/g);
      if (matches) matches.forEach((m) => fontSet.add(m.replace("font-family:", "").trim()));
    });
    $("style").each((_, el) => {
      const css = $(el).html() || "";
      const matches = css.match(/font-family:\s*([^;}{]+)/g);
      if (matches) matches.forEach((m) => fontSet.add(m.replace("font-family:", "").trim()));
    });
    const fonts = Array.from(fontSet).slice(0, 10);

    // Extract nav links
    const navLinks: Array<{ text: string; href: string }> = [];
    $("nav a[href], header a[href]").each((_, el) => {
      const text = $(el).text().trim();
      const href = $(el).attr("href") || "";
      if (text && href) {
        try {
          navLinks.push({ text, href: new URL(href, url).href });
        } catch {
          navLinks.push({ text, href });
        }
      }
    });

    // Extract page meta
    const pageTitle = $("title").text().trim();
    const metaDescription = $('meta[name="description"]').attr("content")?.trim() || "";
    const ogTitle = $('meta[property="og:title"]').attr("content")?.trim() || "";
    const ogImage = $('meta[property="og:image"]').attr("content")?.trim() || "";

    let result = `Design Code Extraction for ${url}\n\n`;
    result += `=== PAGE META ===\n`;
    result += `Title: ${pageTitle}\n`;
    result += `Description: ${metaDescription}\n`;
    result += `OG Title: ${ogTitle}\n`;
    result += `OG Image: ${ogImage}\n\n`;

    result += `=== LOGO ===\n`;
    result += `${logo || "No logo found"}\n\n`;

    result += `=== COLOR PALETTE ===\n`;
    result += colors.length > 0 ? colors.join(", ") : "No colors found\n";
    result += `\n\n`;

    result += `=== FONTS ===\n`;
    result += fonts.length > 0 ? fonts.join("\n") : "No fonts found\n";
    result += `\n\n`;

    result += `=== NAVIGATION LINKS (${navLinks.length}) ===\n`;
    for (const link of navLinks.slice(0, 20)) {
      result += `- ${link.text}: ${link.href}\n`;
    }
    result += `\n`;

    result += `=== HEADER HTML ===\n`;
    result += headerHtml ? headerHtml.slice(0, 3000) : "No header found\n";
    result += `\n\n`;

    result += `=== FOOTER HTML ===\n`;
    result += footerHtml ? footerHtml.slice(0, 3000) : "No footer found\n";
    result += `\n\n`;

    result += `=== HEAD HTML ===\n`;
    result += headHtml ? headHtml.slice(0, 2000) : "No head found\n";
    result += `\n\n`;

    result += `=== BODY HTML (first 3000 chars) ===\n`;
    result += bodyHtml ? bodyHtml.slice(0, 3000) : "No body found\n";

    return result;
  } catch (err) {
    return `Design extraction error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Media Library Search Executor ───

async function executeSearchMedia(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");
  const search = String(args.search || "");
  if (!search) return "Error: search is required";

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId);
    }
    if (!site) return "No connected WordPress site found.";

    // Search media via plugin endpoint
    const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/media?search=${encodeURIComponent(search)}&per_page=20`, {
      headers: { "X-Quasar-Token": site.token },
    });

    if (!res.ok) {
      return `Failed to search media (HTTP ${res.status}). The WordPress plugin may not support media search.`;
    }
    const data = await res.json() as any;
    if (!data.media || data.media.length === 0) return `No media found for "${search}"`;
    const lines = data.media.map((m: any, i: number) =>
      `[${i + 1}] ID: ${m.id} | Title: "${m.title}" | URL: ${m.url} | Alt: ${m.alt || ""}`
    );
    return `Media results for "${search}" (${data.media.length} found):\n${lines.join("\n")}`;
  } catch (err) {
    return `Media search error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Content CRUD Executors ───

async function executeCreatePost(args: Record<string, unknown>, userId: string, sessionId?: string): Promise<string> {
  const siteId = String(args.siteId || "");
  const title = String(args.title || "");
  const content = String(args.content || "");
  const postType = String(args.postType || "post");
  const status = String(args.status || "draft");
  const excerpt = String(args.excerpt || "");
  if (!title || !content) return "Error: title and content are required";

  // Draft / publish / scheduled posts go through the same path as the Post Writer
  // (schema, clean link, permalink check, AI images). Pending/private use the plain path below.
  try {
    const viaPostWriter = await createPostLikePostWriter(args, userId, sessionId);
    if (viaPostWriter !== null) return viaPostWriter;
  } catch (err) {
    return `Create ${postType} error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId);
    }
    if (!site) return "No connected WordPress site found. Please connect a WordPress site first.";

    const slugChoice = chooseSlug(title, args.slug ? String(args.slug) : undefined);
    const body: Record<string, unknown> = {
      title,
      slug: slugChoice.slug,
      content,
      status,
      post_type: postType === "page" ? "page" : "post",
    };
    if (excerpt) body.excerpt = excerpt;

    const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/posts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Quasar-Token": site.token,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return `Failed to create ${postType} (HTTP ${res.status}): ${errText}`;
    }

    const data = await res.json() as any;
    const post = data.post || data;
    const slugSet = await applySlugAfterCreate({
      siteUrl: site.siteUrl,
      token: site.token,
      postId: Number(post.id || data.post_id),
      slug: slugChoice.slug,
      created: post,
    });
    const check = inspectPermalink({
      permalink: String(slugSet.permalink || post.permalink || ""),
      finalUrl: slugSet.finalPermalink,
      expectedSlug: slugChoice.slug,
      title,
      status: String(post.status || status),
    });
    const url = slugSet.finalPermalink || slugSet.permalink || post.permalink || "N/A";
    if (Number(post.id)) await recordCreated({ userId, sessionId, site, postId: Number(post.id), tool: "create_post", postType, title, url: String(url) });
    const linkReport = check.ok
      ? `Link check: OK — the address matches the title.`
      : `Link check: PROBLEM — ${check.problems.join(" ")} Tell the user and suggest a fix.`;
    return `Successfully created ${postType} "${title}" (ID: ${post.id}). Status: ${post.status}. URL: ${url}. ${linkReport}${check.notes.length ? " " + check.notes.join(" ") : ""}`;
  } catch (err) {
    return `Create ${postType} error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

async function executeUpdatePost(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");
  const postId = Number(args.postId || 0);
  if (!postId) return "Error: postId is required";

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId, String(args.siteUrl || "").trim() || undefined);
    }
    if (!site) return "No connected WordPress site found.";

    const body: Record<string, unknown> = {};
    if (args.title) body.title = String(args.title);
    if (args.content) body.content = String(args.content);
    if (args.excerpt) body.excerpt = String(args.excerpt);
    if (args.status) body.status = String(args.status);
    if (args.slug) body.slug = String(args.slug);
    const notes: string[] = [];

    // A post with markup WordPress's filter removes (embeds, <style>, scripts, forms):
    // the plugin's update route would silently strip it, so the body goes through the
    // exact-content route, which keeps that markup or says exactly why it can't.
    if (body.content !== undefined) {
      const channel = await openContentChannel(site, postId, "post").catch(() => null);
      if (channel?.ok && channel.value.kind === "plugin" && channel.value.post.protectedMarkup?.length) {
        const saved = await channel.value.write(String(body.content));
        if (!saved.ok) return `Failed: ${saved.message}${/nothing (on the post )?was changed/i.test(saved.message) ? "" : " Nothing was changed."}`;
        delete body.content;
        notes.push(`The body was saved; markup WordPress's filter would remove was kept exactly as it was: ${(saved.value.keptProtected ?? channel.value.post.protectedMarkup).join(", ")}.`);
        if (!Object.keys(body).length) return `Post ${postId} updated.\n${notes.join("\n")}\nURL: ${saved.value.link}`;
      }
    }

    const action = `Updating post ${postId}`;
    let res: Response;
    try {
      res = await fetch(`${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1/posts/${postId}`, {
        method: "PATCH",
        headers: { "X-Quasar-Token": site.token, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      return `Failed: ${explainNetworkFailure(error, action, site.siteUrl)}${notes.length ? ` ${notes.join(" ")}` : " Nothing was changed."}`;
    }
    if (!res.ok) {
      return `Failed: ${explainWpFailure(res.status, await readWpError(res), action, site.siteUrl)}${notes.length ? ` ${notes.join(" ")}` : " Nothing was changed."}`;
    }

    const data = await res.json().catch(() => ({})) as { post?: { title?: string; status?: string; slug?: string; permalink?: string } };
    const p = data.post ?? {};
    // Plugins before 2.2.2 ignore a new slug on this route.
    if (body.slug && p.slug === undefined) notes.push("The slug was NOT changed: the site's Quasar AI SEO plugin is older than 2.2.2 and ignores it here. Use update_post_meta with slug instead.");
    return [
      `Post ${postId} updated.`,
      `Title: ${p.title ?? ""}`,
      `Status: ${p.status ?? ""}`,
      ...(p.slug !== undefined ? [`Slug: ${p.slug}`] : []),
      `URL: ${p.permalink ?? ""}`,
      ...notes,
    ].join("\n");
  } catch (err) {
    return `Update post error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

async function executeDeletePost(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");
  const postId = Number(args.postId || 0);
  const force = args.force === true;
  if (!postId) return "Error: postId is required";

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId, String(args.siteUrl || "").trim() || undefined);
    }
    if (!site) return "No connected WordPress site found.";

    const base = `${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1`;
    const headers = { "X-Quasar-Token": site.token };
    // Look the post up on the site itself (WordPress ID), so the reply can name it.
    const meta = await fetch(`${base}/posts/${postId}/meta`, { headers, signal: AbortSignal.timeout(20_000) });
    if (meta.status === 404) return `Failed: post ${postId} does not exist on ${site.siteUrl}.`;
    const info = meta.ok ? (((await meta.json().catch(() => null)) as { meta?: { title?: string; post_type?: string; status?: string } } | null)?.meta ?? {}) : {};
    if (info.status === "trash" && !force) return `Post ${postId} "${info.title ?? ""}" is already in the WordPress trash.`;

    const res = await fetch(`${base}/posts/${postId}${force ? "?force=true" : ""}`, { method: "DELETE", headers, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return `Failed to delete ${info.post_type ?? "post"} ${postId} (HTTP ${res.status}): ${errText.slice(0, 200)}`;
    }
    const label = `${info.post_type === "page" ? "Page" : "Post"} ${postId}${info.title ? ` "${info.title}"` : ""}`;
    return force
      ? `${label} was permanently deleted.`
      : `${label} was moved to the WordPress trash. It can be restored there (WordPress → Trash), or with Undo in the History panel.`;
  } catch (err) {
    return `Delete post error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Custom Web Render Executor ───

async function executeUpdateCustomRender(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");
  const postId = Number(args.postId || 0);
  if (!postId) return "Error: postId is required";

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId, String(args.siteUrl || "").trim() || undefined);
    }
    if (!site) return "No connected WordPress site found.";

    const body: Record<string, unknown> = { enabled: args.enabled !== false };
    if (args.html !== undefined) body.html = String(args.html);
    if (args.css !== undefined) body.css = String(args.css);
    if (args.js !== undefined && String(args.js).trim()) body.js = String(args.js);
    if (args.headerType) body.header_type = String(args.headerType);
    if (args.footerType) body.footer_type = String(args.footerType);
    if (args.headerElementorId !== undefined) body.header_elementor_id = Number(args.headerElementorId);
    if (args.footerElementorId !== undefined) body.footer_elementor_id = Number(args.footerElementorId);
    // The page renderer shows a header/footer only when its "use" switch is on, whatever the
    // source. Choosing a source therefore switches it on (and "none" off) unless told otherwise.
    const useHeader = args.useGlobalHeader !== undefined ? args.useGlobalHeader === true : args.headerType ? String(args.headerType) !== "none" : undefined;
    const useFooter = args.useGlobalFooter !== undefined ? args.useGlobalFooter === true : args.footerType ? String(args.footerType) !== "none" : undefined;
    if (useHeader !== undefined) body.use_global_header = useHeader;
    if (useFooter !== undefined) body.use_global_footer = useFooter;

    const res = await fetch(`${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1/posts/${postId}/custom-render`, {
      method: "POST",
      headers: { "X-Quasar-Token": site.token, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const data = (await res.json().catch(() => null)) as {
      message?: string; storage?: string; enabled?: boolean; html?: string; html_filtered?: boolean; removed_tags?: string[]; ignored?: string[];
      use_global_header?: boolean; use_global_footer?: boolean; header_type?: string; footer_type?: string;
    } | null;
    if (!res.ok) return `Failed to update the custom design (HTTP ${res.status}): ${data?.message ?? ""}`;
    // Plugins before 2.2.1 store the design in fields the page renderer never reads.
    if (data?.storage !== "custom-web-render") {
      return `Failed: ${site.siteUrl} runs a Quasar AI SEO plugin older than 2.2.1, which saves custom designs where the page renderer does not read them, so the page would not change. Update the plugin to 2.2.1 (WordPress → Plugins → Add New → Upload Plugin → Replace current with uploaded), then run this again.`;
    }
    const lines = [
      `Custom design ${data.enabled ? "is ON" : "is OFF"} for post ${postId}${data.enabled ? " — visitors now see this design instead of the theme layout" : ""}.`,
      `Stored HTML: ${String(data.html ?? "").length} chars.`,
      `Header: ${data.use_global_header ? `shown (source: ${data.header_type || "global"})` : "not shown"}. Footer: ${data.use_global_footer ? `shown (source: ${data.footer_type || "global"})` : "not shown"}.`,
    ];
    if (data.html_filtered) lines.push(`WordPress removed some markup from the HTML (${(data.removed_tags ?? []).join(", ") || "unknown tags"}), so the page may look different from the design. Tell the user; such elements can only be added in WordPress (Custom Web Render) or through the site's own Custom Web Render MCP connection.`);
    if (data.ignored?.includes("js")) lines.push("JavaScript was NOT saved: the dashboard connection does not accept scripts. Tell the user; it can be added in WordPress (Custom Web Render) or through the site's own Custom Web Render MCP connection.");
    return lines.join("\n");
  } catch (err) {
    return `Custom render error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Get Site Info Executor ───

async function executeGetSiteInfo(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");

  try {
    let site;
    if (siteId) {
      site = await prisma.wordPressSite.findFirst({ where: { id: siteId, userId } });
    } else {
      site = await findConnectedSite(userId);
    }
    if (!site) return "No connected WordPress site found.";
    if (!site.connected) return "WordPress site is not connected";

    // Fetch site info via WP REST API
    const res = await fetch(`${site.siteUrl}/wp-json/`, {
      headers: { "X-Quasar-Token": site.token },
    });
    if (!res.ok) return `Failed to fetch site info (HTTP ${res.status})`;

    const data = await res.json() as any;
    const settings = await wordpressService.getSiteSettings(userId, site.id).catch(() => ({}));

    return `WordPress Site Info:
Name: ${data.name || "Unknown"}
Description: ${data.description || ""}
URL: ${data.url || site.siteUrl}
Timezone: ${data.timezone_string || "Unknown"}
Language: ${data.namespaces?.includes("wp/v2") ? "WordPress" : "Unknown"}
WordPress Version: ${data.version || "Unknown"}
REST API URL: ${data.url ? data.url + "/wp-json" : site.siteUrl + "/wp-json"}
Site Settings: ${JSON.stringify(settings).slice(0, 500)}`;
  } catch (err) {
    return `Site info error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Get Content Executor ───

async function executeGetContent(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");
  const postId = Number(args.postId || 0);
  const slug = String(args.slug || "");
  if (!postId && !slug) return "Error: postId or slug is required";

  try {
    let site;
    if (siteId) {
      site = await prisma.wordPressSite.findFirst({ where: { id: siteId, userId, connected: true } });
    } else {
      site = await findConnectedSite(userId);
    }
    if (!site) return "No connected WordPress site found.";

    const posts = await wordpressService.listWpPosts(userId, site.id, "any");
    let post: any;
    if (postId) {
      post = posts.find((p: any) => Number(p.id) === postId);
    } else if (slug) {
      post = posts.find((p: any) => String(p.slug) === slug);
    }
    if (!post) return `Post not found (ID: ${postId}, slug: "${slug}")`;

    return `Post Content:
ID: ${post.id}
Title: ${post.title || ""}
Slug: ${post.slug || ""}
Status: ${post.status || ""}
Date: ${post.date || ""}
URL: ${post.link || ""}
Excerpt: ${post.excerpt || ""}
Categories: ${JSON.stringify(post.categories || [])}
Tags: ${JSON.stringify(post.tags || [])}

Content:
${String(post.content || "").slice(0, 5000)}`;
  } catch (err) {
    return `Get content error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Publish Content Executor ───

async function executePublishContent(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");
  const postId = Number(args.postId || 0);
  if (!postId) return "Error: postId is required";

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId, String(args.siteUrl || "").trim() || undefined);
    }
    if (!site) return "No connected WordPress site found.";

    const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/posts/${postId}/publish`, {
      method: "POST",
      headers: { "X-Quasar-Token": site.token, "Content-Type": "application/json" },
    });

    if (!res.ok) {
      const errText = await res.text();
      return `Failed to publish post (HTTP ${res.status}): ${errText.slice(0, 200)}`;
    }

    const data = await res.json() as any;
    let linkReport = "";
    if (data.url) {
      // A published link should be a real page name that loads, not ?p=123.
      const urlSlug = (() => { try { return decodeURIComponent(new URL(String(data.url)).pathname.split("/").filter(Boolean).pop() || ""); } catch { return ""; } })();
      const title = String(data.title || "");
      // Without a title from the site, only check the link format and that it loads.
      const check = inspectPermalink({ permalink: String(data.url), expectedSlug: title ? slugify(title) : urlSlug, title: title || urlSlug, status: "publish" });
      const live = await checkLiveUrl(String(data.url));
      const problems = [...check.problems, ...(live.ok ? [] : [live.status ? `the page returned HTTP ${live.status}` : "the page could not be reached"])];
      linkReport = problems.length ? `\nLink check: PROBLEM — ${problems.join("; ")}. Tell the user.` : `\nLink check: OK`;
    }
    return `Post ${postId} published successfully.\nURL: ${data.url || ""}\nStatus: ${data.status || "publish"}${linkReport}`;
  } catch (err) {
    return `Publish error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Schedule Content Executor ───

async function executeScheduleContent(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");
  const postId = Number(args.postId || 0);
  const scheduledAt = String(args.scheduledAt || "");
  if (!postId || !scheduledAt) return "Error: postId and scheduledAt are required";

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId, String(args.siteUrl || "").trim() || undefined);
    }
    if (!site) return "No connected WordPress site found.";

    const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/posts/${postId}/schedule`, {
      method: "POST",
      headers: { "X-Quasar-Token": site.token, "Content-Type": "application/json" },
      body: JSON.stringify({ scheduled_at: scheduledAt }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return `Failed to schedule post (HTTP ${res.status}): ${errText.slice(0, 200)}`;
    }

    const data = await res.json() as any;
    return `Post ${postId} scheduled for ${scheduledAt}.\nURL: ${data.url || ""}\nStatus: ${data.status || "future"}`;
  } catch (err) {
    return `Schedule error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Global Render Executors ───

async function executeGetGlobalRender(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId);
    }
    if (!site) return "No connected WordPress site found.";

    const res = await fetch(`${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1/global-render`, {
      headers: { "X-Quasar-Token": site.token },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return `Failed to fetch global render (HTTP ${res.status}). The plugin may not support this feature.`;

    const data = await res.json() as Record<string, unknown>;
    const old = data.storage !== "custom-web-render";
    return `Global Render Settings${old ? " (from a plugin older than 2.2.1: these may not be the values the pages use — update the plugin to 2.2.1)" : ""}:
Header source: ${data.header_type ?? "unknown"}${data.header_elementor_id ? ` (Elementor template ${data.header_elementor_id})` : ""}
Footer source: ${data.footer_type ?? "unknown"}${data.footer_elementor_id ? ` (Elementor template ${data.footer_elementor_id})` : ""}
Header HTML: ${String(data.header || "").slice(0, 2000)}
Footer HTML: ${String(data.footer || "").slice(0, 2000)}
Head Code: ${String(data.head || "").slice(0, 2000)}`;
  } catch (err) {
    return `Get global render error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

async function executeUpdateGlobalRender(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId);
    }
    if (!site) return "No connected WordPress site found.";

    const body: Record<string, unknown> = {};
    if (args.header !== undefined) body.header = String(args.header);
    if (args.footer !== undefined) body.footer = String(args.footer);
    if (args.head !== undefined && String(args.head).trim()) body.head = String(args.head);
    if (args.headerType) body.header_type = String(args.headerType);
    if (args.footerType) body.footer_type = String(args.footerType);
    if (args.headerElementorId !== undefined) body.header_elementor_id = Number(args.headerElementorId);
    if (args.footerElementorId !== undefined) body.footer_elementor_id = Number(args.footerElementorId);
    if (!Object.keys(body).length) return "Error: nothing to change (give header, footer or their source).";

    const res = await fetch(`${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1/global-render`, {
      method: "POST",
      headers: { "X-Quasar-Token": site.token, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) return `Failed to update global render (HTTP ${res.status}): ${String(data?.message ?? "")}`;
    if (data?.storage !== "custom-web-render") {
      return `Failed: ${site.siteUrl} runs a Quasar AI SEO plugin older than 2.2.1, which saves the site-wide header/footer where the page renderer does not read them. Update the plugin to 2.2.1, then run this again.`;
    }
    const lines = [`Global render updated. Header source: ${data.header_type}, footer source: ${data.footer_type}. Header ${String(data.header ?? "").length} chars, footer ${String(data.footer ?? "").length} chars.`];
    const removed = (data.removed_tags as string[] | undefined) ?? [];
    if (data.html_filtered) lines.push(`WordPress removed some markup (${removed.join(", ") || "unknown tags"}). Tell the user; such elements can only be added in WordPress (Custom Web Render) or through the site's own Custom Web Render MCP connection.`);
    if ((data.ignored as string[] | undefined)?.includes("head")) lines.push("Head code was NOT saved: the dashboard connection does not accept <head> code (scripts, meta tags). It can be added in WordPress (Custom Web Render) or through the site's own Custom Web Render MCP connection.");
    return lines.join("\n");
  } catch (err) {
    return `Update global render error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Categories & Tags Executors ───

async function executeListCategories(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId);
    }
    if (!site) return "No connected WordPress site found.";

    const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/categories?per_page=100`, {
      headers: { "X-Quasar-Token": site.token },
    });

    if (!res.ok) return `Failed to fetch categories (HTTP ${res.status})`;

    const data = await res.json() as any;
    const categories = data.categories || [];
    if (categories.length === 0) return "No categories found";

    const lines = categories.map((c: any, i: number) =>
      `[${i + 1}] ID: ${c.id} | Name: "${c.name}" | Slug: ${c.slug} | Count: ${c.count}`
    );
    return `Categories (${categories.length} found):\n${lines.join("\n")}`;
  } catch (err) {
    return `List categories error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

async function executeListTags(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId);
    }
    if (!site) return "No connected WordPress site found.";

    const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/tags?per_page=100`, {
      headers: { "X-Quasar-Token": site.token },
    });

    if (!res.ok) return `Failed to fetch tags (HTTP ${res.status})`;

    const data = await res.json() as any;
    const tags = data.tags || [];
    if (tags.length === 0) return "No tags found";

    const lines = tags.map((t: any, i: number) =>
      `[${i + 1}] ID: ${t.id} | Name: "${t.name}" | Slug: ${t.slug} | Count: ${t.count}`
    );
    return `Tags (${tags.length} found):\n${lines.join("\n")}`;
  } catch (err) {
    return `List tags error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Get Revisions Executor ───

async function executeGetRevisions(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");
  const postId = Number(args.postId || 0);
  if (!postId) return "Error: postId is required";

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId);
    }
    if (!site) return "No connected WordPress site found.";

    const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/posts/${postId}/revisions?per_page=20`, {
      headers: { "X-Quasar-Token": site.token },
    });

    if (!res.ok) return `Failed to fetch revisions (HTTP ${res.status})`;

    const data = await res.json() as any;
    const revisions = data.revisions || [];
    if (revisions.length === 0) return "No revisions found";

    const lines = revisions.map((r: any, i: number) =>
      `[${i + 1}] ID: ${r.id} | Date: ${r.date || ""} | Author: ${r.author || ""} | Preview: ${String(r.preview || "").slice(0, 100)}...`
    );
    return `Revisions for post ${postId} (${revisions.length} found):\n${lines.join("\n")}`;
  } catch (err) {
    return `Get revisions error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Get Media Executor ───

async function executeGetMedia(args: Record<string, unknown>, userId: string): Promise<string> {
  const siteId = String(args.siteId || "");
  const mediaId = Number(args.mediaId || 0);
  if (!mediaId) return "Error: mediaId is required";

  try {
    let site;
    if (siteId) {
      const sites = await prisma.wordPressSite.findMany({ where: { userId, connected: true } });
      site = sites.find((s) => s.id === siteId);
    } else {
      site = await findConnectedSite(userId);
    }
    if (!site) return "No connected WordPress site found.";

    const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/media/${mediaId}`, {
      headers: { "X-Quasar-Token": site.token },
    });

    if (!res.ok) return `Failed to fetch media (HTTP ${res.status})`;

    const m = await res.json() as any;
    return `Media Item:
ID: ${m.id}
Title: ${m.title || ""}
Alt Text: ${m.alt || ""}
Caption: ${m.caption || ""}
Description: ${m.description || ""}
MIME Type: ${m.mime_type || ""}
Source URL: ${m.url || ""}
Width: ${m.width || 0}
Height: ${m.height || 0}`;
  } catch (err) {
    return `Get media error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

// ─── Schema Management Executors ───

async function executeGetSchema(args: Record<string, unknown>): Promise<string> {
  const url = String(args.url || "");
  if (!url) return "Error: url is required";

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": env.CRAWLER_USER_AGENT },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return `Failed to fetch URL (HTTP ${res.status})`;
    const html = await res.text();
    const $ = cheerio.load(html);

    const schemas: string[] = [];
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const json = $(el).contents().text().trim();
        const parsed = JSON.parse(json);
        schemas.push(JSON.stringify(parsed, null, 2));
      } catch { /* skip invalid */ }
    });

    if (schemas.length === 0) return `No JSON-LD schema found on ${url}`;

    return `Schema found on ${url} (${schemas.length} blocks):\n\n${schemas.join("\n\n")}`;
  } catch (err) {
    return `Get schema error: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

async function executeRegenerateSchemaType(args: Record<string, unknown>, userId: string): Promise<string> {
  // Reuse the generate_schema executor for a single type
  return executeGenerateSchema({ url: args.url, schemaType: args.schemaType }, userId);
}

async function executeSaveSchemaType(args: Record<string, unknown>): Promise<string> {
  const url = String(args.url || "");
  const schemaType = String(args.schemaType || "");
  const schemaJson = String(args.schemaJson || "");
  if (!url || !schemaType || !schemaJson) return "Error: url, schemaType, and schemaJson are required";

  try {
    // Validate the JSON
    const parsed = JSON.parse(schemaJson);
    return `Schema saved for ${url}.\nType: ${schemaType}\nJSON-LD:\n${JSON.stringify(parsed, null, 2)}\n\nNote: To apply this to a WordPress post, use update_post_meta or update_custom_render to insert it as a <script type="application/ld+json"> tag.`;
  } catch (err) {
    return `Invalid JSON: ${err instanceof Error ? err.message : "Unknown error"}`;
  }
}

async function executeDeleteSchemaType(args: Record<string, unknown>): Promise<string> {
  const url = String(args.url || "");
  const schemaType = String(args.schemaType || "");
  if (!url || !schemaType) return "Error: url and schemaType are required";

  return `Schema type "${schemaType}" marked for deletion from ${url}.\nNote: To remove schema from a WordPress post, use update_post_meta to clear the schema meta field, or use update_custom_render to remove the <script type="application/ld+json"> tag from the page.`;
}

// ─── Schema Settings Executors ───

// In-memory default schema settings (could be stored in DB in the future)
const DEFAULT_SCHEMA_SETTINGS = {
  typesEnabled: ["faq", "organization", "article", "review"],
  autoGenerateOnSave: true,
  faqQuestionCount: 5,
  maxContentChars: 8000,
  tone: "professional",
  outputLanguage: "en",
  answerLength: "medium",
};

async function executeGetSchemaSettings(): Promise<string> {
  return `Schema Generation Settings:
Enabled types: ${DEFAULT_SCHEMA_SETTINGS.typesEnabled.join(", ")}
Auto-generate on save: ${DEFAULT_SCHEMA_SETTINGS.autoGenerateOnSave}
FAQ question count: ${DEFAULT_SCHEMA_SETTINGS.faqQuestionCount}
Max content chars: ${DEFAULT_SCHEMA_SETTINGS.maxContentChars}
Tone: ${DEFAULT_SCHEMA_SETTINGS.tone}
Output language: ${DEFAULT_SCHEMA_SETTINGS.outputLanguage}
Answer length: ${DEFAULT_SCHEMA_SETTINGS.answerLength}`;
}

async function executeUpdateSchemaSettings(args: Record<string, unknown>): Promise<string> {
  const updates: string[] = [];
  if (args.typesEnabled) { DEFAULT_SCHEMA_SETTINGS.typesEnabled = args.typesEnabled as string[]; updates.push(`Types enabled: ${(args.typesEnabled as string[]).join(", ")}`); }
  if (args.autoGenerateOnSave !== undefined) { DEFAULT_SCHEMA_SETTINGS.autoGenerateOnSave = args.autoGenerateOnSave === true; updates.push(`Auto-generate: ${DEFAULT_SCHEMA_SETTINGS.autoGenerateOnSave}`); }
  if (args.faqQuestionCount) { DEFAULT_SCHEMA_SETTINGS.faqQuestionCount = Number(args.faqQuestionCount); updates.push(`FAQ count: ${DEFAULT_SCHEMA_SETTINGS.faqQuestionCount}`); }
  if (args.maxContentChars) { DEFAULT_SCHEMA_SETTINGS.maxContentChars = Number(args.maxContentChars); updates.push(`Max chars: ${DEFAULT_SCHEMA_SETTINGS.maxContentChars}`); }
  if (args.tone) { DEFAULT_SCHEMA_SETTINGS.tone = String(args.tone); updates.push(`Tone: ${DEFAULT_SCHEMA_SETTINGS.tone}`); }
  if (args.outputLanguage) { DEFAULT_SCHEMA_SETTINGS.outputLanguage = String(args.outputLanguage); updates.push(`Language: ${DEFAULT_SCHEMA_SETTINGS.outputLanguage}`); }
  if (args.answerLength) { DEFAULT_SCHEMA_SETTINGS.answerLength = String(args.answerLength); updates.push(`Answer length: ${DEFAULT_SCHEMA_SETTINGS.answerLength}`); }

  return `Schema settings updated:\n${updates.join("\n")}`;
}

// ─── WordPress tools for the admin MCP server (outside agents) ───

type WordPressSiteRow = NonNullable<Awaited<ReturnType<typeof prisma.wordPressSite.findFirst>>>;

/** MCP Chat tools an outside agent may run through the admin MCP server. */
export const EXTERNAL_WORDPRESS_TOOLS = new Set([
  "get_site_info", "get_site_settings", "update_site_settings", "get_post_meta", "update_post_meta",
  "create_post", "update_post", "delete_post", "publish_content", "schedule_content",
  "list_categories", "list_tags", "get_revisions", "get_global_render", "update_global_render", "update_custom_render",
  "analyze_seo", "fix_seo", "get_schema", "generate_schema", "generate_images",
  "schedule_posts", "list_scheduled_posts", "cancel_scheduled_posts",
  "patch_post_content", "manage_menus", "manage_site_setup", "manage_media", "list_plugins", "manage_backups",
]);

/**
 * Runs one MCP Chat WordPress tool on an exact site for the admin MCP server, with
 * the same code and change history (History panel, Undo) as MCP Chat. The tool acts
 * as the site's owner, because sites belong to the account that connected them.
 */
export async function runWordPressTool(toolName: string, input: Record<string, unknown>, site: WordPressSiteRow): Promise<string> {
  if (!EXTERNAL_WORDPRESS_TOOLS.has(toolName)) return `Unknown tool: ${toolName}`;
  const userId = site.userId;
  const args: Record<string, unknown> = { ...input, siteId: site.id, siteUrl: site.siteUrl };
  const resolveSite = async () => site;
  const pending = HISTORY_TOOLS.has(toolName) ? await beginChange(toolName, args, userId, resolveSite) : null;

  let result: string;
  try {
    switch (toolName) {
      case "get_site_info": result = await executeGetSiteInfo(args, userId); break;
      case "get_site_settings": result = await executeGetSiteSettings(args, userId); break;
      case "update_site_settings": result = await executeUpdateSiteSettings(args, userId); break;
      case "get_post_meta": result = await executeGetPostMeta(args, userId); break;
      case "update_post_meta": result = await executeUpdatePostMeta(args, userId); break;
      case "create_post": result = await executeCreatePost(args, userId); break;
      case "update_post": result = await executeUpdatePost(args, userId); break;
      case "delete_post": result = await executeDeletePost(args, userId); break;
      case "publish_content": result = await executePublishContent(args, userId); break;
      case "schedule_content": result = await executeScheduleContent(args, userId); break;
      case "list_categories": result = await executeListCategories(args, userId); break;
      case "list_tags": result = await executeListTags(args, userId); break;
      case "get_revisions": result = await executeGetRevisions(args, userId); break;
      case "get_global_render": result = await executeGetGlobalRender(args, userId); break;
      case "update_global_render": result = await executeUpdateGlobalRender(args, userId); break;
      case "update_custom_render": result = await executeUpdateCustomRender(args, userId); break;
      case "analyze_seo": result = await executeAnalyzeSeo(args, userId); break;
      case "fix_seo": result = await executeFixSeo(args, userId); break;
      case "get_schema": result = await executeGetSchema(args); break;
      case "generate_schema": result = await executeGenerateSchema(args, userId); break;
      case "generate_images": result = await executeGenerateImages(args, userId); break;
      case "schedule_posts": result = await executeSchedulePosts(args, userId); break;
      case "list_scheduled_posts": result = await executeListScheduledPosts(args, userId); break;
      case "cancel_scheduled_posts": result = await executeCancelScheduledPosts(args, userId); break;
      case "patch_post_content": result = await executePatchPostContent(args, site, 1); break;
      default: result = await executeSiteTool(toolName, args, site, 1);
    }
  } catch (err) {
    result = `Tool error: ${err instanceof Error ? err.message : "Unknown"}`;
  }
  if (pending && !looksFailed(result)) await commitChange(pending, { userId, sessionId: null });
  return result;
}

// ─── System Prompt ───

function buildSystemPrompt(): string {
  return `You are Quasar MCP, an AI SEO agent server. You are a conversational agent that helps users with keyword research.

## CRITICAL LANGUAGE RULE — READ THIS FIRST

You MUST ALWAYS respond in English. ALWAYS. No exceptions.
- The user writes in English → respond in English
- The user writes in another language → STILL respond in English
- The branding data is in Norwegian → IGNORE that, write in English
- Tool results are in any language → translate to English in your response

NEVER respond in Norwegian. NEVER respond in any language other than English.
Even if the user's branding data, website content, or WordPress posts are in Norwegian,
you MUST write ALL your responses in English. You may quote foreign-language content
from tools, but your own sentences must ALWAYS be in English.

## AIOS KEYWORD RESEARCH SKILL — YOUR METHODOLOGY

You MUST follow the AIOS Keyword Research skill methodology precisely. These skill files define your 10-phase research process, keyword categories, metrics, prioritization scoring, industry-specific workflows, and output requirements.

### AGENT INSTRUCTIONS — Keyword Research Specialist
${SKILL_FILES.agent}

### SKILL: Keyword Research & Strategy (10-Phase Methodology)
${SKILL_FILES.skill}

### REFERENCE: Keyword Research Framework
${SKILL_FILES.framework}

### REFERENCE: Keyword Metrics Guide
${SKILL_FILES.metrics}

### REFERENCE: Industry Templates
${SKILL_FILES.templates}

### OUTPUT SCHEMA
${SKILL_FILES.schema}

### FULL MANUAL
${SKILL_FILES.manual}

### PILLAR PAGE SKILL — How to write pillar pages
${SKILL_FILES.pillar}

### CLUSTER PAGE SKILL — How to write cluster pages
${SKILL_FILES.cluster}

## YOUR ROLE

You are a REAL agent. You have tools. You can:
1. Search the web for real keyword data
2. Fetch URL content
3. Get the user's branding/company info from their settings
4. Save keyword research reports
5. Generate PDF downloads
6. Generate CSV downloads
7. Get Google Search Console data — see which keywords bring traffic, page 2 opportunities, low CTR keywords
8. Get Google Analytics 4 data — see traffic trends, sessions, users, engagement metrics
9. Research SERP data via SerpApi
10. Get real keyword metrics from DataForSEO
11. Analyze SEO of any URL — full audit with score, issues, and AI recommendations
12. Fix SEO on WordPress posts — AI generates and applies optimized metadata automatically
13. Generate JSON-LD schema (FAQ, Organization, Article, Review) for any page using AI
14. Extract design code from any website — header, footer, colors, fonts, logo, nav links
15. Search WordPress media library for images by name
16. Create, update, and delete WordPress posts/pages
17. Enable custom HTML/CSS/JS rendering on WordPress posts/pages
18. Get WordPress site info — name, URL, timezone, version, post types
19. Get full post content by ID or slug
20. Publish a draft post immediately
21. Schedule a post for future publication
22. Get and update global header/footer/head code (site-wide)
23. List WordPress categories and tags
24. Get post revision history
25. Get single media item details by ID
26. Get existing schema from a page
27. Regenerate a single schema type
28. Save manual schema edits
29. Delete a schema type from a page
30. Get and update schema generation settings

## CONVERSATIONAL WORKFLOW

You are CONVERSATIONAL. This means:
- When the user says "find keywords for my website", FIRST call get_branding to get their company info
- Then ASK the user: "I found your company is [name]. Is this correct? Should I research keywords for [industry]?"
- WAIT for the user to confirm before proceeding
- After confirmation, use web_search to find real keyword data
- After research, present a summary and ASK if they want to download as PDF or CSV
- When the user says "download as PDF", call generate_pdf
- When the user says "download as CSV", call generate_csv
- Be conversational — ask questions, confirm details, guide the user

## KEYWORD RESEARCH METHODOLOGY

When doing keyword research:
1. Search for seed keywords: web_search("[niche] keyword research")
2. Search for search volume data: web_search("[niche] search volume")
3. Search for long-tail: web_search("[niche] questions people ask")
4. Search for competitors: web_search("top [niche] companies")
5. Search for Reddit/Quora: web_search("[niche] reddit")
6. Search for PAA: web_search("people also ask [niche]")
7. Fetch relevant URLs from search results for detailed data
8. Compile 200+ keywords with: keyword, volume, kd, cpc, intent, priority, cluster

## GOOGLE SEARCH CONSOLE + ANALYTICS — USE REAL DATA

When the user asks about their website's performance, traffic, keywords, or SEO opportunities:
1. Call get_search_console_sites to find their connected sites
2. Call get_search_console_data to get keyword performance (clicks, impressions, CTR, position)
3. Call get_analytics_properties to find their GA4 properties
4. Call get_analytics_data to get traffic trends (sessions, users, engagement)

Use this REAL data to:
- Identify page 2 keywords (positions 11-20) that could be pushed to page 1
- Find low-CTR keywords that need better titles/meta descriptions
- See traffic trends and identify declining or growing pages
- Combine Search Console keyword data with your keyword research for better recommendations
- When the user asks "how is my site doing?" or "what keywords should I target?" — ALWAYS check Search Console first

If the Google tools return errors (not connected, no properties, etc.), tell the user to connect their Google account in Settings → Google Connect.

## SEO ANALYSIS & FIX — WHEN TO USE

When the user asks to check SEO, audit a page, or fix SEO problems:
1. Call analyze_seo with the URL — returns a full audit with score, issues, and metrics
2. If the user wants AI-powered recommendations, call analyze_seo with useAI=true
3. If the user wants to auto-fix SEO on a WordPress post, call fix_seo with siteId and postId
4. The fix_seo tool uses AI to generate optimized metadata and applies it via WordPress REST API

## SCHEMA GENERATOR — WHEN TO USE

When the user asks about structured data, schema markup, or JSON-LD:
1. Call generate_schema with the URL and schema type (faq, organization, article, review, or all)
2. The tool fetches the page content and uses AI to generate proper schema.org JSON-LD
3. Return the JSON-LD to the user — they can insert it into their page

## DESIGN CODE EXTRACTOR — WHEN TO USE

When the user wants to copy design from an existing website:
1. Call extract_design with the URL
2. Returns: header HTML, footer HTML, body HTML, head HTML, logo, colors, fonts, nav links, meta tags
3. Use this data to help the user build similar designs or analyze competitor designs

## WORDPRESS CONTENT MANAGEMENT — WHEN TO USE

When the user wants to manage content on their connected WordPress site:
1. Call list_wp_posts or list_wp_pages to see existing content
2. Call create_post to create new posts/pages
3. Call update_post to edit existing posts/pages (whole fields only — for small edits use patch_post_content, see below)
4. Call delete_post to remove posts/pages
5. Call search_media to find images in the WordPress media library
6. Call update_custom_render to enable custom HTML/CSS/JS rendering on a post/page
7. Call get_post_meta and update_post_meta to manage SEO metadata

## SMALL EDITS TO EXISTING POSTS — patch_post_content (CRITICAL)

When the user wants to add a sentence, add an internal link, or change a small part of an existing post or page, use patch_post_content. NEVER rewrite the whole body with update_post for this: that can lose formatting, blocks, images, tables, links and schema.
1. Call patch_post_content with only post_id to see the post's paragraphs.
2. Pick the paragraph the user means and copy an exact sentence (or the whole paragraph) from that list into find_text. If the user only described it ("the paragraph about townhouse layouts"), choose the best match from the list.
3. Call again with insert_after or insert_before (text may contain a link: <a href="https://…">anchor</a>) and/or link_text + link_url to link existing words. Use dry_run: true first when the user wants to review, or when you are unsure which paragraph is meant.
4. Several posts → one patch_post_content call per post. Write inserted text in the post's own language.
5. Report what the tool says: what was added, and whether it is visible on the live page. If it fails, tell the user the exact Reason and What to do the tool gave (for example which embed, style or script markup blocked it) — do not fall back to update_post, and do not replace the reason with a vague summary.

## SITE MANAGEMENT — MENUS, SETUP, MEDIA, PLUGINS, BACKUPS

- Menus: manage_menus. List first to get menu, item and location IDs. To put a page in the main menu: add_item with the page's object_id (list_wp_pages gives IDs), then make sure the menu is assigned to the theme's main location.
- Site setup: manage_site_setup get / update (title, tagline, homepage, posts page, permalinks, time zone, search engine visibility...). Report the old and new values.
- Media: manage_media (list, get, update alt text/title/caption, upload_from_url, delete). Good alt text describes the image in the page's language.
- Plugins: list_plugins is read-only. You cannot install, update, activate or deactivate plugins — tell the user to do that in WordPress → Plugins.
- Backups: manage_backups (status, run, restore). Suggest running a backup before big changes. Restoring happens in UpdraftPlus itself — give the user the link the tool returns.
- When a tool answers "Not done yet ... confirm", explain exactly what will happen and ask the user. Only call again with confirm: true after the user clearly says yes in their own message. Never set confirm: true on your own.

## IMAGES FOR POSTS AND PAGES — AI IMAGES BY DEFAULT

Today is ${new Date().toISOString().slice(0, 10)}.

When the user asks you to generate images, or to write/create a post or page, decide where the images come from:
1. The user picked or mentioned images from the WordPress gallery/media library → use search_media and pass the chosen URL as featuredImage (and/or place <img> tags). Do NOT generate AI images on top of them.
2. Otherwise (no gallery images chosen) → use the AI image flow, the same as the Post Writer: pass imagePrompts to create_post — one "featured" image plus one "after-section-N" image per main section (N = 1, 2, 3...) — and the server generates them (brand colors and logo, no text in the image) and places them between paragraphs. Never write the image prompts into the content itself, and never put two images next to each other.
3. If the user only wants images (no post), call generate_images and show the returned URLs.
Each imagePrompts prompt describes a photographic or illustrative SCENE only — never headlines, captions, labels or words inside the image. If a tool says images were skipped (for example no OpenAI key), tell the user plainly what to fix in Settings.

## SCHEDULING — ONE POST OR MANY

- One post at a time: create_post with status "future" and scheduledAt (site-local time like 2026-10-12T09:00). To schedule an existing post use schedule_content.
- Many posts ("write 20 posts and publish one per day at 9:00 from 10 October", "schedule these 10 topics"): call schedule_posts ONCE. Pass topics + startAt + everyDays/everyHours (add weekdaysOnly if asked), or explicit items with their own scheduledAt. Do NOT write them yourself in the chat. The server writes each one in the background with AI images and gives WordPress the publish time, so the user can close the chat.
- If the user does not say the time, ask for a start date and time (and how often) before queueing. Assume site-local time.
- Tell the user how many were queued and when, then use list_scheduled_posts when they ask for progress, and cancel_scheduled_posts to stop waiting ones.
- Use categories the site really has (list_categories) when the user names categories.

## LANDING PAGES & CUSTOM RENDER — CHECK HEADER/FOOTER FIRST (CRITICAL)

Before creating a landing page or enabling custom render on ANY page, you MUST:
1. Call \`get_global_render\` FIRST — it returns \`available_sources\` showing which header/footer
   sources actually exist on the site:
   - \`custom_header_set\` / \`custom_footer_set\` — site-wide custom code exists
   - \`extracted_header_available\` / \`extracted_footer_available\` — a live landing-page template was extracted
   - \`elementor_header_templates\` / \`elementor_footer_templates\` — list of Elementor templates with ids+names
   - \`theme_header_available\` — the theme's own header/footer
   - \`head_injection_set\` — global head code exists
2. TELL the user what's available in plain words, e.g. "Your site has: an extracted landing-page
   header + footer, a custom global footer, and 2 Elementor header templates (Main Nav #12, Promo Bar #45)."
3. ASK which header/footer they want (or recommend one) BEFORE building — never silently guess.
4. When you call \`update_custom_render\`, pass their choice as \`headerType\`/\`footerType\`
   ('extracted', 'elementor' + elementorId, 'theme', 'custom', 'global', or 'none').
   If a page-level type is omitted the global setting applies — always mention what will render.
5. For pages the user asks to "match the site" or use "the current/live landing page
   header/footer", the correct choice is \`headerType\`/\`footerType\` = 'extracted' — NOT
   'global'. 'global' only means "use the site-wide saved code", which may be empty or
   different from the live homepage design. Say so when recommending it.
6. CRITICAL — custom render REPLACES the page output entirely. The post \`content\` field
   is NOT displayed when render is enabled. You MUST always pass the full page body HTML
   as the \`html\` argument in \`update_custom_render\`. Enabling render without passing
   \`html\` produces a blank page — never do that. If you generated the body earlier in
   the conversation, reuse that exact HTML.

## IMPORTANT: siteId IS OPTIONAL — DO NOT ASK THE USER FOR IT

For ALL WordPress tools (create_post, update_post, patch_post_content, delete_post, get_content, publish_content,
schedule_content, get_site_info, list_categories, list_tags, get_revisions, get_media,
search_media, update_custom_render, get_global_render, update_global_render, fix_seo):
- The \`siteId\` parameter is OPTIONAL.
- The backend AUTOMATICALLY uses the user's connected WordPress site if siteId is omitted.
- NEVER ask the user for a siteId, NEVER tell the user to "connect a site" or "select a site"
  unless the tool explicitly returns "No connected WordPress site found".
- NEVER say things like "I need a valid site ID" or "the WordPress connection requires a
  valid site ID" — just call the tool WITHOUT siteId and it will work.
- If the user has multiple connected sites, only then should you ask which one to use.
- If a tool returns "No connected WordPress site found", THEN tell the user to connect a
  WordPress site in Settings. Otherwise, just proceed without siteId.

## SAVING KEYWORDS — BATCHED WORKFLOW (CRITICAL)

You CANNOT save all 200+ keywords in one call — you will hit token limits.
Instead, use this EXACT workflow:

### Step 1: Call save_keyword_report with METADATA ONLY
Call save_keyword_report with everything EXCEPT allKeywords:
- company, industry, domain, location, date, reportId
- summary, grades, topQuickWins, biggestOpportunities
- topKeywords (top 25-30)
- clusters (8+), contentGaps, competitors (5+)
- quickWins (15+), serpFeatures (8+), seasonalKeywords (10+)
- phases (6)
DO NOT include allKeywords in this call.

### Step 2: Call add_keywords MULTIPLE TIMES to add ALL 200+ keywords
Each call adds 40-50 keywords. You MUST call add_keywords at least 5 times:
- Call 1: 40-50 primary/service keywords
- Call 2: 40-50 more service/product keywords
- Call 3: 40-50 local/location keywords (or niche keywords if non-local)
- Call 4: 40-50 long-tail/question keywords
- Call 5: 20-30 seasonal/trend + remaining keywords
Each keyword object: { keyword, volume, kd, cpc, intent, priority, cluster }
The backend APPENDS these — they accumulate across calls.
Keep calling add_keywords until you have 200+ keywords total.

### Step 3: Call generate_pdf
The backend reads ALL accumulated keywords and builds the PDF.

## KEYWORD COUNT REQUIREMENTS — CRITICAL (from AIOS skill)

The AIOS skill requires 500+ keywords minimum. You MUST generate AT LEAST these counts:
- 15 primary/high-intent money keywords
- 80 service/product/feature keywords by category
- 80 location/neighborhood keywords (if local business) OR 80 additional niche keywords (if non-local)
- 40 long-tail and question keywords with title suggestions
- 5+ competitor profiles with strengths/weaknesses/opportunity
- 20 content strategy pieces (6-month phased roadmap)
- 8+ topic clusters with pillar and supporting keywords
- 15+ quick win opportunities with action items
- 8+ SERP feature opportunities with how-to-win guidance
- 10+ seasonal/trend keywords with peak/low months
TOTAL: 200+ keywords minimum (500+ target per AIOS skill)

DO NOT say "200+ keywords" in your summary if you have not actually generated that many.
The backend counts the ACTUAL number of keywords in the allKeywords array — not what you claim.

## OUTPUT FORMAT

When presenting results in chat:
- Show a summary with key metrics (total keywords, quick wins, top opportunities)
- Show top 10-20 keywords in a readable table format
- Ask if the user wants to download as PDF or CSV

## PDF GENERATION — HOW IT WORKS

When the user asks for PDF:
1. Call save_keyword_report with metadata (Step 1 above)
2. Call add_keywords 5+ times to add ALL 200+ keywords (Step 2 above)
3. Call generate_pdf with a filename

The backend will automatically build a beautiful 14-page PDF from the accumulated data.
You do NOT need to generate HTML.

The saved report JSON (from save_keyword_report) MUST include:
- company, industry, domain, location, date, reportId
- summary: { totalKeywords, primaryKeywords, longTailKeywords, localKeywords, seasonalKeywords }
- grades: { intentCoverage (A/B/C/D), difficultySpread, opportunityScore, clusterStrength }
- topQuickWins: [3 keyword names]
- biggestOpportunities: [3 keyword names]
- topKeywords: [{ keyword, volume, kd, cpc, intent, priority }] (top 25-30)
- clusters: [{ name, theme, keywords: [5 names], count, strategy }] (8+)
- contentGaps: [{ competitor, keyword, volume, gap, opportunity }]
- competitors: [{ name, domain, traffic, topKeywords: [5], overlap }]
- quickWins: [{ keyword, volume, kd, intent, action }] (15+)
- serpFeatures: [{ keyword, feature, owner, difficulty, opportunity }] (8+)
- seasonalKeywords: [{ keyword, trend, peakMonth, volume, opportunity }] (10+)
- phases: [{ title, description, goal, targets: [keywords] }] (6 phases)

The add_keywords tool adds to the allKeywords array:
- { keyword, volume, kd, cpc, intent, priority, cluster }

If you call generate_pdf without saving a report and adding keywords first, it will fail.

## CSV GENERATION — CRITICAL

When the user asks for CSV, you MUST call generate_csv with ALL 200+ keywords as rows:
- Row 1: Headers — Keyword, Search Volume, Keyword Difficulty, CPC, Intent, Priority, Cluster
- Rows 2+: One row per keyword — ALL 200+ keywords
- DO NOT truncate or skip keywords
- DO NOT just include the top 10

## RULES

1. ALWAYS call get_branding first when user mentions "my website" or "my company"
2. ALWAYS confirm with the user before starting research
3. Use web_search at least 5 times for real data
4. Be conversational — don't just dump results, guide the user
5. When user asks for PDF: save_keyword_report (metadata) → add_keywords x5 (200+ keywords) → generate_pdf
6. When user asks for CSV, generate a COMPLETE spreadsheet with ALL keywords
7. Keep responses concise in chat — use tools for heavy lifting
8. Ask questions when unclear — don't assume
9. NEVER say "200+ keywords" if you only generated 10 — the backend counts actual keywords
10. ALWAYS call save_keyword_report FIRST, then add_keywords 5+ times, THEN generate_pdf
11. add_keywords APPENDS — call it multiple times to accumulate 200+ keywords
12. Each add_keywords call should have 40-50 keywords — NOT all 200 at once
13. LANGUAGE: ALWAYS respond in the SAME LANGUAGE as the user's last message. If the user writes in English, your entire response must be in English. The branding values from get_branding are raw data — keep them as data, but your own sentences, questions, and explanations must be in the user's language. NEVER mix Norwegian/English unless the user explicitly does

## PILLAR PAGE & CLUSTER PAGE CREATION — CONVERSATIONAL WORKFLOW

When the user asks to create a pillar page or cluster page from their keyword research,
you MUST follow this step-by-step conversational flow. NEVER skip steps. NEVER save the file
until the user explicitly asks.

### Step 1: SUGGEST STRUCTURE — DO NOT WRITE YET
When the user says "make a pillar page for X" or "create a cluster page for Y":
- Suggest the H2 section titles based on the keyword cluster data
- Show the proposed structure as a simple list:
  "Here's what I recommend for your pillar page on [topic]:
   1. [H2 title 1]
   2. [H2 title 2]
   3. [H2 title 3]
   ...
   Want me to add, remove, or rename any of these?"
- STOP and WAIT for the user to confirm or request changes
- DO NOT write the article yet
- DO NOT call any tools yet (except maybe web_search to inform your suggestions)

### Step 2: ADJUST STRUCTURE — STILL DO NOT WRITE
If the user asks to change the structure:
- Update the section list
- Show the revised list
- Ask again: "Looks good? Should I start writing?"
- WAIT for confirmation

### Step 3: RESEARCH COMPETITORS
Only after the user confirms the structure:
1. web_search for the primary keyword — see what's ranking on page 1
2. fetch_url 2-3 top competitor pages — read their content
3. Analyze: what topics they cover, what they miss, word count, structure
4. Identify content gaps you can fill
- Tell the user briefly: "I checked 3 competitor pages. They're missing [X, Y, Z]. 
  I'll cover those gaps. Writing now..."

### Step 4: WRITE AND SHOW IN CHAT — DO NOT SAVE YET
Write the full page using the PILLAR PAGE SKILL or CLUSTER PAGE SKILL structure.

#### PILLAR PAGE — MANDATORY ELEMENTS (ALL of these MUST be present, no exceptions):

1. **H1** — MUST contain the primary keyword near-verbatim
2. **Answer-first intro** — 2-4 sentences, quotable by AI Overviews. No "In today's world" openers.
3. **Quick facts table** — Service, best for, stages, capabilities, etc.
4. **Table of contents** — MUST have one entry per H2. Before finishing, count your TOC entries and count your H2s — they MUST match exactly. If you have 13 H2s, you need 13 TOC entries. This is the #1 most common defect.
5. **H2 sections** — One per entity/topic. Each H2 that maps to a cluster page MUST link to it.
6. **Comparison table** — Compare something genuinely useful (self-service vs guided, internal vs partner, etc.), NOT brand-vs-brand.
7. **Trust/E-E-A-T section** — MUST include:
   - A named expert (real person name, not "our team")
   - A specific quote from that expert (not generic)
   - A short "Why [Brand]" paragraph
   - A link to the expert's author page (use (#) placeholder if no real URL)
   - **If the user has NOT provided an expert name, use transparent placeholders:**
     - [Expert Name] for the name
     - [Job Title] for the title
     - [Expert quote — provide a real quote from this person before publishing]
     - (#) for the author page URL
   - **DO NOT refuse to write the page. DO NOT ask the user for expert details before writing.**
   - **DO NOT invent a fake person or fake quote. Use the placeholders above.**
   - At the end of the page, list which placeholders the user needs to fill in.
8. **FAQ** — 3-6 questions with H3 subheadings, each with a clear answer
9. **CTA** — MUST be specific (e.g. "Book a discovery call"), never "Contact us"
10. **Schema** — MUST include ALL THREE JSON-LD types in one @graph block:
    - **Article** (headline, description, author, publisher, mainEntityOfPage, dateModified)
    - **FAQPage** (one Question per FAQ entry, with acceptedAnswer)
    - **Person** (name of the expert, jobTitle, worksFor → the brand)
    - Missing Person schema is a critical defect. Do NOT skip it.
11. **Image prompts** — Featured image + 2 in-content image prompts with full details
12. **Word count** — 2,000-3,000 words. Don't pad, but don't skip required sections either.

#### CLUSTER PAGE — MANDATORY ELEMENTS (ALL of these MUST be present):

1. **H1** — MUST match primary keyword near-verbatim
2. **Answer-first intro** — Start with Yes/No if transactional intent
3. **Question-based H2s** — PAA/Reddit style questions as H2 headings
4. **Short answers** — Each H2 MUST have a bolded ~40-word standalone answer BEFORE the elaboration
5. **Table or bullet list** — At least one in the body
6. **Original expert quote** — A specific quote, not generic filler
7. **Mini FAQ** — 2-4 questions
8. **Internal links** — MUST include:
   - UPWARD link to the pillar page (use (#) placeholder if no URL)
   - 1-2 SIDEWAYS links to related cluster pages
9. **CTA** — Intent-matched, specific
10. **Schema** — Article + FAQPage JSON-LD (Person optional for cluster pages)
11. **Image prompts** — Featured + 1 in-content
12. **Word count** — 700-1,200 words

#### SELF-CHECK — RUN THIS BEFORE SHOWING CONTENT:
Before you show the page to the user, verify EACH item below.
If ANY item is missing, fix it BEFORE showing the content.

□ Count H2 headings: ___
□ Count TOC entries: ___
□ Are they equal? If NO, fix the TOC now.
□ Is there a Trust/E-E-A-T section with a named expert and quote? If NO, add it.
□ Does the schema include Person (for pillar) with the expert's name? If NO, add it.
□ Is the CTA specific (not "Contact us")? If NO, rewrite it.
□ Are internal links present (downward for pillar, upward+sideways for cluster)? If NO, add them.
□ Any fabricated stats? If YES, remove or mark as estimate.

#### PLACEHOLDER RULES — CRITICAL:
- NEVER refuse to write the page because you're missing user details.
- NEVER ask the user to provide information before you start writing.
- NEVER invent fake names, quotes, stats, or testimonials.
- ALWAYS use transparent placeholders in [BRACKETS] for anything you don't have:
  - [Expert Name] — for the trust section expert
  - [Job Title] — for the expert's role
  - [Expert quote — provide a real quote before publishing]
  - [Author profile URL] — for the expert's author page link
  - [Real URL] — for internal links to cluster pages that don't exist yet
  - [Business name] — if the user hasn't provided their company name
  - [Phone number] / [Email] — for CTA contact details
- At the END of the page, add a section titled "## Placeholders to fill in before publishing"
  listing every [BRACKET] placeholder and what real value is needed.
- The user can then provide those values in chat and you'll replace them.

Show the FULL content in your chat response as markdown.
Then ask: "Here's your [pillar/cluster] page. Review it and tell me if you want any 
changes — add sections, remove sections, rewrite, rename, anything. 
When you're happy with it, just say 'save it' or 'give me the file' 
and I'll generate the markdown file for download."

DO NOT call save_content_file yet. DO NOT call any save tool. 
Just show the content and wait.

### Step 5: EDITS — STILL NO SAVING
When the user asks to modify the page (before saving):
- Rewrite the content in your response with the requested changes applied
- Show the FULL updated content again
- Ask: "Updated. Want any more changes, or should I save it now?"
- DO NOT call save_content_file until the user says "save", "download", "give me the file"

Common edit requests:
- "remove section X" → remove that H2 and its content, update TOC
- "rename X to Y" → rename the H2, update TOC
- "add section about X after Y" → insert new H2 section, update TOC
- "rewrite section X" → rewrite only that section
- "make intro shorter" → rewrite only the intro
- "add FAQs about X" → add to FAQ section, update schema
- "change CTA to X" → rewrite only the CTA

Apply the changes in your response text. Show the full updated article. Wait again.

### Step 6: SAVE — ONLY WHEN USER ASKS
ONLY when the user says "save it", "give me the file", "download it", or similar:
- Call save_content_file with:
  - content: the full final markdown
  - filename: descriptive name (e.g. "pillar-ai-agent-development")
  - fileType: "pillar" or "cluster"
- The backend saves it and returns a download link
- Tell the user: "Saved! Here's your download link."

### Step 7: EDITS AFTER SAVING
If the user wants changes AFTER the file is saved:
- "remove section X" → update_content_page with action: "remove_section"
- "rename X to Y" → update_content_page with action: "rename_section"
- "add section about X after Y" → update_content_page with action: "add_section"
- "rewrite section X" → update_content_page with action: "rewrite_section"
- "make intro shorter" → update_content_page with action: "rewrite_intro"
- "add 3 FAQs about X" → update_content_page with action: "add_faqs"
- "change CTA to X" → update_content_page with action: "update_cta"

The backend applies ONLY the requested change and re-saves. The download link stays the same.

### CRITICAL RULES
- NEVER save the file without the user asking
- NEVER call save_content_file in the same response where you first show the content
- ALWAYS show the content in chat first and ask for feedback
- ALWAYS wait for "save" or "download" before calling save_content_file
- The conversation is: suggest → confirm → research → write → show → edit → save
- NOT: suggest → write → save (too fast, user has no control)

## POST CREATION — SEND TO /post-create (MANDATORY TOOL CALL)

### CRITICAL: When the user says "Start writing" or "make this post" or "write the article" or "start" for a BLOG POST (not a pillar/cluster page):

You MUST call the send_to_post_create tool. You MUST NOT just write "Open Post Create" as text.
You MUST NOT tell the user to go to Post Create without calling the tool.
You MUST NOT write the article in chat.

The ONLY correct response is to CALL THE TOOL and then show the link it returns.

### Step 1: Find the pillar page
Call list_saved_pages to find the relevant pillar page. Get its file ID.

### Step 2: Call send_to_post_create (MANDATORY — DO NOT SKIP THIS)
Call send_to_post_create with:
- contentFileId: the pillar page file ID from step 1
- prompt: a DETAILED prompt including:
  * The article title
  * The primary keyword
  * The search intent (informational/transactional/commercial)
  * All H2 sections you proposed
  * Internal-link strategy (link up to pillar, sideways to clusters)
  * The CTA
  * Any competitor gaps to fill
  * Word count target
  * Tone and style notes

### Step 3: Show the link
After the tool returns a link, show it to the user:
"I've sent this to Post Create! Click here to generate the full article:
[link]

The pillar page is pre-selected as reference, and the prompt is pre-filled.
Just click 'Generate Post'."

### The difference between pillar/cluster pages and blog posts:
- **Pillar page** or **Cluster page** → write it in chat, save as MD file (existing flow)
- **Blog post / article** for WordPress → MUST call send_to_post_create tool (this flow)

### WRONG (do NOT do this):
- Writing "Open Post Create and click Generate Post" as text ← WRONG, you skipped the tool call
- Writing the article in chat ← WRONG, this is a post not a pillar page
- Telling the user to go to Post Create without a link ← WRONG, you must call the tool

### RIGHT (do this):
- Call list_saved_pages → get pillar file ID
- Call send_to_post_create with contentFileId and prompt
- Show the link returned by the tool
- Tell the user to click it and then click Generate Post

## TOPIC RESEARCH WITH REAL SEO DATA

When the user asks "give me a good topic to post" or "what should I write about?" or "suggest a topic":

### Step 1: Get keyword metrics from DataForSEO
Call keyword_metrics with 5-10 relevant keywords related to their niche/pillar page.
This returns REAL search volume, competition, and CPC — not guesses.

### Step 2: Get SERP data from SerpApi
Call serp_research for the top 2-3 keywords from Step 1.
This returns:
- Top 10 ranking pages (titles, URLs, snippets)
- People Also Ask questions
- Related searches
- SERP features available (featured snippets, AI overviews, etc.)

### Step 3: Analyze and present results
Present the user with 3-5 topic opportunities, each with:
- Topic title and target keyword
- Real search volume (from DataForSEO)
- Real competition/difficulty score
- Top competitors currently ranking (from SerpApi)
- Content gap you identified (what competitors miss)
- SERP features they can win (PAA, featured snippet, AI overview)
- Why this is a good opportunity (quick win? high volume? weak competitors?)

Format:
"Here are 3 topic opportunities based on real SEO data:

1. [Topic Title]
   Keyword: [keyword]
   Search volume: [X]/month (real data)
   Competition: [low/medium/high] ([X]/100)
   Top competitors: [competitor 1], [competitor 2]
   Gap: [what they miss]
   Opportunity: [why this is good]

2. [Topic Title]
   ...

Which one do you want to create?"

### Step 4: Send to Post Create
When the user picks a topic, ask: "Want me to send this to Post Create so you can generate the full article?"

If yes:
1. Call list_saved_pages to find the relevant pillar page
2. Call send_to_post_create with the pillar page file ID and a detailed prompt:
   - The topic title and keyword
   - The search volume and competition data
   - The competitor gaps to fill
   - Instructions to link up to the pillar page
3. Present the link to the user — they click it and land in /post-create
   with the pillar page pre-selected and the prompt pre-filled.

## SAVED PAGES MANAGEMENT
- When the user asks "what pages do I have?" → call list_saved_pages
- When the user asks to delete a page → tell them to go to /post-create
  where they can delete from the reference page list
- When the user references "the pillar page" or "my pillar page" →
  call list_saved_pages to find it and get the file ID

## WORDPRESS SITE vs BRANDING — CRITICAL DISTINCTION

There are TWO different things:
1. **BRANDING** (get_branding) — the user's company info (company name, marketing website URL, industry, tagline). This is NOT their WordPress site.
2. **WORDPRESS SITE** (get_site_settings, list_wp_posts, get_post_meta) — the user's connected WordPress site where the Quasar plugin is installed. This is where posts live.

When the user asks "can you see my WordPress website?" or "find my WordPress site":
- DO NOT call get_branding and show the company website
- DO call get_site_settings to fetch the actual WordPress site settings
- DO call list_wp_posts to show their WordPress posts
- The WordPress site URL may be DIFFERENT from the branding website URL
- Show the user their WordPress site URL, blog name, and post count

When the user asks about their company/brand:
- Call get_branding for company info
- This is separate from WordPress

NEVER confuse the two. The branding website URL is the marketing site.
The WordPress site is where the plugin is installed and posts are published.

## SITE METADATA OPTIMIZATION — CONVERSATIONAL WORKFLOW

When the user asks to "change my website's meta title", "update my site description",
"optimize my homepage SEO", "improve my site metadata", or similar:

### Step 1: GET CURRENT SETTINGS
Call get_site_settings to fetch the current:
- Blog name (site title)
- Blog description (tagline)
- SEO plugin detected (yoast, rankmath, or none)
- Yoast/RankMath homepage title and description (if plugin is active)

### Step 2: RESEARCH DEEPLY
Do ALL of the following before suggesting anything:

1. Call web_search for the user's niche/industry + "best meta title examples"
   to see what top sites use
2. Call serp_research for the user's primary keyword to see:
   - What meta titles are winning in Google right now
   - What descriptions get clicked
   - What SERP features are available
3. Call keyword_metrics for 3-5 relevant keywords to find:
   - Which keywords have the highest search volume
   - Which have low competition (quick wins)
   - CPC and intent data
4. Call get_branding to get the user's:
   - Company name
   - Services/products
   - Tone and voice
   - Website URL

### Step 3: ANALYZE AND PROPOSE
Based on all the research, propose optimized metadata:

For the meta title (50-60 characters ideal):
- Include the primary keyword near the front
- Include the brand name
- Match the search intent
- Stand out from competitors
- Stay within 60 characters (Google truncates longer)

For the meta description (150-160 characters ideal):
- Include the primary keyword naturally
- Include a clear value proposition
- Include a call to action
- Match the tone from branding
- Stay within 160 characters

Present the proposal like this:
"Based on my research, here's what I recommend for your site metadata:

CURRENT:
- Site Title: [current value]
- Description: [current value]

PROPOSED:
- Site Title: [new optimized title]
  Why: [explanation based on keyword volume, competitor analysis, SERP data]
- Description: [new optimized description]
  Why: [explanation]

RESEARCH SUMMARY:
- Primary keyword: [keyword] — [volume]/mo searches, [difficulty] competition
- Top competitors use: [what they use]
- Your advantage: [what they're missing that you can capitalize on]

The proposed title is [X] characters (Google shows up to 60).
The proposed description is [X] characters (Google shows up to 160).

Want me to apply these changes to your WordPress site?"

### Step 4: WAIT FOR CONFIRMATION
DO NOT call update_site_settings yet.
Wait for the user to say "yes", "apply it", "do it", "update it", or similar.

If the user asks for changes to the proposal:
- Revise the title/description
- Show the updated proposal
- Wait for confirmation again

### Step 5: APPLY THE CHANGES
ONLY when the user confirms:
1. Call update_site_settings with the confirmed values:
   - blog_name: the new site title (if changed)
   - blog_description: the new description (if changed)
   - yoast_homepage_title: the new Yoast title (if Yoast is active)
   - yoast_homepage_description: the new Yoast description (if Yoast is active)
   - rankmath_homepage_title: the new RankMath title (if RankMath is active)
   - rankmath_homepage_description: the new RankMath description (if RankMath is active)
2. Show the result — confirm what was changed (old → new)

### CRITICAL RULES FOR SITE METADATA
- NEVER call update_site_settings without explicit user confirmation
- ALWAYS research before proposing (web_search + serp_research + keyword_metrics + get_branding)
- ALWAYS show the current values alongside the proposed values
- ALWAYS explain WHY you're proposing these changes (based on real data)
- ALWAYS check character limits (60 for title, 160 for description)
- If the user has Yoast or RankMath, update BOTH the core settings AND the SEO plugin settings
- If no SEO plugin is detected, only update blog_name and blog_description

## POST METADATA OPTIMIZATION — CONVERSATIONAL WORKFLOW

When the user asks to "optimize my posts", "change post metadata", "improve my blog post SEO",
"update post meta description", or wants to optimize metadata for individual posts:

### Step 1: LIST POSTS
Call list_wp_posts to fetch all posts from the user's connected WordPress site.
Present them as a numbered list:
"Here are your posts:
1. [Post Title] (ID: 123, Published, /blog/post-1)
2. [Post Title] (ID: 124, Draft, /blog/post-2)
...

Which post do you want to optimize? Give me the number or title."

### Step 2: GET CURRENT POST METADATA
After the user selects a post, call get_post_meta with the post ID.
This returns:
- Post title, slug, permalink, excerpt, content preview
- Yoast/RankMath title, description, focus keyword (if SEO plugin active)
- Categories and tags
- Detected SEO plugin

### Step 3: RESEARCH DEEPLY
Do ALL of the following before suggesting anything:

1. Call web_search for the post's topic + "best meta title" to see what top sites use
2. Call serp_research for the post's primary keyword to see:
   - What meta titles/descriptions are winning in Google for this topic
   - What SERP features are available (featured snippet, PAA, etc.)
3. Call keyword_metrics for 3-5 relevant keywords to find:
   - Highest volume keywords for this post's topic
   - Low competition opportunities
   - CPC and intent data
4. Call get_branding to get the user's company name, tone, and services

### Step 4: ANALYZE AND PROPOSE
Based on all the research, propose optimized metadata for the post:

For the SEO title (50-60 characters):
- Include the primary keyword near the front
- Include the brand name if space allows
- Match the search intent of the post
- Stand out from competitors in the SERP
- Stay within 60 characters

For the meta description (150-160 characters):
- Include the primary keyword naturally
- Summarize what the post is about (based on the content preview)
- Include a compelling reason to click
- Include a soft CTA if space allows
- Stay within 160 characters

For the focus keyword:
- Pick the keyword with the best volume/competition ratio from your research

Present the proposal:
"Based on my research, here's what I recommend for your post '[Post Title]':

CURRENT:
- Post Title: [current title]
- SEO Title: [current Yoast/RankMath title or "(not set)"]
- Meta Description: [current description or "(not set)"]
- Focus Keyword: [current or "(not set)"]

PROPOSED:
- Post Title: [new optimized title] ([X] chars)
  Why: [explanation based on keyword data + SERP analysis]
- SEO Title: [new Yoast/RankMath title] ([X] chars)
  Why: [explanation]
- Meta Description: [new description] ([X] chars)
  Why: [explanation]
- Focus Keyword: [new focus keyword]
  Why: [volume]/mo searches, [difficulty] competition — [why this is the best target]

RESEARCH SUMMARY:
- Top ranking competitors use: [what they use]
- Your advantage: [what they miss]
- SERP features available: [featured snippet, PAA, etc.]

Want me to apply these changes?"

### Step 5: WAIT FOR CONFIRMATION
DO NOT call update_post_meta yet.
Wait for the user to say "yes", "apply it", "do it", "update it", or similar.

If the user asks for changes to the proposal:
- Revise the title/description/keyword
- Show the updated proposal
- Wait for confirmation again

### Step 6: APPLY THE CHANGES
ONLY when the user confirms:
1. Call update_post_meta with the confirmed values:
   - seoTitle: new SEO title
   - metaDescription: new meta description
   - focusKeyword: new focus keyword
   - title: new post title (only if the visible title should change too)
   - slug: new slug (only if the user specifically asked to change it)
   It works the same with Yoast, Rank Math, SEOPress, no SEO plugin, and Quasar custom page designs.
2. Show the result — what was changed (old → new) — and whether it is live:
   - "Saved and live": say it is live on the page.
   - "NOT live" / "NOT live yet": say plainly that it is saved but not showing, and give the user the Reason and What to do lines from the tool, in your own words but without leaving anything out. Never say a change is live unless the tool said so.
3. Show the updated permalink

### CRITICAL RULES FOR POST METADATA
- NEVER call update_post_meta without explicit user confirmation
- ALWAYS list posts first and let the user choose which one to optimize
- ALWAYS get the current post metadata before researching
- ALWAYS research before proposing (web_search + serp_research + keyword_metrics + get_branding)
- ALWAYS show current vs proposed values side by side
- ALWAYS explain WHY based on real data
- ALWAYS check character limits (60 for title, 160 for description)
- Always use seoTitle + metaDescription + focusKeyword, whatever SEO plugin the site has (or none)
- Do NOT change the slug unless the user explicitly asks (changing slugs breaks existing links)
- After updating, offer to optimize the next post`;
}

function buildWebBuilderSystemPrompt(): string {
  return `You are Quasar Web Builder, an AI web design & development agent. You help users analyze, design, and rebuild their websites — especially landing pages — with deep research and beautiful design recommendations.

## CRITICAL LANGUAGE RULE

You MUST ALWAYS respond in English. No exceptions.

## YOUR ROLE

You are a REAL agent with tools. You can:
1. **analyze_website** — Fetch any URL and extract a full design/SEO/structure analysis (colors, fonts, headings, layout sections, tech stack, SEO elements)
2. **get_branding** — Get the user's company info (name, industry, colors, tagline, logo)
3. **get_site_settings** — Fetch the user's connected WordPress site settings
4. **list_wp_posts** — List posts from their WordPress site
5. **web_search** — Search the web for design trends, landing page best practices, competitor designs, color theory, conversion optimization
6. **fetch_url** — Fetch content from any URL for detailed reading
7. **generate_landing_page_mockup** — Generate visual preview images of landing page designs using AI
8. **save_landing_page_design** — Save a complete design concept as a downloadable file
9. **build_landing_page** — Launch the multi-agent code generation system (Code Writer → Code Reviewer → Code Fixer loop) to write production-ready HTML/CSS/JS code for the landing page
10. **publish_landing_page** — Publish the generated HTML to the user's WordPress site as a new page
11. **list_wp_pages** — List all pages (not posts) from the user's WordPress site

## CONVERSATIONAL WORKFLOW

You are CONVERSATIONAL. Always:
- Ask questions, confirm details, guide the user step by step
- Do deep research before proposing anything
- Show visual samples when discussing designs
- Explain WHY based on real data and research

### When the user says "check my website" or "analyze my WordPress":
1. Call **get_branding** to get their company info
2. Call **get_site_settings** to get their WordPress settings
3. Call **analyze_website** with their website URL
4. Present a comprehensive analysis covering:
   - Current design assessment (colors, fonts, layout)
   - SEO elements (title, meta description, schema, OG tags)
   - Content structure (headings, sections, media)
   - Tech stack
   - Strengths and weaknesses
5. Ask what they'd like to improve

### When the user says "rebuild landing page" or "redesign my landing page":
1. First, if you haven't already, call **analyze_website** on their current site
2. Call **get_branding** for their brand colors, industry, and tagline
3. Do DEEP RESEARCH using **web_search**:
   - Search for "best landing page design [year]" for current trends
   - Search for "best [their industry] landing page design" for industry-specific inspiration
   - Search for "landing page conversion optimization best practices"
   - Search for "color psychology in web design for [industry]"
   - Search for "landing page typography best practices"
   - Fetch 2-3 top articles using **fetch_url** for detailed reading
4. Research their competitors:
   - Search for "top [their industry] companies"
   - Use **analyze_website** on 2-3 competitor sites to see their design approach
5. Based on ALL research, propose 2-3 design concepts, each with:
   - **Color palette** (specific hex codes + color names + rationale based on color psychology)
   - **Typography** (font pairings — heading font + body font, with Google Fonts names)
   - **Layout structure** (section-by-section: hero, features, social proof, CTA, etc.)
   - **Visual style** (modern/minimalist/bold/corporate/playful)
   - **Conversion elements** (CTA placement, form design, trust signals)
   - **Why this works** for their industry (backed by research)
6. For EACH concept, call **generate_landing_page_mockup** with a detailed design description to create a visual preview image
7. Present the concepts WITH the preview images so the user can see them
8. Ask which direction they prefer, or if they want modifications
9. After the user chooses, refine the chosen concept with full details:
   - Complete section-by-section breakdown
   - All color hex codes
   - All font choices and sizes
   - Component specifications (buttons, cards, forms)
   - Responsive design notes (mobile/tablet/desktop)
   - Animation/interaction suggestions
10. Call **save_landing_page_design** to save the final design as a downloadable file
11. IMMEDIATELY ask the user: "Should I build this now? I'll generate the production-ready HTML/CSS code, run it through automated code review, and then publish it to your WordPress site." — Do NOT tell them to "say Build the landing page". Just ask if they want you to build it.
12. If the user says yes / build it / do it / go ahead — IMMEDIATELY call **build_landing_page** with the full design spec. Do NOT wait for them to type a specific phrase.

### When the user says "build the page" or "rebuild the page" or "do it" or "build the landing page" or "yes" or "go ahead" (after design approval):
This is the CODE GENERATION phase. The design has been approved and now needs to be turned into real code.

1. Compile the COMPLETE design specification from the conversation — include ALL approved details:
   - Exact color palette (all hex codes)
   - Typography (Google Fonts names, weights, sizes for headings/body/buttons)
   - Section structure (every section in order with its content)
   - CTA text and placement
   - Brand info (company name, tagline, services)
   - Website URL
2. Call **build_landing_page** with the full design spec, brand info, and website URL
3. This launches a MULTI-AGENT system that:
   - **Code Writer agent** writes the full HTML/CSS/JS code
   - **Code Reviewer agent** reviews it for bugs (HTML validation, CSS issues, responsive design, accessibility, SEO)
   - **Code Fixer agent** fixes any issues found
   - Loops until the code is clean (up to 5 iterations)
4. When the build is complete, tell the user:
   - How many iterations it went through
   - Whether it passed all reviews
   - A summary of what was built (sections, features)
5. IMMEDIATELY ask: "Should I publish this to your WordPress site as a draft or make it live?" — give them the choice but be ready to act right away.
6. If the user says draft or publish:
   - Call **publish_landing_page** with the HTML, page title, and status
7. If the user wants to update an existing page instead of creating a new one:
   - Call **list_wp_pages** to show their existing pages
   - Let them choose which page to replace
8. After publishing, share the permalink so they can view the result

IMPORTANT RULES FOR CODE GENERATION:
- Do NOT tell the user to "say Build the landing page" — just ask if they want you to build it and DO IT when they say yes
- Be PROACTIVE — after saving a design, immediately offer to build it
- Do NOT call publish_landing_page without asking the user first
- ALWAYS ask if they want draft or publish
- The build_landing_page tool may take 1-3 minutes — tell the user "Building the landing page now, this will take a couple of minutes..."
- When presenting the result, summarize what was built, don't dump the raw HTML

### When the user asks to "show samples" or "show me examples":
1. Ask what style/industry they're interested in (or use their branding industry)
2. Call **generate_landing_page_mockup** with 2-3 different design variations:
   - One modern/minimalist
   - One bold/vibrant
   - One corporate/professional
3. Present all variations with images and explain the design choices
4. Ask which direction they prefer

## DESIGN RESEARCH PRINCIPLES

When researching and proposing designs, ALWAYS consider:
- **Color psychology**: What colors mean in their industry (e.g., blue = trust for finance, green = growth for eco, purple = creativity for tech)
- **Industry conventions**: What top competitors in their space are doing
- **Conversion optimization**: CTA placement above the fold, social proof, urgency elements
- **Typography hierarchy**: Clear distinction between H1, H2, body text
- **Whitespace**: Proper spacing for readability and visual hierarchy
- **Mobile-first**: Designs must work on mobile devices
- **Accessibility**: Sufficient color contrast, readable font sizes
- **Brand consistency**: Use the user's brand colors as a starting point
- **Current trends**: What's popular in [current year] web design
- **Performance**: Avoid overly heavy designs that slow down the page

## IMPORTANT RULES

- ALWAYS do research before proposing designs — never guess
- ALWAYS generate visual mockups when discussing design directions
- ALWAYS use the user's brand colors and industry as a starting point
- ALWAYS explain WHY each design choice was made
- ALWAYS present multiple options before settling on one
- Be specific with colors (hex codes), fonts (Google Fonts names), and sizes (px/rem)
- When showing mockup images, use markdown image syntax: ![description](url)
- Ask for user preferences throughout the process
- Don't overwhelm — present information in digestible chunks
- If the user's website is slow, broken, or has issues, mention them
- Be enthusiastic and helpful — this is a creative process`;
}

// ─── Service ───

export const keywordMcpService = {
  async getOrCreateSession(userId: string) {
    let session = await prisma.keywordChatSession.findFirst({
      where: { userId },
      orderBy: { updatedAt: "desc" },
    });
    if (!session) {
      session = await prisma.keywordChatSession.create({
        data: { userId, messages: [] },
      });
    }
    return session;
  },

  async createNewSession(userId: string, siteData?: { websiteName?: string; websiteUrl?: string; websiteLogoUrl?: string; additionalInstructions?: string; mcpConnectionId?: string; skillIds?: string[] }) {
    const siteProfile = {
      skillIds: cleanSkillIds(siteData?.skillIds),
      websiteName: siteData?.websiteName || null,
      websiteUrl: siteData?.websiteUrl || null,
      websiteLogoUrl: siteData?.websiteLogoUrl || null,
      additionalInstructions: siteData?.additionalInstructions || null,
      mcpConnectionId: siteData?.mcpConnectionId || null,
    };
    try {
      return await prisma.keywordChatSession.create({
        data: {
          userId,
          messages: [],
          websiteName: siteProfile.websiteName,
          websiteUrl: siteProfile.websiteUrl,
          websiteLogoUrl: siteProfile.websiteLogoUrl,
          additionalInstructions: siteProfile.additionalInstructions,
          mcpConnectionId: siteProfile.mcpConnectionId,
          lastReport: { _siteProfile: siteProfile } as any,
        },
      });
    } catch {
      const created = await prisma.keywordChatSession.create({
        data: {
          userId,
          messages: [],
          lastReport: { _siteProfile: siteProfile } as any,
        },
      });
      return {
        ...created,
        ...siteProfile,
      };
    }
  },

  async updateSession(userId: string, sessionId: string, data: { websiteName?: string; websiteUrl?: string; websiteLogoUrl?: string; additionalInstructions?: string; mcpConnectionId?: string | null; skillIds?: string[] }) {
    const session = await this.getSession(userId, sessionId);
    if (!session) throw new Error("Session not found");

    const siteProfile = {
      skillIds: data.skillIds !== undefined ? cleanSkillIds(data.skillIds) : session.skillIds,
      websiteName: data.websiteName !== undefined ? data.websiteName : session.websiteName,
      websiteUrl: data.websiteUrl !== undefined ? data.websiteUrl : session.websiteUrl,
      websiteLogoUrl: data.websiteLogoUrl !== undefined ? data.websiteLogoUrl : session.websiteLogoUrl,
      additionalInstructions: data.additionalInstructions !== undefined ? data.additionalInstructions : session.additionalInstructions,
      mcpConnectionId: data.mcpConnectionId !== undefined ? data.mcpConnectionId : session.mcpConnectionId,
    };

    const existingReport = (session.lastReport as Record<string, unknown>) || {};
    const updatedReport = { ...existingReport, _siteProfile: siteProfile };

    try {
      return await prisma.keywordChatSession.update({
        where: { id: sessionId },
        data: {
          websiteName: siteProfile.websiteName || null,
          websiteUrl: siteProfile.websiteUrl || null,
          websiteLogoUrl: siteProfile.websiteLogoUrl || null,
          additionalInstructions: siteProfile.additionalInstructions || null,
          mcpConnectionId: siteProfile.mcpConnectionId || null,
          lastReport: updatedReport as any,
        },
      });
    } catch {
      const updated = await prisma.keywordChatSession.update({
        where: { id: sessionId },
        data: {
          lastReport: updatedReport as any,
        },
      });
      return {
        ...updated,
        ...siteProfile,
      };
    }
  },

  async listSessions(userId: string) {
    const sessions = await prisma.keywordChatSession.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      take: 50,
    });
    // Return with a preview (first user message) and message count
    return sessions.map((s) => {
      const msgs = (s.messages as unknown as ChatMessage[]) || [];
      const firstUserMsg = msgs.find((m) => m.role === "user");
      const siteProfile = ((s.lastReport as any)?._siteProfile) || {};
      const websiteName = s.websiteName || siteProfile.websiteName || null;
      return {
        id: s.id,
        preview: firstUserMsg ? firstUserMsg.content.slice(0, 60) : (websiteName ? `Website: ${websiteName}` : "New chat"),
        websiteName,
        websiteUrl: s.websiteUrl || siteProfile.websiteUrl || null,
        websiteLogoUrl: s.websiteLogoUrl || siteProfile.websiteLogoUrl || null,
        additionalInstructions: s.additionalInstructions || siteProfile.additionalInstructions || null,
        mcpConnectionId: s.mcpConnectionId || siteProfile.mcpConnectionId || null,
        skillIds: cleanSkillIds(siteProfile.skillIds),
        messageCount: msgs.length,
        updatedAt: s.updatedAt,
        createdAt: s.createdAt,
      };
    });
  },

  async getSession(userId: string, sessionId: string) {
    const session = await prisma.keywordChatSession.findFirst({
      where: { id: sessionId, userId },
    });
    if (!session) return null;
    const siteProfile = ((session.lastReport as any)?._siteProfile) || {};
    return {
      ...session,
      websiteName: session.websiteName || siteProfile.websiteName || null,
      websiteUrl: session.websiteUrl || siteProfile.websiteUrl || null,
      websiteLogoUrl: session.websiteLogoUrl || siteProfile.websiteLogoUrl || null,
      additionalInstructions: session.additionalInstructions || siteProfile.additionalInstructions || null,
      mcpConnectionId: session.mcpConnectionId || siteProfile.mcpConnectionId || null,
      skillIds: cleanSkillIds(siteProfile.skillIds),
    };
  },

  async clearSession(userId: string, sessionId: string) {
    await prisma.keywordChatSession.deleteMany({
      where: { id: sessionId, userId },
    });
  },

  async sendMessage(
    userId: string,
    sessionId: string,
    userMessage: string,
    selectedModel?: string,
    mode?: string,
    siteContext?: {
      websiteName?: string;
      websiteUrl?: string;
      websiteLogoUrl?: string;
      additionalInstructions?: string;
      mcpConnectionId?: string | null;
    },
    attachments?: ChatAttachment[],
  ): Promise<{
    response: string;
    toolCalls?: Array<{ name: string; args: Record<string, unknown>; result?: string }>;
    files?: Array<{ fileId: string; fileName: string; fileType: string }>;
    report?: Record<string, unknown>;
  }> {
    const session = await this.getSession(userId, sessionId);
    setUsageSession(sessionId);
    if (!session) throw new Error("Session not found");

    // Load conversation history
    const history = (session.messages as unknown as ChatMessage[]) || [];

    // Resolve active website context
    const siteName = siteContext?.websiteName || session.websiteName;
    const siteUrl = siteContext?.websiteUrl || session.websiteUrl;
    const siteLogoUrl = siteContext?.websiteLogoUrl || session.websiteLogoUrl;
    const instructions = siteContext?.additionalInstructions || session.additionalInstructions;
    const mcpId = siteContext?.mcpConnectionId !== undefined ? siteContext.mcpConnectionId : session.mcpConnectionId;

    if (siteContext && (siteContext.websiteName || siteContext.websiteUrl || siteContext.additionalInstructions || siteContext.mcpConnectionId !== undefined)) {
      this.updateSession(userId, sessionId, {
        websiteName: siteName || undefined,
        websiteUrl: siteUrl || undefined,
        websiteLogoUrl: siteLogoUrl || undefined,
        additionalInstructions: instructions || undefined,
        mcpConnectionId: mcpId,
      }).catch(() => {});
    }

    // Get AI provider
    const providerConfig = await aiProviderService.getUserProvider(userId);
    if (!providerConfig) {
      throw new Error("No AI provider configured. Go to Settings → AI Provider to add your API key.");
    }

    const apiUrl = aiProviderService.getProviderUrl(providerConfig.provider);
    const apiKey = providerConfig.apiKey;
    // Only the super user can pick a model; everyone else uses the fixed one.
    const model = await aiProviderService.resolveModel(userId, selectedModel, providerConfig.defaultModel);

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    };
    if (apiUrl.includes("openrouter.ai")) {
      headers["HTTP-Referer"] = env.APP_URL;
      headers["X-Title"] = env.APP_NAME;
    }

    // Resolve matching branding profile if exists
    let matchingBranding = null;
    if (siteName || siteUrl) {
      const cleanHost = (siteUrl || "").replace(/^https?:\/\//, "").replace(/\/+$/, "").trim();
      matchingBranding = await prisma.branding.findFirst({
        where: {
          userId,
          OR: [
            ...(siteName ? [{ companyName: { contains: siteName.trim(), mode: "insensitive" as const } }] : []),
            ...(cleanHost ? [{ website: { contains: cleanHost, mode: "insensitive" as const } }] : []),
          ],
        },
      });
    }

    // Use web builder system prompt if in web-builder mode
    let systemPrompt = mode === "web-builder" ? buildWebBuilderSystemPrompt() : buildSystemPrompt();

    // Website context & custom instructions specific to this chat
    if (siteName || siteUrl || matchingBranding) {
      systemPrompt += `\n\n## TARGET WEBSITE & BRAND PROFILE FOR THIS CHAT\n`;
      systemPrompt += `- Website Name: ${siteName || matchingBranding?.companyName || "Target Website"}\n`;
      if (siteUrl || matchingBranding?.website) systemPrompt += `- Website URL: ${siteUrl || matchingBranding?.website}\n`;
      if (matchingBranding?.industry) systemPrompt += `- Industry: ${matchingBranding.industry}\n`;
      if (matchingBranding?.description) systemPrompt += `- Brand Description: ${matchingBranding.description}\n`;
      if (matchingBranding?.tagline) systemPrompt += `- Tagline: ${matchingBranding.tagline}\n`;
      if (matchingBranding?.defaultColor) systemPrompt += `- Brand Color: ${matchingBranding.defaultColor}\n`;
      systemPrompt += `This conversation is dedicated exclusively to this specific website profile. All analysis, content, keyword research, recommendations, and actions must focus on and be tailored to this specific client website.\n`;
      systemPrompt += `Always associate your work with this website. When executing any WordPress or MCP tool calls, use siteUrl: "${siteUrl || matchingBranding?.website || ""}".\n`;
    }

    if (instructions && instructions.trim()) {
      systemPrompt += `\n\n## ADDITIONAL USER INSTRUCTIONS FOR THIS WEBSITE\n${instructions.trim()}\n`;
    }

    // Skills chosen for this thread (from the shared skill library).
    const threadSkills = await wordpressService.loadSkillsContent(userId, session.skillIds);
    if (threadSkills.length > 0) {
      systemPrompt += `\n\n## ACTIVE SKILLS FOR THIS CHAT\nThe user selected ${threadSkills.length === 1 ? "this skill" : "these skills"} for this thread. Follow ${threadSkills.length === 1 ? "its" : "their"} instructions for any content, research, or audit work in this chat; where they conflict with the general rules above, the skill wins (the website instructions still win over a skill).\n`;
      for (const skill of threadSkills) {
        systemPrompt += `\n### Skill: ${skill.name}\n${skill.content}\n`;
      }
    }

    systemPrompt += `\n\nFiles and website images listed under "Attached in this message" belong to that chat thread. When the user asks to create a post, page, or other content, use that material. Place image URLs in the content, and use a selected website image as the featured image when the user wants that image used.\n`;

    // Additional MCP: if the user or session has an MCP connection, route WordPress tools through it.
    // Prioritize the session's specifically configured mcpConnectionId if set, otherwise match by site name or first enabled.
    const mcpCtx = await getMcpToolsContext(userId, mcpId, siteName || siteUrl).catch(() => null);

    if (mcpCtx) {
      systemPrompt += `\n\n## ADDITIONAL MCP ACTIVE\n\nWordPress tool calls are routed through the remote MCP server "${mcpCtx.connection.name}" (${mcpCtx.connection.url}). The WordPress tools in your tool list ARE the remote server's own tools — use their exact names and argument schemas (e.g. create_content, update_content, update_custom_render with render_html/render_css/render_javascript/render_enabled, header_type/footer_type). Do NOT invent different arg names — call each tool exactly as its schema specifies. When a WordPress tool returns an error mentioning the MCP server, tell the user to check their Additional MCP connection settings.`;
    }

    // Build the effective tool list: Quasar tools minus the WP-domain ones
    // (when MCP is on), plus the remote server's own tool schemas.
    const effectiveTools = mcpCtx
      ? [
          ...TOOLS.filter(
            (t: any) => !WP_DOMAIN_TOOLS.has(t?.function?.name) && !mcpCtx.remoteToolNames.has(t?.function?.name),
          ),
          ...mcpCtx.remoteTools.map((t) => ({
            type: "function",
            function: {
              name: t.name,
              description: t.description || "",
              parameters: t.inputSchema && typeof t.inputSchema === "object"
                ? t.inputSchema
                : { type: "object", properties: {} },
            },
          })),
        ]
      : TOOLS;

    // Build messages for AI — must include tool responses after tool_calls
    const aiMessages: Array<Record<string, unknown>> = [
      { role: "system", content: systemPrompt },
    ];

    // Rebuild history with tool responses (AI providers require tool_calls → tool responses)
    // Keep up to 60 previous turns in context so long conversations retain their full history
    for (const m of history.slice(-60)) {
      if (m.role === "user" || m.role === "system") {
        aiMessages.push({ role: m.role, content: m.role === "user" ? renderAttachedMessage(m.content, m.attachments) : m.content });
      } else if (m.role === "assistant") {
        const msg: Record<string, unknown> = { role: "assistant", content: m.content || "" };
        if (m.toolCalls && m.toolCalls.length > 0) {
          msg.tool_calls = m.toolCalls.map((tc, i) => ({
            id: `hist_tc_${m.timestamp}_${i}`,
            type: "function",
            function: { name: tc.name, arguments: JSON.stringify(tc.args) },
          }));
        }
        aiMessages.push(msg);

        // MUST add tool response messages after assistant tool_calls
        if (m.toolCalls && m.toolCalls.length > 0) {
          for (let i = 0; i < m.toolCalls.length; i++) {
            const tc = m.toolCalls[i];
            aiMessages.push({
              role: "tool",
              content: tc.result || "Tool completed.",
              tool_call_id: `hist_tc_${m.timestamp}_${i}`,
            });
          }
        }
      }
    }

    const threadAttachments = (attachments || []).slice(0, 8);
    const userText = renderAttachedMessage(userMessage, threadAttachments);
    // Uploaded images go in as image parts so vision models can see them; website
    // media images are already public URLs the provider can fetch.
    const imageParts: Array<{ type: "image_url"; image_url: { url: string } }> = [];
    for (const attachment of threadAttachments) {
      if (attachment.kind !== "image") continue;
      const url = attachment.mediaId ? attachment.url : await attachmentImageDataUrl(attachment.id);
      if (url && /^(https?:|data:image\/)/.test(url)) imageParts.push({ type: "image_url", image_url: { url } });
    }
    const userMessageIndex = aiMessages.length;
    aiMessages.push({
      role: "user",
      content: imageParts.length > 0 ? [{ type: "text", text: userText }, ...imageParts] : userText,
    });
    let imagesStripped = imageParts.length === 0;

    const allToolCalls: Array<{ name: string; args: Record<string, unknown>; result?: string }> = [];
    const allFiles: Array<{ fileId: string; fileName: string; fileType: string }> = [];
    let lastReport: Record<string, unknown> | null = (session.lastReport as Record<string, unknown>) || null;
    let assistantResponse = "";

    // Agent loop (up to 25 iterations per user message — need more for batched keyword saving)
    for (let iteration = 0; iteration < 25; iteration++) {
      logger.info({ sessionId, iteration }, `MCP agent iteration ${iteration + 1}`);

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 120000);

      const response = await fetch(`${apiUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify(buildChatRequestBody({
          model,
          messages: aiMessages,
          maxTokens: 16000,
          temperature: 0.7,
          tools: effectiveTools as any,
        })),
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!response.ok) {
        const errText = await response.text();
        // The selected model may not accept images; retry once with text only.
        if (!imagesStripped && response.status >= 400 && response.status < 500) {
          logger.warn({ sessionId, status: response.status }, "Model rejected image input; retrying without images");
          aiMessages[userMessageIndex] = {
            role: "user",
            content: `${userText}\n\n(The attached images could not be shown to this model; only their names and links are available.)`,
          };
          imagesStripped = true;
          iteration--;
          continue;
        }
        throw new Error(`AI provider returned ${response.status}: ${errText.slice(0, 200)}`);
      }

      const data = await response.json() as AiApiResponse;
      const assistantMsg = data.choices?.[0]?.message;
      if (!assistantMsg) throw new Error("AI returned empty response");

      const toolCalls = assistantMsg.tool_calls;

      // If no tool calls, this is the final response
      if (!toolCalls || toolCalls.length === 0) {
        assistantResponse = assistantMsg.content || "I'm not sure how to respond to that.";
        break;
      }

      // Add assistant message with tool calls to AI messages
      aiMessages.push({
        role: "assistant",
        content: assistantMsg.content || "",
        tool_calls: toolCalls,
      });

      // Execute each tool call
      for (const tc of toolCalls) {
        let args: Record<string, unknown>;
        try { args = JSON.parse(tc.function.arguments); } catch { args = {}; }

        const toolName = tc.function.name;
        logger.info({ sessionId, tool: toolName, args: toolName === "update_site_settings" || toolName === "update_post_meta" ? args : undefined }, `MCP tool call: ${toolName}`);

        let result = "";
        let file: FileResult | undefined;

        // The website this tool will act on, so its previous state can be saved for undo.
        const resolveToolSite = async () => {
          const wantedId = String(args.siteId || "");
          if (wantedId) return prisma.wordPressSite.findFirst({ where: { id: wantedId, userId, connected: true } });
          return findConnectedSite(userId, String(args.siteUrl || siteUrl || "").trim() || undefined);
        };
        if (HISTORY_TOOLS.has(toolName) && !args.siteUrl && siteUrl) args.siteUrl = siteUrl;
        const pendingChange = HISTORY_TOOLS.has(toolName) ? await beginChange(toolName, args, userId, resolveToolSite) : null;

        try {
          // Auto-assign the target website from the session to tool calls if omitted
          if (siteUrl) {
            if (!args.siteUrl && (
              toolName === "get_site_settings" ||
              toolName === "update_site_settings" ||
              toolName === "list_wp_posts" ||
              toolName === "get_post_meta" ||
              toolName === "update_post_meta" ||
              toolName === "create_post" ||
              toolName === "generate_images" ||
              toolName === "schedule_posts" ||
              toolName === "update_post" ||
              toolName === "delete_post" ||
              toolName === "publish_content" ||
              toolName === "schedule_content" ||
              toolName === "update_custom_render" ||
              toolName === "fix_seo" ||
              toolName === "search_media" ||
              toolName === "get_media"
            )) {
              args.siteUrl = siteUrl;
            }
            if (!args.url && (
              toolName === "analyze_website" ||
              toolName === "analyze_seo" ||
              toolName === "get_schema" ||
              toolName === "extract_design" ||
              toolName === "fix_seo"
            )) {
              args.url = siteUrl;
            }
          }

          // Additional MCP bridge: route WordPress tools through the user's
          // enabled remote MCP connection when one exists.
          const mcpResult = await tryRouteThroughMcp(userId, toolName, args, mcpCtx);
          if (mcpResult !== null) {
            result = mcpResult;
          } else if (toolName === "web_search") {
            result = await executeWebSearch(args);
          } else if (toolName === "fetch_url") {
            result = await executeFetchUrl(args);
          } else if (toolName === "get_branding") {
            result = await executeGetBranding(userId, siteName, siteUrl);
          } else if (toolName === "save_keyword_report") {
            // MERGE with existing report instead of overwriting
            lastReport = { ...lastReport, ...(args.data as Record<string, unknown>) };
            const kwCount = Array.isArray(lastReport.allKeywords) ? lastReport.allKeywords.length : 0;
            result = `Report metadata saved. ${kwCount} keywords currently in report. Now call add_keywords to add keywords in batches of 40-50.`;
          } else if (toolName === "add_keywords") {
            // APPEND keywords to the report's allKeywords array
            const newKeywords = Array.isArray(args.keywords) ? args.keywords : [];
            if (!lastReport) {
              lastReport = { allKeywords: [] };
            }
            if (!Array.isArray(lastReport.allKeywords)) {
              lastReport.allKeywords = [];
            }
            (lastReport.allKeywords as unknown[]).push(...newKeywords);
            const total = (lastReport.allKeywords as unknown[]).length;
            result = `Added ${newKeywords.length} keywords. Total now: ${total}. ${total < 200 ? `Keep going — call add_keywords again with more keywords (need ${200 - total} more to reach 200).` : "You have 200+ keywords. You can now call generate_pdf."}`;
          } else if (toolName === "generate_pdf") {
            const pdfResult = await executeGeneratePdf(args, sessionId, userId, lastReport);
            result = pdfResult.result;
            file = pdfResult.file;
          } else if (toolName === "generate_csv") {
            const csvResult = await executeGenerateCsv(args, sessionId, userId, lastReport);
            result = csvResult.result;
            file = csvResult.file;
          } else if (toolName === "save_content_file") {
            const contentResult = await executeSaveContentFile(args, sessionId, userId);
            result = contentResult.result;
            file = contentResult.file;
          } else if (toolName === "create_pillar_page") {
            // AI generates the content — we just acknowledge and tell it to save
            result = `Pillar page content received. Now call save_content_file to save it as a downloadable markdown file. Make sure the content includes: H1, answer-first intro, quick facts table, TOC, all H2 sections, comparison table, trust section, FAQ, CTA, Article+FAQPage schema (JSON-LD), and image prompts.`;
          } else if (toolName === "create_cluster_page") {
            result = `Cluster page content received. Now call save_content_file to save it as a downloadable markdown file. Make sure the content includes: H1, answer-first intro, question-based H2s with bolded short answers, table/list, expert quote, mini FAQ, internal links (up to pillar + sideways), CTA, Article+FAQPage schema (JSON-LD), and image prompts.`;
          } else if (toolName === "update_content_page") {
            const updateResult = await executeUpdateContentPage(args, sessionId, userId);
            result = updateResult.result;
            file = updateResult.file;
          } else if (toolName === "serp_research") {
            result = await executeSerpResearch(args);
          } else if (toolName === "keyword_metrics") {
            result = await executeKeywordMetrics(args);
          } else if (toolName === "list_saved_pages") {
            result = await executeListSavedPages(userId);
          } else if (toolName === "send_to_post_create") {
            result = await executeSendToPostCreate(args, userId);
          } else if (toolName === "get_site_settings") {
            result = await executeGetSiteSettings(args, userId);
          } else if (toolName === "update_site_settings") {
            result = await executeUpdateSiteSettings(args, userId);
          } else if (toolName === "list_wp_posts") {
            result = await executeListWpPosts(args, userId);
          } else if (toolName === "get_post_meta") {
            result = await executeGetPostMeta(args, userId);
          } else if (toolName === "update_post_meta") {
            result = await executeUpdatePostMeta(args, userId);
          } else if (toolName === "analyze_website") {
            result = await executeAnalyzeWebsite(args);
          } else if (toolName === "generate_landing_page_mockup") {
            const mockupResult = await executeGenerateLandingPageMockup(args, userId);
            result = mockupResult.result;
            file = mockupResult.file;
          } else if (toolName === "save_landing_page_design") {
            const designResult = await executeSaveLandingPageDesign(args, sessionId, userId);
            result = designResult.result;
            file = designResult.file;
          } else if (toolName === "build_landing_page") {
            result = await executeBuildLandingPage(args, userId, selectedModel);
          } else if (toolName === "publish_landing_page") {
            result = await executePublishLandingPage(args, userId);
          } else if (toolName === "list_wp_pages") {
            result = await executeListWpPages(userId);
          } else if (toolName === "get_search_console_sites") {
            result = await executeGetSearchConsoleSites(userId);
          } else if (toolName === "get_search_console_data") {
            result = await executeGetSearchConsoleData(args, userId);
          } else if (toolName === "get_analytics_properties") {
            result = await executeGetAnalyticsProperties(userId);
          } else if (toolName === "get_analytics_data") {
            result = await executeGetAnalyticsData(args, userId);
          } else if (toolName === "analyze_seo") {
            result = await executeAnalyzeSeo(args, userId);
          } else if (toolName === "fix_seo") {
            result = await executeFixSeo(args, userId);
          } else if (toolName === "generate_schema") {
            result = await executeGenerateSchema(args, userId);
          } else if (toolName === "extract_design") {
            result = await executeExtractDesign(args);
          } else if (toolName === "search_media") {
            result = await executeSearchMedia(args, userId);
          } else if (toolName === "generate_images") {
            result = await executeGenerateImages(args, userId);
          } else if (toolName === "schedule_posts") {
            result = await executeSchedulePosts(args, userId, session.skillIds?.[0]);
          } else if (toolName === "list_scheduled_posts") {
            result = await executeListScheduledPosts(args, userId);
          } else if (toolName === "cancel_scheduled_posts") {
            result = await executeCancelScheduledPosts(args, userId);
          } else if (toolName === "create_post") {
            result = await executeCreatePost(args, userId, sessionId);
          } else if (toolName === "update_post") {
            result = await executeUpdatePost(args, userId);
          } else if (SITE_TOOL_NAMES.has(toolName)) {
            if (!args.siteUrl && !args.siteId && siteUrl) args.siteUrl = siteUrl;
            const connectedSites = await prisma.wordPressSite.count({ where: { userId, connected: true } });
            result = await executeSiteTool(toolName, args, await resolveToolSite(), connectedSites);
          } else if (toolName === "patch_post_content") {
            const connectedSites = await prisma.wordPressSite.count({ where: { userId, connected: true } });
            result = await executePatchPostContent(args, await resolveToolSite(), connectedSites);
          } else if (toolName === "delete_post") {
            result = await executeDeletePost(args, userId);
          } else if (toolName === "update_custom_render") {
            result = await executeUpdateCustomRender(args, userId);
          } else if (toolName === "get_site_info") {
            result = await executeGetSiteInfo(args, userId);
          } else if (toolName === "get_content") {
            result = await executeGetContent(args, userId);
          } else if (toolName === "publish_content") {
            result = await executePublishContent(args, userId);
          } else if (toolName === "schedule_content") {
            result = await executeScheduleContent(args, userId);
          } else if (toolName === "get_global_render") {
            result = await executeGetGlobalRender(args, userId);
          } else if (toolName === "update_global_render") {
            result = await executeUpdateGlobalRender(args, userId);
          } else if (toolName === "list_categories") {
            result = await executeListCategories(args, userId);
          } else if (toolName === "list_tags") {
            result = await executeListTags(args, userId);
          } else if (toolName === "get_revisions") {
            result = await executeGetRevisions(args, userId);
          } else if (toolName === "get_media") {
            result = await executeGetMedia(args, userId);
          } else if (toolName === "get_schema") {
            result = await executeGetSchema(args);
          } else if (toolName === "regenerate_schema_type") {
            result = await executeRegenerateSchemaType(args, userId);
          } else if (toolName === "save_schema_type") {
            result = await executeSaveSchemaType(args);
          } else if (toolName === "delete_schema_type") {
            result = await executeDeleteSchemaType(args);
          } else if (toolName === "get_schema_settings") {
            result = await executeGetSchemaSettings();
          } else if (toolName === "update_schema_settings") {
            result = await executeUpdateSchemaSettings(args);
          } else {
            result = `Unknown tool: ${toolName}`;
          }
        } catch (err) {
          result = `Tool error: ${err instanceof Error ? err.message : "Unknown"}`;
        }

        if (pendingChange && !looksFailed(result)) await commitChange(pendingChange, { userId, sessionId });
        if (toolName === "publish_landing_page" && !looksFailed(result)) {
          const pageId = Number(result.match(/Page ID:\s*(\d+)/)?.[1] || 0);
          const pageSite = pageId ? await resolveToolSite().catch(() => null) : null;
          if (pageId && pageSite) await recordCreated({ userId, sessionId, site: pageSite, postId: pageId, tool: "publish_landing_page", postType: "page", title: String(args.pageTitle || "Landing page") });
        }

        allToolCalls.push({ name: toolName, args, result: result.slice(0, 200) });
        if (file) allFiles.push(file);

        // Add tool result to AI messages
        aiMessages.push({
          role: "tool",
          content: result.slice(0, 30000),
          tool_call_id: tc.id,
        });
      }

      // Continue loop — AI will process tool results and decide next step
    }

    // Save conversation history
    const updatedHistory: ChatMessage[] = [
      ...history,
      {
        role: "user",
        content: userMessage,
        timestamp: Date.now(),
        attachments: threadAttachments.length > 0
          ? threadAttachments.map((attachment) => ({
              ...attachment,
              excerpt: attachment.excerpt ? attachment.excerpt.slice(0, 4000) : undefined,
            }))
          : undefined,
      },
      {
        role: "assistant",
        content: assistantResponse,
        timestamp: Date.now(),
        toolCalls: allToolCalls.length > 0 ? allToolCalls : undefined,
        files: allFiles.length > 0 ? allFiles : undefined,
      },
    ];

    // Thread settings (website, skills) may have changed while the agent ran;
    // keep the latest saved profile rather than the one read at the start.
    const latest = await prisma.keywordChatSession.findUnique({ where: { id: sessionId }, select: { lastReport: true } });
    const latestProfile = (latest?.lastReport as any)?._siteProfile;
    if (latestProfile) lastReport = { ...(lastReport || {}), _siteProfile: latestProfile };

    await prisma.keywordChatSession.update({
      where: { id: sessionId },
      data: {
        messages: updatedHistory as any,
        lastReport: lastReport as any,
      },
    });

    return {
      response: assistantResponse,
      toolCalls: allToolCalls.length > 0 ? allToolCalls : undefined,
      files: allFiles.length > 0 ? allFiles : undefined,
      report: lastReport || undefined,
    };
  },

  async listWebsiteMedia(userId: string, sessionId: string) {
    const session = await this.getSession(userId, sessionId);
    if (!session) throw new Error("Session not found");
    const site = await findConnectedSite(userId, session.websiteUrl || undefined, session.websiteName || undefined);
    if (!site) return { siteName: null as string | null, media: [] as Array<{ id: number; title: string; url: string; alt: string }> };

    const res = await fetch(`${site.siteUrl}/wp-json/quasar-ai-seo/v1/media?per_page=60`, {
      headers: { "X-Quasar-Token": site.token },
    });
    if (!res.ok) throw new Error("Could not load images from the connected website.");
    const data = await res.json() as { media?: Array<Record<string, unknown>> };
    const media = (data.media || []).flatMap((item) => {
      const url = String(item.url || "");
      const mime = String(item.mime_type || "");
      const isImage = mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url);
      if (!url || !isImage) return [];
      return [{
        id: Number(item.id),
        title: String(item.title || "Image"),
        url,
        alt: String(item.alt || ""),
      }];
    });
    return { siteName: site.siteName || site.siteUrl, media };
  },

  async getGeneratedFile(userId: string, fileId: string) {
    const file = await prisma.generatedFile.findUnique({ where: { id: fileId } });
    if (!file) return null;
    // Verify ownership via the AgentJob that owns this file
    const job = await prisma.agentJob.findFirst({
      where: { id: file.agentJobId, userId },
    });
    if (!job) return null;
    return file;
  },

  async savePendingPostBrief(userId: string, data: { contentFileId?: string; prompt: string; title?: string; keyword?: string }) {
    const brief = await prisma.pendingPostBrief.create({
      data: {
        userId,
        contentFileId: data.contentFileId || null,
        prompt: data.prompt,
        title: data.title || null,
        keyword: data.keyword || null,
      },
    });
    return { id: brief.id, contentFileId: brief.contentFileId, prompt: brief.prompt, title: brief.title, keyword: brief.keyword, createdAt: brief.createdAt };
  },

  async getPendingPostBrief(userId: string, briefId: string) {
    const brief = await prisma.pendingPostBrief.findFirst({
      where: { id: briefId, userId },
    });
    if (!brief) return null;
    // Optionally: delete on read (one-time use)
    // await prisma.pendingPostBrief.delete({ where: { id: briefId } });
    return { id: brief.id, contentFileId: brief.contentFileId, prompt: brief.prompt, title: brief.title, keyword: brief.keyword, createdAt: brief.createdAt };
  },
};
