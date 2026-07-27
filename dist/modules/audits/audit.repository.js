import { prisma } from "../../lib/prisma.js";
const auditJobInclude = {
    website: {
        include: {
            project: true,
        },
    },
    crawledPages: true,
    keywordRankings: true,
    serpCompetitors: true,
    report: true,
};
function toSlug(input) {
    return input
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80);
}
function normalizeUrl(input) {
    const url = new URL(input);
    return {
        normalizedUrl: `${url.protocol}//${url.host}${url.pathname === "/" ? "" : url.pathname}`,
        host: url.host.toLowerCase(),
    };
}
function mapCrawledPage(page) {
    return {
        id: page.id,
        auditJobId: page.auditJobId,
        url: page.url,
        statusCode: page.statusCode,
        title: page.title,
        metaDescription: page.metaDescription,
        h1: page.h1,
        canonicalUrl: page.canonicalUrl,
        htmlLang: page.htmlLang,
        wordCount: page.wordCount,
        internalLinksCount: page.internalLinksCount,
        externalLinksCount: page.externalLinksCount,
        indexable: page.indexable,
        httpsEnabled: page.httpsEnabled,
        loadTimeMs: page.loadTimeMs,
        isMobileFriendly: page.isMobileFriendly,
        schemaTypes: page.schemaTypes ?? [],
        robotsTxtContent: page.robotsTxtContent,
        aiCrawlerAccess: page.aiCrawlerAccess ?? [],
        createdAt: page.createdAt.toISOString(),
        updatedAt: page.updatedAt.toISOString(),
    };
}
function mapKeywordRanking(k) {
    return {
        id: k.id,
        auditJobId: k.auditJobId,
        keyword: k.keyword,
        searchVolume: k.searchVolume,
        competition: k.competition,
        cpc: k.cpc,
        position: k.position,
        url: k.url,
        createdAt: k.createdAt.toISOString(),
        updatedAt: k.updatedAt.toISOString(),
    };
}
function mapSerpCompetitor(c) {
    return {
        id: c.id,
        auditJobId: c.auditJobId,
        domain: c.domain,
        visibility: c.visibility,
        estimatedTraffic: c.estimatedTraffic?.toString() ?? null,
        keywordsCount: c.keywordsCount,
        relevance: c.relevance,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
    };
}
function mapReport(r) {
    if (!r)
        return null;
    return {
        id: r.id,
        auditJobId: r.auditJobId,
        overallScore: r.overallScore,
        technicalScore: r.technicalScore,
        contentScore: r.contentScore,
        authorityScore: r.authorityScore,
        uxScore: r.uxScore,
        summary: r.summary,
        recommendations: r.recommendations,
        reportJson: r.reportJson,
        filePath: r.filePath,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
    };
}
function mapAuditJob(job) {
    return {
        id: job.id,
        websiteId: job.websiteId,
        websiteUrl: job.website.url,
        websiteHost: job.website.host,
        projectId: job.website.project.id,
        projectName: job.website.project.name,
        url: job.website.url,
        market: job.market,
        language: job.language,
        niche: job.niche ?? undefined,
        notes: job.notes ?? undefined,
        status: job.status,
        startedAt: job.startedAt?.toISOString() ?? null,
        completedAt: job.completedAt?.toISOString() ?? null,
        createdAt: job.createdAt.toISOString(),
        updatedAt: job.updatedAt.toISOString(),
        crawledPages: job.crawledPages.map(mapCrawledPage),
        keywordRankings: job.keywordRankings.map(mapKeywordRanking),
        serpCompetitors: job.serpCompetitors.map(mapSerpCompetitor),
        report: mapReport(job.report),
    };
}
async function ensureWebsite(input) {
    const { normalizedUrl, host } = normalizeUrl(input.url);
    const projectName = host.replace(/^www\./, "");
    const projectSlug = toSlug(projectName);
    const project = await prisma.project.upsert({
        where: { slug: projectSlug },
        update: {
            name: projectName,
        },
        create: {
            name: projectName,
            slug: projectSlug,
            description: `Auto-created project for ${projectName}`,
        },
    });
    return prisma.website.upsert({
        where: { host },
        update: {
            url: normalizedUrl,
            name: projectName,
            projectId: project.id,
        },
        create: {
            url: normalizedUrl,
            host,
            name: projectName,
            projectId: project.id,
        },
    });
}
export const auditRepository = {
    async create(input) {
        const website = await ensureWebsite(input);
        const record = await prisma.auditJob.create({
            data: {
                websiteId: website.id,
                market: input.market,
                language: input.language,
                niche: input.niche,
                notes: input.notes,
            },
            include: auditJobInclude,
        });
        return mapAuditJob(record);
    },
    async findById(id) {
        const record = await prisma.auditJob.findUnique({
            where: { id },
            include: auditJobInclude,
        });
        return record ? mapAuditJob(record) : null;
    },
    async list() {
        const records = await prisma.auditJob.findMany({
            include: auditJobInclude,
            orderBy: {
                createdAt: "desc",
            },
        });
        return records.map(mapAuditJob);
    },
    async delete(id) {
        await prisma.auditJob.delete({
            where: { id },
        });
    },
    async updateStatus(id, status) {
        const data = { status };
        if (status === "crawling" || status === "enriching" || status === "analyzing" || status === "reporting") {
            data.startedAt = new Date();
        }
        if (status === "completed" || status === "failed") {
            data.completedAt = new Date();
        }
        await prisma.auditJob.update({ where: { id }, data });
    },
    async saveCrawledPage(auditJobId, data) {
        const page = await prisma.crawledPage.create({
            data: {
                auditJobId,
                url: data.url,
                statusCode: data.statusCode,
                title: data.title,
                metaDescription: data.metaDescription,
                h1: data.h1,
                canonicalUrl: data.canonicalUrl,
                htmlLang: data.htmlLang,
                wordCount: data.wordCount,
                internalLinksCount: data.internalLinksCount,
                externalLinksCount: data.externalLinksCount,
                indexable: data.indexable,
                httpsEnabled: data.httpsEnabled,
                loadTimeMs: data.loadTimeMs,
                isMobileFriendly: data.isMobileFriendly,
                schemaTypes: data.schemaTypes,
                robotsTxtContent: data.robotsTxtContent,
                aiCrawlerAccess: data.aiCrawlerAccess,
            },
        });
        return mapCrawledPage(page);
    },
    async saveKeywordRankings(auditJobId, keywords) {
        if (keywords.length === 0)
            return;
        await prisma.keywordRanking.createMany({
            data: keywords.map((k) => ({
                auditJobId,
                keyword: k.keyword,
                searchVolume: k.searchVolume,
                competition: k.competition,
                cpc: k.cpc,
                position: k.position,
                url: k.url,
            })),
        });
    },
    async saveSerpCompetitors(auditJobId, competitors) {
        if (competitors.length === 0)
            return;
        await prisma.serpCompetitor.createMany({
            data: competitors.map((c) => ({
                auditJobId,
                domain: c.domain,
                visibility: c.visibility,
                estimatedTraffic: c.estimatedTraffic,
                keywordsCount: c.keywordsCount,
                relevance: c.relevance,
            })),
        });
    },
    async saveReport(auditJobId, data) {
        const report = await prisma.auditReport.create({
            data: {
                auditJobId,
                overallScore: data.overallScore,
                technicalScore: data.technicalScore,
                contentScore: data.contentScore,
                authorityScore: data.authorityScore,
                uxScore: data.uxScore,
                summary: data.summary,
                recommendations: data.recommendations,
                reportJson: data.reportJson,
                filePath: data.filePath,
            },
        });
        return mapReport(report);
    },
};
//# sourceMappingURL=audit.repository.js.map