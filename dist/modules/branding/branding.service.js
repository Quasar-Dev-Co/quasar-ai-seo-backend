import * as cheerio from "cheerio";
import { logger } from "../../config/logger.js";
import { brandingRepository } from "./branding.repository.js";
import { env } from "../../config/env.js";
import { aiProviderService, buildChatRequestBody } from "../ai-provider/ai-provider.service.js";
export class BrandingServiceError extends Error {
    statusCode;
    constructor(message, statusCode = 400) {
        super(message);
        this.name = "BrandingServiceError";
        this.statusCode = statusCode;
    }
}
export const brandingService = {
    async getAllBranding(userId) {
        return brandingRepository.findAllByUser(userId);
    },
    async getBranding(userId, brandingId) {
        const branding = await brandingRepository.findById(userId, brandingId);
        if (!branding) {
            throw new BrandingServiceError("Branding not found.", 404);
        }
        return branding;
    },
    async createBranding(userId, data) {
        if (!data.companyName || data.companyName.trim().length === 0) {
            throw new BrandingServiceError("Company name is required.", 400);
        }
        const input = {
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
    async updateBranding(userId, brandingId, data) {
        const existing = await brandingRepository.findById(userId, brandingId);
        if (!existing) {
            throw new BrandingServiceError("Branding not found.", 404);
        }
        if (data.companyName !== undefined && data.companyName.trim().length === 0) {
            throw new BrandingServiceError("Company name cannot be empty.", 400);
        }
        return brandingRepository.update(userId, brandingId, data);
    },
    async deleteBranding(userId, brandingId) {
        const deleted = await brandingRepository.delete(userId, brandingId);
        if (!deleted) {
            throw new BrandingServiceError("Branding not found.", 404);
        }
        return { success: true };
    },
    async extractBrandInfoFromWebsite(companyName, website, userId) {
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
3. Look at the crawled emails, phones, socialLinks, and footerText carefully — use those directly if found.
4. If a value cannot be found, use an empty string.
5. Be concise and accurate.`;
        const userPrompt = `Company name: ${companyName}\nWebsite: ${website}\n\nCrawled website content:\n${crawled ? JSON.stringify(crawled) : "Could not fetch website."}\n\nExtract the brand details and return as JSON.`;
        // Resolve AI provider: user's saved key → server OpenAI key
        let apiUrl = "https://api.openai.com/v1";
        let apiKey = env.OPENAI_API_KEY || "";
        let model = env.OPENAI_MODEL;
        if (userId) {
            const providerConfig = await aiProviderService.getUserProvider(userId);
            if (providerConfig) {
                apiUrl = aiProviderService.getProviderUrl(providerConfig.provider);
                apiKey = providerConfig.apiKey;
                model = providerConfig.defaultModel;
            }
        }
        if (!apiKey) {
            throw new BrandingServiceError("No AI provider configured. Go to Settings → AI Provider to add your API key.", 400);
        }
        const headers = {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
        };
        if (apiUrl.includes("openrouter.ai")) {
            headers["HTTP-Referer"] = env.APP_URL;
            headers["X-Title"] = env.APP_NAME;
        }
        const res = await fetch(`${apiUrl}/chat/completions`, {
            method: "POST",
            headers,
            body: JSON.stringify(buildChatRequestBody({
                model,
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userPrompt },
                ],
                temperature: 0.2,
                maxTokens: 2048,
            })),
        });
        if (!res.ok) {
            const text = await res.text().catch(() => "Unknown error");
            throw new BrandingServiceError(`AI extraction failed: ${text}`, 502);
        }
        const data = await res.json();
        const content = data.choices?.[0]?.message?.content ?? "";
        const clean = content.replace(/```json|```/g, "").trim();
        let parsed;
        try {
            parsed = JSON.parse(clean);
        }
        catch (error) {
            logger.error({ content, error }, "Failed to parse AI brand extraction");
            throw new BrandingServiceError("AI returned invalid format.", 502);
        }
        // Use crawled data as fallback when AI returns empty
        const crawledEmail = crawled?.emails?.[0] ?? "";
        const crawledPhone = crawled?.phones?.[0] ?? "";
        return {
            industry: parsed.industry ?? "",
            tagline: parsed.tagline ?? "",
            description: parsed.description ?? "",
            email: parsed.email || crawledEmail,
            phone: parsed.phone || crawledPhone,
            address: parsed.address ?? "",
            socialLinks: {
                twitter: parsed.socialLinks?.twitter || crawled?.socialLinks?.twitter || "",
                linkedin: parsed.socialLinks?.linkedin || crawled?.socialLinks?.linkedin || "",
                facebook: parsed.socialLinks?.facebook || crawled?.socialLinks?.facebook || "",
                instagram: parsed.socialLinks?.instagram || crawled?.socialLinks?.instagram || "",
                youtube: parsed.socialLinks?.youtube || crawled?.socialLinks?.youtube || "",
            },
        };
    },
};
async function crawlWebsite(url) {
    try {
        const res = await fetch(url, {
            headers: { "User-Agent": env.CRAWLER_USER_AGENT },
            signal: AbortSignal.timeout(15000),
        });
        if (!res.ok)
            return null;
        const html = await res.text();
        const $ = cheerio.load(html);
        const title = $("title").text().trim();
        const metaDescription = $('meta[name="description"]').attr("content")?.trim() || "";
        const headings = [];
        $("h1, h2, h3").each((_, el) => {
            const text = $(el).text().trim();
            if (text)
                headings.push(text);
        });
        // Extract emails from mailto: links and text
        const emails = new Set();
        $('a[href^="mailto:"]').each((_, el) => {
            const href = $(el).attr("href") ?? "";
            const email = href.replace("mailto:", "").split("?")[0].trim();
            if (email && email.includes("@"))
                emails.add(email);
        });
        const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
        const bodyTextForEmails = $("body").text();
        let m;
        while ((m = emailRegex.exec(bodyTextForEmails)) !== null) {
            if (!m[0].includes("sentry") && !m[0].includes("example.com"))
                emails.add(m[0]);
        }
        // Extract phones from tel: links and text
        const phones = new Set();
        $('a[href^="tel:"]').each((_, el) => {
            const href = $(el).attr("href") ?? "";
            const phone = href.replace("tel:", "").trim();
            if (phone)
                phones.add(phone);
        });
        const phoneRegex = /(\+?\d[\d\s().-]{8,}\d)/g;
        while ((m = phoneRegex.exec(bodyTextForEmails)) !== null) {
            const p = m[0].trim();
            if (p.length >= 10 && !p.match(/^\d{4}$/))
                phones.add(p);
        }
        // Extract social links from <a> tags
        const socialLinks = {};
        $("a[href]").each((_, el) => {
            const href = $(el).attr("href") ?? "";
            try {
                const fullUrl = new URL(href, url).href;
                if (fullUrl.includes("twitter.com") || fullUrl.includes("x.com"))
                    socialLinks.twitter = fullUrl;
                else if (fullUrl.includes("linkedin.com"))
                    socialLinks.linkedin = fullUrl;
                else if (fullUrl.includes("facebook.com"))
                    socialLinks.facebook = fullUrl;
                else if (fullUrl.includes("instagram.com"))
                    socialLinks.instagram = fullUrl;
                else if (fullUrl.includes("youtube.com") || fullUrl.includes("youtu.be"))
                    socialLinks.youtube = fullUrl;
            }
            catch { }
        });
        // Extract footer text (often has address)
        const footerText = $("footer").text().replace(/\s+/g, " ").trim().slice(0, 2000);
        $("script, style, nav, footer, header").remove();
        const text = $("body").text().replace(/\s+/g, " ").trim().slice(0, 8000);
        return {
            title,
            metaDescription,
            headings,
            text,
            emails: [...emails].slice(0, 5),
            phones: [...phones].slice(0, 5),
            socialLinks,
            footerText,
        };
    }
    catch (error) {
        logger.warn({ url, error }, "Failed to crawl brand website");
        return null;
    }
}
//# sourceMappingURL=branding.service.js.map