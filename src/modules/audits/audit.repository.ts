import type { Prisma } from "@prisma/client";

import { prisma } from "../../lib/prisma.js";
import type { AuditJobRecord, CreateAuditInput } from "../../types/audit.js";

const auditJobInclude = {
  website: {
    include: {
      project: true,
    },
  },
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
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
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
};
