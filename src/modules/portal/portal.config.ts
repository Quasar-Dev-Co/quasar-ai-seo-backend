import { createHmac } from "node:crypto";

import { env } from "../../config/env.js";

// The client portal (client_quasar_ai_seo) is a second website on this backend. Everything it
// needs lives in this folder and in the "Portal..." tables; the main app does not depend on it.
//
// Optional settings in .env:
//   PORTAL_URL         address of the portal website, used in invite links and for CORS
//   PORTAL_TEAM_EMAIL  gets an email when a client asks a question or approves an article

export const PORTAL_URL = (process.env.PORTAL_URL || "http://localhost:3124").replace(/\/+$/, "");
export const PORTAL_TEAM_EMAIL = process.env.PORTAL_TEAM_EMAIL?.trim() || "";

export const PORTAL_ORIGINS = [
  ...new Set([PORTAL_URL, "http://localhost:3000", "http://localhost:3001", "http://localhost:3124"]),
];

/**
 * Keys for portal logins and file links are derived from JWT_SECRET but differ from it, so a
 * client's portal login is never accepted by the main app, and the other way round.
 */
export const portalKey = (purpose: "login" | "file" | "link") =>
  createHmac("sha256", env.JWT_SECRET).update(`client-portal:${purpose}`).digest("hex");
