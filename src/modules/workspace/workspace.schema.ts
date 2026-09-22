import { z } from "zod";

export const workspacePatchSchema = z
  .object({
    autoUpdateReports: z.boolean().optional(),
    exportFormat: z.enum(["pdf", "json"]).optional(),
    compactMode: z.boolean().optional(),
    betaFeatures: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "Nothing to update.",
  });

export type WorkspacePatch = z.infer<typeof workspacePatchSchema>;
