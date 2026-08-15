import { logger } from "../../config/logger.js";
import { brandingRepository } from "./branding.repository.js";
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
};
//# sourceMappingURL=branding.service.js.map