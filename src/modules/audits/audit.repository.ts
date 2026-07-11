import type { Prisma } from "@prisma/client";

import { prisma } from "../../lib/prisma.js";
import type { AuditJobRecord, CrawledPageRecord, CreateAuditInput } from "../../types/audit.js";

const auditJobInclude = {
  website: {
    include: {
      project: true,
    },
  },
  crawledPages: true,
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
    createdAt: page.createdAt.toISOString(),
    updatedAt: page.updatedAt.toISOString(),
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
    },
  ): Promise<CrawledPageRecord> {
    const page = await prisma.crawledPage.create({
      data: {
        auditJobId,
        ...data,
      },
    });

    return mapCrawledPage(page);
  },
};
