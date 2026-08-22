import { type BrandingUpdateInput } from "./branding.repository.js";
export declare class BrandingServiceError extends Error {
    statusCode: number;
    constructor(message: string, statusCode?: number);
}
export declare const brandingService: {
    getAllBranding(userId: string): Promise<{
        id: any;
        userId: any;
        companyName: any;
        description: any;
        website: any;
        defaultColor: any;
        logoUrl: any;
        industry: any;
        tagline: any;
        email: any;
        phone: any;
        address: any;
        socialLinks: any;
        isDefault: any;
        createdAt: any;
        updatedAt: any;
    }[]>;
    getBranding(userId: string, brandingId: string): Promise<{
        id: any;
        userId: any;
        companyName: any;
        description: any;
        website: any;
        defaultColor: any;
        logoUrl: any;
        industry: any;
        tagline: any;
        email: any;
        phone: any;
        address: any;
        socialLinks: any;
        isDefault: any;
        createdAt: any;
        updatedAt: any;
    }>;
    createBranding(userId: string, data: {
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
    }): Promise<{
        id: any;
        userId: any;
        companyName: any;
        description: any;
        website: any;
        defaultColor: any;
        logoUrl: any;
        industry: any;
        tagline: any;
        email: any;
        phone: any;
        address: any;
        socialLinks: any;
        isDefault: any;
        createdAt: any;
        updatedAt: any;
    }>;
    updateBranding(userId: string, brandingId: string, data: BrandingUpdateInput): Promise<{
        id: any;
        userId: any;
        companyName: any;
        description: any;
        website: any;
        defaultColor: any;
        logoUrl: any;
        industry: any;
        tagline: any;
        email: any;
        phone: any;
        address: any;
        socialLinks: any;
        isDefault: any;
        createdAt: any;
        updatedAt: any;
    } | null>;
    deleteBranding(userId: string, brandingId: string): Promise<{
        success: boolean;
    }>;
    extractBrandInfoFromWebsite(companyName: string, website: string, userId?: string): Promise<{
        industry: string;
        tagline: string;
        description: string;
        email: string;
        phone: string;
        address: string;
        socialLinks: {
            twitter: string;
            linkedin: string;
            facebook: string;
            instagram: string;
            youtube: string;
        };
    }>;
};
