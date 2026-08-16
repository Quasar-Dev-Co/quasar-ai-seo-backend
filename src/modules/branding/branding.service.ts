import * as cheerio from "cheerio";
import { logger } from "../../config/logger.js";
import { brandingRepository, type BrandingCreateInput, type BrandingUpdateInput } from "./branding.repository.js";
import { env } from "../../config/env.js";

export class BrandingServiceError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "BrandingServiceError";
    this.statusCode = statusCode;
  }
}

export const brandingService = {
  async getAllBranding(userId: string) {
    return brandingRepository.findAllByUser(userId);
  },

  async getBranding(userId: string, brandingId: string) {
    const branding = await brandingRepository.findById(userId, brandingId);
    if (!branding) {
      throw new BrandingServiceError("Branding not found.", 404);
    }
    return branding;
  },

  async createBranding(userId: string, data: {
    companyName: string;
    description?: string;
    website?: string;
    defaultColor?: string;
    logoUrl?: string;
    industry?: string;
    tagline?: string;
    email?: string;
    phone?: string;
    address?: string;
    socialLinks?: Record<string, string>;
    isDefault?: boolean;
  }) {
    if (!data.companyName || data.companyName.trim().length === 0) {
      throw new BrandingServiceError("Company name is required.", 400);
    }

    const input: BrandingCreateInput = {
      userId,
      companyName: data.companyName.trim(),
      description: data.description ?? "",
      website: data.website ?? "",
      defaultColor: data.defaultColor ?? "#d946ef",
      logoUrl: data.logoUrl,
      industry: data.industry ?? "",
      tagline: data.tagline ?? "",
      email: data.email ?? "",
      phone: data.phone ?? "",
      address: data.address ?? "",
      socialLinks: data.socialLinks ?? {},
      isDefault: data.isDefault ?? false,
    };

    logger.info({ userId, companyName: input.companyName }, "Branding created");
    return brandingRepository.create(input);
  },

  async updateBranding(userId: string, brandingId: string, data: BrandingUpdateInput) {
    const existing = await brandingRepository.findById(userId, brandingId);
    if (!existing) {
      throw new BrandingServiceError("Branding not found.", 404);
    }

    if (data.companyName !== undefined && data.companyName.trim().length === 0) {
      throw new BrandingServiceError("Company name cannot be empty.", 400);
    }

    return brandingRepository.update(userId, brandingId, data);
  },

  async deleteBranding(userId: string, brandingId: string) {
    const deleted = await brandingRepository.delete(userId, brandingId);
    if (!deleted) {
      throw new BrandingServiceError("Branding not found.", 404);
    }
    return { success: true };
  },

  async extractBrandInfoFromWebsite(companyName: string, website: string) {
    if (!website || !companyName) {
      throw new BrandingServiceError("Company name and website are required.", 400);
    }

    const crawled = await crawlWebsite(website);

    const systemPrompt = `You are a brand information extractor. Given a company name, website, and crawled website content, return a JSON object with extracted brand details.

## Output Format (valid JSON only, no markdown):
{
  "industry": "short industry name",
  "tagline": "company tagline or slogan",
  "description": "2-3 sentence company description",
  "email": "contact email or empty string",
  "phone": "contact phone or empty string",
  "address": "company address or empty string",
  "socialLinks": {
    "twitter": "url or empty string",
    "linkedin": "url or empty string",
    "facebook": "url or empty string",
    "instagram": "url or empty string",
    "youtube": "url or empty string"
  }
}

## Rules:
1. Return ONLY valid JSON, no markdown, no explanation.
2. Use the crawled website content and company name to infer values.
3. If a value cannot be found, use an empty string for strings and empty object for socialLinks unknowns.
4. Be concise and accurate.`;

    const userPrompt = `Company name: ${companyName}\nWebsite: ${website}\n\nCrawled website content:\n${crawled ? JSON.stringify(crawled) : "Could not fetch website."}\n\nExtract the brand details and return as JSON.`;

    const res = await fetch(`${env.WINDSURF_API_URL}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.WINDSURF_API_KEY ?? ""}`,
      },
      body: JSON.stringify({
        model: env.WINDSURF_DEFAULT_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.2,
        max_tokens: 2048,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "Unknown error");
      throw new BrandingServiceError(`AI extraction failed: ${text}`, 502);
    }

    const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content ?? "";
    const clean = content.replace(/```json|```/g, "").trim();

    try {
      const parsed = JSON.parse(clean) as {
        industry?: string;
        tagline?: string;
        description?: string;
        email?: string;
        phone?: string;
        address?: string;
        socialLinks?: Record<string, string>;
      };

      return {
        industry: parsed.industry ?? "",
        tagline: parsed.tagline ?? "",
        description: parsed.description ?? "",
        email: parsed.email ?? "",
        phone: parsed.phone ?? "",
        address: parsed.address ?? "",
        socialLinks: {
          twitter: parsed.socialLinks?.twitter ?? "",
          linkedin: parsed.socialLinks?.linkedin ?? "",
          facebook: parsed.socialLinks?.facebook ?? "",
          instagram: parsed.socialLinks?.instagram ?? "",
          youtube: parsed.socialLinks?.youtube ?? "",
        },
      };
    } catch (error) {
      logger.error({ content, error }, "Failed to parse AI brand extraction");
      throw new BrandingServiceError("AI returned invalid format.", 502);
    }
  },
};

async function crawlWebsite(url: string): Promise<{ title: string; metaDescription: string; headings: string[]; text: string } | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": env.CRAWLER_USER_AGENT },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const $ = cheerio.load(html);

    const title = $("title").text().trim();
    const metaDescription = $('meta[name="description"]').attr("content")?.trim() || "";
    const headings: string[] = [];
    $("h1, h2, h3").each((_, el) => {
      const text = $(el).text().trim();
      if (text) headings.push(text);
    });

    $("script, style, nav, footer, header").remove();
    const text = $("body").text().replace(/\s+/g, " ").trim().slice(0, 8000);

    return { title, metaDescription, headings, text };
  } catch (error) {
    logger.warn({ url, error }, "Failed to crawl brand website");
    return null;
  }
}
