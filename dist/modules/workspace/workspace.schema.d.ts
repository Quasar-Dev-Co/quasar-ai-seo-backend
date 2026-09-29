import { z } from "zod";
export declare const workspacePatchSchema: z.ZodObject<{
    autoUpdateReports: z.ZodOptional<z.ZodBoolean>;
    exportFormat: z.ZodOptional<z.ZodEnum<{
        pdf: "pdf";
        json: "json";
    }>>;
    compactMode: z.ZodOptional<z.ZodBoolean>;
    betaFeatures: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strip>;
export type WorkspacePatch = z.infer<typeof workspacePatchSchema>;
