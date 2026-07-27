import { z } from "zod";
export declare const createAuditSchema: z.ZodObject<{
    url: z.ZodString;
    market: z.ZodString;
    language: z.ZodString;
    niche: z.ZodOptional<z.ZodString>;
    notes: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type CreateAuditPayload = z.infer<typeof createAuditSchema>;
