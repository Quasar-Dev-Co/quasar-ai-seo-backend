import { dataForSEOClient } from "./dataforseo.client.js";
import { logger } from "../config/logger.js";
const MARKET_LOCATION_MAP = {
    US: 2840,
    GB: 2826,
    CA: 2128,
    AU: 2036,
    DE: 2276,
    FR: 2250,
    NL: 2624,
    ES: 2392,
    IT: 2380,
    BD: 2332,
    IN: 2934,
};
const COUNTRY_NAME_TO_CODE = {
    "united states": "US",
    "united kingdom": "GB",
    "canada": "CA",
    "australia": "AU",
    "germany": "DE",
    "france": "FR",
    "netherlands": "NL",
    "spain": "ES",
    "italy": "IT",
    "bangladesh": "BD",
    "india": "IN",
};
const LANGUAGE_NAME_TO_CODE = {
    english: "en",
    dutch: "nl",
    bangla: "bn",
    bengali: "bn",
    german: "de",
    spanish: "es",
    french: "fr",
};
export const auditKeywordService = {
    describeStage() {
        return {
            name: "keyword-intelligence",
            description: "Fetch ranking keywords, SERP competitors, search volume, CPC, and opportunity gaps from external SEO providers.",
            outputs: ["rankings", "keyword_gaps", "competitors"],
        };
    },
    async enrich(target, market, language) {
        const marketKey = market.toUpperCase();
        const countryCode = COUNTRY_NAME_TO_CODE[market.toLowerCase()] ?? marketKey;
        const locationCode = MARKET_LOCATION_MAP[countryCode] ?? 2840;
        const languageCode = LANGUAGE_NAME_TO_CODE[language.toLowerCase()] ?? language.toLowerCase();
        const targetDomain = target.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
        logger.info({ targetDomain, market, countryCode, locationCode, language, languageCode }, "Starting keyword enrichment");
        let keywords = await dataForSEOClient.fetchKeywordsForSite(targetDomain, locationCode, languageCode, 100);
        keywords = keywords
            .filter((k) => k.searchVolume > 0)
            .sort((a, b) => b.searchVolume - a.searchVolume)
            .slice(0, 30);
        const competitors = await dataForSEOClient.fetchCompetitors(targetDomain, locationCode, languageCode, 20).catch((error) => {
            logger.warn({ error }, "Competitors fetch failed, continuing with keywords only");
            return [];
        });
        logger.info({ keywordCount: keywords.length, competitorCount: competitors.length }, "Keyword enrichment completed");
        return { keywords, competitors };
    },
};
//# sourceMappingURL=audit-keyword.service.js.map