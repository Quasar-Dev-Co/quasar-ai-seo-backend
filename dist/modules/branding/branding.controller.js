import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { brandingService, BrandingServiceError } from "./branding.service.js";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
export async function getBrandingsController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const brandings = await brandingService.getAllBranding(request.user.sub);
        response.json({ brandings });
    }
    catch (error) {
        if (error instanceof BrandingServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function getBrandingController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const branding = await brandingService.getBranding(request.user.sub, String(request.params.id));
        response.json({ branding });
    }
    catch (error) {
        if (error instanceof BrandingServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function createBrandingController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const branding = await brandingService.createBranding(request.user.sub, request.body);
        response.status(201).json({ branding });
    }
    catch (error) {
        if (error instanceof BrandingServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function updateBrandingController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const branding = await brandingService.updateBranding(request.user.sub, String(request.params.id), request.body);
        response.json({ branding });
    }
    catch (error) {
        if (error instanceof BrandingServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function deleteBrandingController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const result = await brandingService.deleteBranding(request.user.sub, String(request.params.id));
        response.json(result);
    }
    catch (error) {
        if (error instanceof BrandingServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
function getS3Client() {
    return new S3Client({
        region: env.AWS_REGION,
        credentials: {
            accessKeyId: env.AWS_ACCESS_KEY_ID,
            secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
        },
    });
}
export async function uploadLogoController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    if (!request.file) {
        response.status(400).json({ message: "No file uploaded." });
        return;
    }
    if (!env.AWS_S3_BUCKET || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
        response.status(500).json({ message: "S3 not configured." });
        return;
    }
    try {
        const ext = request.file.originalname.split(".").pop() || "png";
        const filename = `${Date.now()}-${request.user.sub}.${ext}`;
        const s3Key = `${env.AWS_S3_LOGOS_PREFIX}${filename}`;
        const s3Client = getS3Client();
        await s3Client.send(new PutObjectCommand({
            Bucket: env.AWS_S3_BUCKET,
            Key: s3Key,
            Body: request.file.buffer,
            ContentType: request.file.mimetype,
        }));
        const logoUrl = `/api/branding/logos/${filename}`;
        logger.info({ userId: request.user.sub, s3Key }, "Logo uploaded to S3");
        response.json({ logoUrl });
    }
    catch (error) {
        logger.error({ error }, "Logo upload failed");
        response.status(500).json({ message: "Failed to upload logo." });
    }
}
export async function extractBrandInfoController(request, response) {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { companyName, website } = request.body;
    try {
        const info = await brandingService.extractBrandInfoFromWebsite(companyName ?? "", website ?? "", request.user.sub);
        response.json(info);
    }
    catch (error) {
        if (error instanceof BrandingServiceError) {
            response.status(error.statusCode).json({ message: error.message });
            return;
        }
        response.status(500).json({ message: "Internal server error." });
    }
}
export async function serveLogoController(request, response) {
    const { filename } = request.params;
    if (!filename || filename.includes("..")) {
        response.status(400).json({ message: "Invalid filename." });
        return;
    }
    if (!env.AWS_S3_BUCKET || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
        response.status(500).json({ message: "S3 not configured." });
        return;
    }
    try {
        const s3Key = `${env.AWS_S3_LOGOS_PREFIX}${filename}`;
        const s3Client = getS3Client();
        const s3Response = await s3Client.send(new GetObjectCommand({
            Bucket: env.AWS_S3_BUCKET,
            Key: s3Key,
        }));
        const contentType = s3Response.ContentType || "image/png";
        response.setHeader("Content-Type", contentType);
        response.setHeader("Cache-Control", "public, max-age=31536000");
        if (s3Response.Body) {
            const bytes = await s3Response.Body.transformToByteArray();
            response.send(Buffer.from(bytes));
        }
        else {
            response.status(404).json({ message: "Logo not found." });
        }
    }
    catch {
        response.status(404).json({ message: "Logo not found." });
    }
}
//# sourceMappingURL=branding.controller.js.map