import { prisma } from "../../lib/prisma.js";
function mapBranding(b) {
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
    async findAllByUser(userId) {
        const brandings = await prisma.branding.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
        });
        return brandings.map(mapBranding);
    },
    async findById(userId, brandingId) {
        const branding = await prisma.branding.findFirst({
            where: { id: brandingId, userId },
        });
        return branding ? mapBranding(branding) : null;
    },
    async create(data) {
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
    async update(userId, brandingId, data) {
        if (data.isDefault) {
            await prisma.branding.updateMany({
                where: { userId, isDefault: true },
                data: { isDefault: false },
            });
        }
        const updateData = {};
        if (data.companyName !== undefined)
            updateData.companyName = data.companyName;
        if (data.description !== undefined)
            updateData.description = data.description;
        if (data.website !== undefined)
            updateData.website = data.website;
        if (data.defaultColor !== undefined)
            updateData.defaultColor = data.defaultColor;
        if (data.logoUrl !== undefined)
            updateData.logoUrl = data.logoUrl;
        if (data.industry !== undefined)
            updateData.industry = data.industry;
        if (data.tagline !== undefined)
            updateData.tagline = data.tagline;
        if (data.email !== undefined)
            updateData.email = data.email;
        if (data.phone !== undefined)
            updateData.phone = data.phone;
        if (data.address !== undefined)
            updateData.address = data.address;
        if (data.socialLinks !== undefined)
            updateData.socialLinks = data.socialLinks;
        if (data.isDefault !== undefined)
            updateData.isDefault = data.isDefault;
        await prisma.branding.updateMany({
            where: { id: brandingId, userId },
            data: updateData,
        });
        return this.findById(userId, brandingId);
    },
    async delete(userId, brandingId) {
        const result = await prisma.branding.deleteMany({
            where: { id: brandingId, userId },
        });
        return result.count > 0;
    },
};
//# sourceMappingURL=branding.repository.js.map