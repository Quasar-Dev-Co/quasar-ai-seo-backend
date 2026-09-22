import type { Request, Response } from "express";

import { workspacePatchSchema } from "./workspace.schema.js";
import { workspaceRepository } from "./workspace.repository.js";

export async function getWorkspaceController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const preferences = await workspaceRepository.get(request.user.sub);
  response.json({ preferences });
}

export async function updateWorkspaceController(request: Request, response: Response) {
  if (!request.user) {
    response.status(401).json({ message: "Not authenticated." });
    return;
  }

  const patch = workspacePatchSchema.parse(request.body);
  const preferences = await workspaceRepository.update(request.user.sub, patch);
  response.json({ preferences });
}
