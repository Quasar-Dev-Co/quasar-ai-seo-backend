import type { Prisma } from "@prisma/client";

import { prisma } from "../../lib/prisma.js";
import type { AuditJobRecord, AuditReportRecord, CrawledPageRecord, CreateAuditInput, KeywordRankingRecord, SerpCompetitorRecord } from "../../types/audit.js";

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
} satisfies Prisma.AuditJobInclude;

type AuditJobWithRelations = Prisma.AuditJobGetPayload<{
  include: typeof auditJobInclude;
}>;

function toSlug(input: string) {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function normalizeUrl(input: string) {
  const url = new URL(input);

  return {
    normalizedUrl: `${url.protocol}//${url.host}${url.pathname === "/" ? "" : url.pathname}`,
    host: url.host.toLowerCase(),
  };
}

function mapCrawledPage(page: AuditJobWithRelations["crawledPages"][number]): CrawledPageRecord {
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
    schemaTypes: (page.schemaTypes as string[] | null) ?? [],
    robotsTxtContent: page.robotsTxtContent,
    aiCrawlerAccess: (page.aiCrawlerAccess as { crawler: string; owner: string; purpose: string; status: string }[] | null) ?? [],
    createdAt: page.createdAt.toISOString(),
    updatedAt: page.updatedAt.toISOString(),
  };
}

function mapKeywordRanking(k: AuditJobWithRelations["keywordRankings"][number]): KeywordRankingRecord {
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

function mapSerpCompetitor(c: AuditJobWithRelations["serpCompetitors"][number]): SerpCompetitorRecord {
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

function mapReport(r: AuditJobWithRelations["report"]): AuditReportRecord | null {
  if (!r) return null;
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
    reportJson: r.reportJson as Record<string, unknown>,
    filePath: r.filePath,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function mapAuditJob(job: AuditJobWithRelations): AuditJobRecord {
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

async function ensureWebsite(input: CreateAuditInput) {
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
  async create(input: CreateAuditInput): Promise<AuditJobRecord> {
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

  async findById(id: string): Promise<AuditJobRecord | null> {
    const record = await prisma.auditJob.findUnique({
      where: { id },
      include: auditJobInclude,
    });

    return record ? mapAuditJob(record) : null;
  },

  async list(): Promise<AuditJobRecord[]> {
    const records = await prisma.auditJob.findMany({
      include: auditJobInclude,
      orderBy: {
        createdAt: "desc",
      },
    });

    return records.map(mapAuditJob);
  },

  async delete(id: string): Promise<void> {
    await prisma.auditJob.delete({
      where: { id },
    });
  },

  async updateStatus(id: string, status: AuditJobRecord["status"]): Promise<void> {
    const data: Prisma.AuditJobUpdateInput = { status };

    if (status === "crawling" || status === "enriching" || status === "analyzing" || status === "reporting") {
      data.startedAt = new Date();
    }

    if (status === "completed" || status === "failed") {
      data.completedAt = new Date();
    }

    await prisma.auditJob.update({ where: { id }, data });
  },

  async saveCrawledPage(
    auditJobId: string,
    data: {
      url: string;
      statusCode: number;
      title: string | null;
      metaDescription: string | null;
      h1: string | null;
      canonicalUrl: string | null;
      htmlLang: string | null;
      wordCount: number;
      internalLinksCount: number;
      externalLinksCount: number;
      indexable: boolean;
      httpsEnabled: boolean;
      loadTimeMs: number;
      isMobileFriendly: boolean | null;
      schemaTypes: string[];
      robotsTxtContent: string | null;
      aiCrawlerAccess: { crawler: string; owner: string; purpose: string; status: string }[];
    },
  ): Promise<CrawledPageRecord> {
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
        schemaTypes: data.schemaTypes as Prisma.InputJsonValue,
        robotsTxtContent: data.robotsTxtContent,
        aiCrawlerAccess: data.aiCrawlerAccess as Prisma.InputJsonValue,
      },
    });

    return mapCrawledPage(page);
  },

  async saveKeywordRankings(
    auditJobId: string,
    keywords: Array<{
      keyword: string;
      searchVolume: number;
      competition: number | null;
      cpc: number | null;
      position: number | null;
      url: string | null;
    }>,
  ): Promise<void> {
    if (keywords.length === 0) return;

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

  async saveSerpCompetitors(
    auditJobId: string,
    competitors: Array<{
      domain: string;
      visibility: number | null;
      estimatedTraffic: bigint | null;
      keywordsCount: number | null;
      relevance: number | null;
    }>,
  ): Promise<void> {
    if (competitors.length === 0) return;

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

  async saveReport(
    auditJobId: string,
    data: {
      overallScore: number;
      technicalScore: number;
      contentScore: number;
      authorityScore: number;
      uxScore: number;
      summary: string;
      recommendations: string;
      reportJson: Record<string, unknown>;
      filePath: string | null;
    },
  ): Promise<AuditReportRecord> {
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
        reportJson: data.reportJson as Prisma.InputJsonValue,
        filePath: data.filePath,
      },
    });

    return mapReport(report)!;
  },
};
