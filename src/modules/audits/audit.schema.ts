import { z } from "zod";

export const createAuditSchema = z.object({
  url: z.string().url(),
  market: z.string().min(2).max(64),
  language: z.string().min(2).max(64),
  niche: z.string().max(120).optional(),
  notes: z.string().max(2000).optional(),
});

export type CreateAuditPayload = z.infer<typeof createAuditSchema>;
