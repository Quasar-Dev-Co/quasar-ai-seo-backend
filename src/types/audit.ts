export type AuditStatus =
  | "queued"
  | "crawling"
  | "enriching"
  | "analyzing"
  | "reporting"
  | "completed"
  | "failed";

export interface CreateAuditInput {
  url: string;
  market: string;
  language: string;
  niche?: string;
  notes?: string;
}

export interface AuditJobRecord extends CreateAuditInput {
  id: string;
  websiteId: string;
  websiteUrl: string;
  websiteHost: string;
  projectId: string;
  projectName: string;
  status: AuditStatus;
  createdAt: string;
  updatedAt: string;
}
