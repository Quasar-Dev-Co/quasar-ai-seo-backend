import { randomUUID } from "node:crypto";

import { Router } from "express";
import { z } from "zod";

import { env } from "../../config/env.js";
import { requireAuth } from "../auth/auth.middleware.js";
import { AuthError } from "../auth/auth.service.js";
import { visitorIp } from "./portal.auth.js";
import { sendEnquiry } from "./portal.mail.js";
import { announceEnquiry } from "./portal.realtime.js";
import { rows, run } from "./portal.tables.js";

// Enquiries: someone opens the portal without a link. They see that there is nothing for them yet
// and can leave their details. Saved in "PortalEnquiry", emailed to our own mailbox, and listed
// for the team under Enquiries in the main dashboard.

type Enquiry = {
  id: string; name: string | null; email: string; website: string | null; message: string | null;
  lang: "nl" | "en"; status: "new" | "done"; createdAt: Date; doneAt: Date | null; doneBy: string | null;
};
const FIELDS = `"id", "name", "email", "website", "message", "lang", "status", "createdAt", "doneAt", "doneBy"`;

const optional = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);
const enquirySchema = z.object({
  name: optional(120),
  email: z.string().trim().toLowerCase().email("Please enter a valid email address.").max(255),
  website: optional(255),
  message: optional(2000),
  lang: z.enum(["nl", "en"]).default("nl"),
  // Hidden field that people never see: bots that fill in every field are ignored.
  company: z.string().max(200).optional(),
});

// ─── Spam: a few per address per hour, and a cap for everyone together ───

const HOUR_MS = 60 * 60 * 1000;
const sent = new Map<string, number[]>();
function allow(key: string, max: number): boolean {
  const now = Date.now();
  if (sent.size > 5000) for (const [k, times] of sent) if (times.every((t) => t < now - HOUR_MS)) sent.delete(k);
  const recent = (sent.get(key) ?? []).filter((t) => t > now - HOUR_MS);
  if (recent.length >= max) return false;
  recent.push(now);
  sent.set(key, recent);
  return true;
}

/** POST /api/portal/enquiries, without a login. */
export async function saveEnquiry(body: unknown, ip: string): Promise<void> {
  const input = enquirySchema.parse(body);
  if (input.company) return; // a bot: answer as if it worked
  if (!allow(`ip|${ip}`, 5) || !allow("all", 60)) throw new AuthError("Too many messages. Please try again in an hour.", 429);
  const enquiry = { name: input.name, email: input.email, website: input.website, message: input.message };
  const id = randomUUID();
  await run(
    `INSERT INTO "PortalEnquiry" ("id", "name", "email", "website", "message", "lang") VALUES ($1, $2, $3, $4, $5, $6)`,
    id, enquiry.name, enquiry.email, enquiry.website, enquiry.message, input.lang,
  );
  announceEnquiry(id, "new");
  void sendEnquiry(enquiry, `${env.FRONTEND_URL.replace(/\/+$/, "")}/enquiries`);
}

// ─── In the main dashboard: /api/enquiries, for everyone signed in ───

export const enquiriesRouter = Router();
enquiriesRouter.use(requireAuth);
enquiriesRouter.use((_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
});

enquiriesRouter.get("/", async (_request, response) => {
  response.json({ enquiries: await rows<Enquiry>(`SELECT ${FIELDS} FROM "PortalEnquiry" ORDER BY "createdAt" DESC LIMIT 1000`) });
});

const idOf = (value: unknown) => z.string().uuid("Unknown enquiry.").parse(value);

enquiriesRouter.patch("/:id", async (request, response) => {
  const id = idOf(request.params.id);
  const { done } = z.object({ done: z.boolean() }).parse(request.body);
  const changed = await run(
    `UPDATE "PortalEnquiry" SET "status" = $2, "doneAt" = CASE WHEN $3 THEN NOW() END, "doneBy" = CASE WHEN $3 THEN $4 END WHERE "id" = $1`,
    id, done ? "done" : "new", done, request.user!.email,
  );
  if (!changed) throw new AuthError("This enquiry no longer exists.", 404);
  announceEnquiry(id, "status");
  response.json({ ok: true });
});

enquiriesRouter.delete("/:id", async (request, response) => {
  const id = idOf(request.params.id);
  const changed = await run(`DELETE FROM "PortalEnquiry" WHERE "id" = $1`, id);
  if (!changed) throw new AuthError("This enquiry no longer exists.", 404);
  announceEnquiry(id, "deleted");
  response.json({ ok: true });
});
