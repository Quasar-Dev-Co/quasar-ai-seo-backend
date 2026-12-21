import type { Request, Response } from "express";

import { agentService } from "./agent.service.js";
import { createAgentJobSchema, uploadSkillSchema } from "./agent.schema.js";
import fs from "node:fs";

import { openFile } from "../../lib/storage.js";

export async function listModelsController(request: Request, response: Response) {
  const userId = request.user?.sub;
  try {
    const models = await agentService.listModels(userId);
    response.json({ models });
  } catch (error) {
    response.status(500).json({ message: "Failed to fetch models", error: (error as Error).message });
  }
}

export async function uploadSkillController(request: Request, response: Response) {
  const userId = request.user?.sub;
  if (!userId) {
    response.status(401).json({ message: "Authentication required." });
    return;
  }

  const payload = uploadSkillSchema.parse(request.body);
  const skill = await agentService.uploadSkill(userId, payload.filename, payload.data);

  response.status(201).json({ skill });
}

export async function listSkillsController(request: Request, response: Response) {
  const userId = request.user?.sub;
  if (!userId) {
    response.status(401).json({ message: "Authentication required." });
    return;
  }

  const skills = await agentService.listSkills(userId);
  response.json({ skills });
}

export async function deleteSkillController(request: Request, response: Response) {
  const userId = request.user?.sub;
  if (!userId) {
    response.status(401).json({ message: "Authentication required." });
    return;
  }

  const skillId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
  const skill = await agentService.deleteSkill(userId, skillId);

  if (!skill) {
    response.status(404).json({ message: "Skill not found." });
    return;
  }

  response.json({ success: true });
}

export async function createAgentJobController(request: Request, response: Response) {
  const userId = request.user?.sub;
  if (!userId) {
    response.status(401).json({ message: "Authentication required." });
    return;
  }

  const payload = createAgentJobSchema.parse(request.body);
  const job = await agentService.createAgentJob(userId, payload.prompt, payload.skillId, payload.model);

  response.status(202).json({ job });
}

export async function listAgentJobsController(request: Request, response: Response) {
  const userId = request.user?.sub;
  if (!userId) {
    response.status(401).json({ message: "Authentication required." });
    return;
  }

  const jobs = await agentService.listAgentJobs(userId);
  response.json({ jobs });
}

export async function getAgentJobController(request: Request, response: Response) {
  const userId = request.user?.sub;
  if (!userId) {
    response.status(401).json({ message: "Authentication required." });
    return;
  }

  const jobId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
  const job = await agentService.getAgentJob(userId, jobId);

  if (!job) {
    response.status(404).json({ message: "Agent job not found." });
    return;
  }

  response.json({ job });
}

export async function downloadFileController(request: Request, response: Response) {
  const userId = request.user?.sub;
  if (!userId) {
    response.status(401).json({ message: "Authentication required." });
    return;
  }

  const fileId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
  const file = await agentService.getGeneratedFile(userId, fileId);

  if (!file) {
    response.status(404).json({ message: "File not found." });
    return;
  }

  const stored = await openFile(file.filePath);
  if (!stored) {
    response.status(404).json({ message: "File no longer exists." });
    return;
  }

  response.setHeader("Content-Type", file.mimeType);
  response.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
  fs.createReadStream(stored).pipe(response);
}

export async function deleteAgentJobController(request: Request, response: Response) {
  const userId = request.user?.sub;
  if (!userId) {
    response.status(401).json({ message: "Authentication required." });
    return;
  }

  const jobId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
  const job = await agentService.deleteAgentJob(userId, jobId);

  if (!job) {
    response.status(404).json({ message: "Agent job not found." });
    return;
  }

  response.json({ success: true });
}

export async function retryAgentJobController(request: Request, response: Response) {
  const userId = request.user?.sub;
  if (!userId) {
    response.status(401).json({ message: "Authentication required." });
    return;
  }

  const jobId = Array.isArray(request.params.id) ? request.params.id[0] : request.params.id;
  const newJob = await agentService.retryAgentJob(userId, jobId);

  if (!newJob) {
    response.status(404).json({ message: "Agent job not found." });
    return;
  }

  response.status(202).json({ job: newJob });
}

export async function deleteAllAgentJobsController(request: Request, response: Response) {
  const userId = request.user?.sub;
  if (!userId) {
    response.status(401).json({ message: "Authentication required." });
    return;
  }

  const count = await agentService.deleteAllAgentJobs(userId);
  response.json({ success: true, count });
}
