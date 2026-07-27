import { z } from "zod";
export declare const uploadSkillSchema: z.ZodObject<{
    filename: z.ZodString;
    data: z.ZodString;
}, z.core.$strip>;
export declare const createAgentJobSchema: z.ZodObject<{
    prompt: z.ZodString;
    skillId: z.ZodOptional<z.ZodString>;
    model: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type UploadSkillInput = z.infer<typeof uploadSkillSchema>;
export type CreateAgentJobInput = z.infer<typeof createAgentJobSchema>;
