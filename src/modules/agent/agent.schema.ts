import { z } from "zod";

export const uploadSkillSchema = z.object({
  filename: z.string().min(1).endsWith(".zip", "Only .zip files are supported"),
  data: z.string().min(1, "Base64 zip data is required"),
});

export const createAgentJobSchema = z.object({
  prompt: z.string().min(1, "Prompt is required"),
  skillId: z.string().uuid().optional(),
  model: z.string().optional(),
});

export type UploadSkillInput = z.infer<typeof uploadSkillSchema>;
export type CreateAgentJobInput = z.infer<typeof createAgentJobSchema>;
