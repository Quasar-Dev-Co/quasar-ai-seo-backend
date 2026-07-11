import type { Request, Response } from "express";

export function healthController(_request: Request, response: Response) {
  response.json({
    ok: true,
    service: "quasar-ai-seo-backend",
    timestamp: new Date().toISOString(),
  });
}
