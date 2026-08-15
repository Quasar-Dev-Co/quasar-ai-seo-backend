import { prisma } from "../../lib/prisma.js";

export interface BrandingCreateInput {
  userId: string;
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
}

export interface BrandingUpdateInput {
  companyName?: string;
  description?: string;
  website?: string;
  defaultColor?: string;
  logoUrl?: string | null;
  industry?: string;
  tagline?: string;
  email?: string;
  phone?: string;
  address?: string;
  socialLinks?: Record<string, string>;
  isDefault?: boolean;
}

function mapBranding(b: any) {
  return {
    id: b.id,
    userId: b.userId,
    companyName: b.companyName,
    description: b.description,
    website: b.website,
    defaultColor: b.defaultColor,
    logoUrl: b.logoUrl,
    industry: b.industry,
    tagline: b.tagline,
    email: b.email,
    phone: b.phone,
    address: b.address,
    socialLinks: b.socialLinks,
    isDefault: b.isDefault,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  };
}

export const brandingRepository = {
  async findAllByUser(userId: string) {
    const brandings = await prisma.branding.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
    return brandings.map(mapBranding);
  },

  async findById(userId: string, brandingId: string) {
    const branding = await prisma.branding.findFirst({
      where: { id: brandingId, userId },
    });
    return branding ? mapBranding(branding) : null;
  },

  async create(data: BrandingCreateInput) {
    if (data.isDefault) {
      await prisma.branding.updateMany({
        where: { userId: data.userId, isDefault: true },
        data: { isDefault: false },
      });
    }
    const branding = await prisma.branding.create({
      data: {
        userId: data.userId,
        companyName: data.companyName,
        description: data.description ?? "",
        website: data.website ?? "",
        defaultColor: data.defaultColor ?? "#d946ef",
        logoUrl: data.logoUrl ?? null,
        industry: data.industry ?? "",
        tagline: data.tagline ?? "",
        email: data.email ?? "",
        phone: data.phone ?? "",
        address: data.address ?? "",
        socialLinks: data.socialLinks ?? {},
        isDefault: data.isDefault ?? false,
      },
    });
    return mapBranding(branding);
  },

  async update(userId: string, brandingId: string, data: BrandingUpdateInput) {
    if (data.isDefault) {
      await prisma.branding.updateMany({
        where: { userId, isDefault: true },
        data: { isDefault: false },
      });
    }
    const updateData: Record<string, unknown> = {};
    if (data.companyName !== undefined) updateData.companyName = data.companyName;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.website !== undefined) updateData.website = data.website;
    if (data.defaultColor !== undefined) updateData.defaultColor = data.defaultColor;
    if (data.logoUrl !== undefined) updateData.logoUrl = data.logoUrl;
    if (data.industry !== undefined) updateData.industry = data.industry;
    if (data.tagline !== undefined) updateData.tagline = data.tagline;
    if (data.email !== undefined) updateData.email = data.email;
    if (data.phone !== undefined) updateData.phone = data.phone;
    if (data.address !== undefined) updateData.address = data.address;
    if (data.socialLinks !== undefined) updateData.socialLinks = data.socialLinks;
    if (data.isDefault !== undefined) updateData.isDefault = data.isDefault;

    await prisma.branding.updateMany({
      where: { id: brandingId, userId },
      data: updateData,
    });
    return this.findById(userId, brandingId);
  },

  async delete(userId: string, brandingId: string) {
    const result = await prisma.branding.deleteMany({
      where: { id: brandingId, userId },
    });
    return result.count > 0;
  },
};
