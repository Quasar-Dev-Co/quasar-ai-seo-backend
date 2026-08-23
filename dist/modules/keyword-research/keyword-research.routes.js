import { Router } from "express";
import { requireAuth } from "../auth/auth.middleware.js";
import { keywordResearchService } from "./keyword-research.service.js";
export const keywordResearchRouter = Router();
// Start a keyword research job
keywordResearchRouter.post("/", requireAuth, async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    const { seed, location, industryType, businessName } = request.body;
    if (!seed || typeof seed !== "string") {
        response.status(400).json({ message: "Seed keyword is required" });
        return;
    }
    try {
        const job = await keywordResearchService.startResearch(request.user.sub, {
            seed,
            location: location || null,
            industryType: industryType || null,
            businessName: businessName || null,
        });
        response.json({ job });
    }
    catch (err) {
        const message = err instanceof Error ? err.message : "Failed to start keyword research";
        response.status(500).json({ message });
    }
});
// Get job status + results
keywordResearchRouter.get("/:jobId", requireAuth, async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const job = await keywordResearchService.getJob(String(request.params.jobId), request.user.sub);
        if (!job) {
            response.status(404).json({ message: "Job not found" });
            return;
        }
        response.json({ job });
    }
    catch (err) {
        const message = err instanceof Error ? err.message : "Failed to fetch job";
        response.status(500).json({ message });
    }
});
// List user's keyword research jobs
keywordResearchRouter.get("/", requireAuth, async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        const jobs = await keywordResearchService.listJobs(request.user.sub);
        response.json({ jobs });
    }
    catch {
        response.status(500).json({ message: "Failed to list jobs" });
    }
});
// Delete a job
keywordResearchRouter.delete("/:jobId", requireAuth, async (request, response) => {
    if (!request.user) {
        response.status(401).json({ message: "Not authenticated." });
        return;
    }
    try {
        await keywordResearchService.deleteJob(String(request.params.jobId), request.user.sub);
        response.json({ success: true });
    }
    catch {
        response.status(500).json({ message: "Failed to delete job" });
    }
});
//# sourceMappingURL=keyword-research.routes.js.map