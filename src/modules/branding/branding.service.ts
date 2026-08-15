import { logger } from "../../config/logger.js";
import { brandingRepository, type BrandingCreateInput, type BrandingUpdateInput } from "./branding.repository.js";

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
};
