import { randomBytes, randomUUID } from "node:crypto";

import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { assertImageSetup, BlogImageSetupError, resolveOpenAiKey } from "../../lib/blog-images.js";
import { deleteObject, getObject, putObject } from "../../lib/storage.js";
import { requireAuth } from "../auth/auth.middleware.js";
import { AuthError } from "../auth/auth.service.js";
import type { PortalPerson } from "./portal.auth.js";
import { makeCard, readSiteFacts, type SiteFacts } from "./portal.greeting-card.js";
import { CANNOT_SEND, clientAddress } from "./portal.links.js";
import { canSendMail, sendGreeting } from "./portal.mail.js";
import { OCCASIONS, occasionOf, type Lang, type Occasion } from "./portal.occasions.js";
import { rows, run } from "./portal.tables.js";

// Greeting cards for clients (Happy New Year, ...): made per client website in the main dashboard,
// shown at the top of that client's portal and/or sent by email. One per website per occasion.

const FOLDER = `${env.AWS_S3_IMAGES_PREFIX}greetings/`;
/** An unfinished image or email from before a restart is not waited for longer than this. */
const STALE = "INTERVAL '10 minutes'";
const TODAY = `(NOW() AT TIME ZONE 'Europe/Amsterdam')::date`;

type Greeting = {
  id: string; clientId: string; siteId: string; occasion: string; lang: Lang; imageUrl: string | null; imagePath: string | null;
  siteFacts: SiteFacts | null; message: string; status: "draft" | "generated" | "sent"; showOnPortal: boolean; showFrom: string; showUntil: string;
  emailSentAt: Date | null; emailSentTo: string | null; error: string | null; generating: boolean; visible: boolean; updatedAt: Date;
};
const GREETING = `g."id", g."clientId", g."siteId", g."occasion", g."lang", g."imageUrl", g."imagePath", g."siteFacts", g."message", g."status", g."showOnPortal",
  TO_CHAR(g."showFrom", 'YYYY-MM-DD') AS "showFrom", TO_CHAR(g."showUntil", 'YYYY-MM-DD') AS "showUntil", g."emailSentAt", g."emailSentTo", g."error", g."updatedAt",
  COALESCE(g."generatingAt" > NOW() - ${STALE}, FALSE) AS "generating",
  (g."showOnPortal" AND g."imageUrl" IS NOT NULL AND ${TODAY} BETWEEN g."showFrom" AND g."showUntil") AS "visible"`;

/** A website of a client: every website they have, or had, a link for. */
type Target = { clientId: string; clientName: string; email: string; lang: Lang; siteId: string; siteName: string; siteUrl: string; hasLink: boolean };
const TARGETS = `SELECT c."id" AS "clientId", c."name" AS "clientName", c."email", c."lang", s."id" AS "siteId", s."name" AS "siteName", s."url" AS "siteUrl",
    BOOL_OR(l."active" AND (l."expiresAt" IS NULL OR l."expiresAt" > NOW())) AS "hasLink"
  FROM "PortalClient" c JOIN "PortalLink" l ON l."clientId" = c."id" JOIN "PortalSite" s ON s."id" = l."siteId" AND s."active"`;
const PER_TARGET = `GROUP BY c."id", s."id"`;

const targetOf = async (clientId: string, siteId: string) =>
  (await rows<Target>(`${TARGETS} WHERE c."id" = $1 AND s."id" = $2 ${PER_TARGET}`, clientId, siteId))[0];
const NO_LINK = "This client has no working link for this website, so they cannot open the portal. Turn their link on, or make a new one, under Client links.";

const shown = ({ imagePath: _path, siteFacts, ...g }: Greeting) => ({
  ...g, siteFacts: siteFacts && { source: siteFacts.source, name: siteFacts.name, logo: !!siteFacts.logoKey, color: siteFacts.color, industry: siteFacts.industry, readAt: siteFacts.readAt },
});
const when = (date: Date) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" }).format(date);

async function greetingOf(request: Request) {
  const [greeting] = await rows<Greeting>(`SELECT ${GREETING} FROM "PortalGreeting" g WHERE g."id" = $1`, String(request.params.id));
  if (!greeting) throw new AuthError("Greeting not found.", 404);
  return greeting;
}

// ─── In the portal ───

/** The greeting for this person and website, or null. It belongs to one client, also when more clients see the same website. */
export async function greetingFor(person: PortalPerson, siteId: string) {
  if (person.role !== "client") return null;
  const [greeting] = await rows<Greeting>(
    `SELECT ${GREETING} FROM "PortalGreeting" g JOIN "PortalClient" c ON c."id" = g."clientId"
     WHERE g."siteId" = $1 AND c."email" = LOWER($2) AND g."showOnPortal" AND g."imageUrl" IS NOT NULL AND ${TODAY} BETWEEN g."showFrom" AND g."showUntil"
     ORDER BY g."showFrom" DESC, g."createdAt" DESC LIMIT 1`, siteId, person.email);
  if (!greeting) return null;
  return { id: greeting.id, image: greeting.imageUrl, title: titleOf(greeting), message: greeting.message, lang: greeting.lang };
}
const titleOf = (g: Greeting) => occasionOf(g.occasion)?.text[g.lang].headline.join(" ") ?? "";

/** The picture itself, for the portal and the preview in the main dashboard. The name cannot be guessed, like the blog images. */
export async function sendCardImage(request: Request, response: Response) {
  const path = FOLDER + String(request.params.file);
  const [known] = /^[\w-]+\.jpg$/.test(String(request.params.file)) ? await rows(`SELECT 1 FROM "PortalGreeting" WHERE "imagePath" = $1`, path) : [];
  const image = known ? await getObject(path) : null;
  if (!image) throw new AuthError("Image not found.", 404);
  response.setHeader("Content-Type", "image/jpeg");
  response.setHeader("Cache-Control", "public, max-age=604800, immutable");
  response.send(image.body);
}

// ─── In the main dashboard: /api/client-links/greetings, for everyone signed in, like the links ───

export const greetingsRouter = Router();
greetingsRouter.use(requireAuth);

const occasionInput = z.string().transform((id, context): Occasion => {
  const occasion = occasionOf(id);
  if (!occasion) context.addIssue({ code: "custom", message: "This occasion does not exist." });
  return occasion ?? z.NEVER;
});

greetingsRouter.get("/", async (request, response) => {
  const occasion = occasionInput.parse(request.query.occasion ?? OCCASIONS[0].id);
  const [targets, greetings] = await Promise.all([
    rows<Target>(`${TARGETS} ${PER_TARGET} ORDER BY c."name", c."id", s."name", s."id"`),
    rows<Greeting>(`SELECT ${GREETING} FROM "PortalGreeting" g WHERE g."occasion" = $1`, occasion.id),
  ]);
  const of = new Map(greetings.map((g) => [`${g.clientId} ${g.siteId}`, g]));
  response.setHeader("Cache-Control", "no-store");
  response.json({
    canSend: canSendMail(),
    occasion: occasion.id,
    occasions: OCCASIONS.map(({ id, label, showFrom, showUntil }) => ({ id, label, showFrom, showUntil })),
    items: targets.map((t) => { const g = of.get(`${t.clientId} ${t.siteId}`); return { ...t, greeting: g ? shown(g) : null }; }),
  });
});

greetingsRouter.post("/generate", async (request, response) => {
  const body = z.object({
    clientId: z.string().min(1), siteId: z.string().min(1), occasion: occasionInput, refreshSiteInfo: z.boolean().default(false),
    /** Another name on the card than the one found on the website. */
    name: z.string().trim().min(1, "Enter a name.").max(80).optional(),
  }).parse(request.body);
  const { occasion } = body;
  const target = await targetOf(body.clientId, body.siteId);
  if (!target) throw new AuthError("This client does not have this website.", 404);
  const apiKey = await resolveOpenAiKey(request.user!.sub);
  try {
    assertImageSetup(apiKey);
  } catch (error) {
    if (error instanceof BlogImageSetupError) throw new AuthError(error.message, 409);
    throw error;
  }

  const text = occasion.text[target.lang];
  await run(
    `INSERT INTO "PortalGreeting" ("id", "clientId", "siteId", "occasion", "lang", "message", "showFrom", "showUntil", "createdBy")
     VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9) ON CONFLICT ("clientId", "siteId", "occasion") DO NOTHING`,
    randomUUID(), target.clientId, target.siteId, occasion.id, target.lang, text.message, occasion.showFrom, occasion.showUntil, request.user!.sub);
  // One at a time per website: an image costs money, and two people or two clicks would pay twice.
  const [old] = await rows<Greeting>(
    `UPDATE "PortalGreeting" g SET "generatingAt" = NOW(), "error" = NULL WHERE "clientId" = $1 AND "siteId" = $2 AND "occasion" = $3
       AND ("generatingAt" IS NULL OR "generatingAt" <= NOW() - ${STALE}) RETURNING ${GREETING}`, target.clientId, target.siteId, occasion.id);
  if (!old) throw new AuthError("This image is already being made.", 409);

  const made: string[] = [];
  const save = async (name: string, data: Buffer, contentType: string) => {
    const path = `${FOLDER}${name}`;
    await putObject(path, data, { contentType, cacheControl: "public, max-age=604800" });
    made.push(path);
    return path;
  };
  try {
    let facts = old.siteFacts;
    // Also when the website could not be read last time.
    if (!facts || body.refreshSiteInfo || facts.source === "name") {
      const read = await readSiteFacts({ name: target.siteName, url: target.siteUrl }, (png) => save(`${old.id}-logo.png`, png, "image/png"));
      if (read.problem) logger.warn({ clientId: target.clientId, siteId: target.siteId, error: read.problem }, "Greeting: the website could not be read; the image uses its name only");
      facts = read.facts;
    }
    if (body.name) facts = { ...facts, name: body.name };
    const file = `${randomBytes(18).toString("base64url")}.jpg`;
    const imagePath = await save(file, await makeCard({ apiKey: apiKey!, occasion, lang: target.lang, facts }), "image/jpeg");
    // A text nobody changed follows the client's language.
    const message = old.message === occasion.text[old.lang].message ? text.message : old.message;
    const [greeting] = await rows<Greeting>(
      `UPDATE "PortalGreeting" g SET "imageUrl" = $2, "imagePath" = $3, "siteFacts" = $4::jsonb, "lang" = $5, "message" = CASE WHEN "message" = $6 THEN $7 ELSE "message" END,
         "status" = CASE WHEN "emailSentAt" IS NULL THEN 'generated' ELSE 'sent' END, "generatingAt" = NULL, "error" = NULL, "updatedAt" = NOW() WHERE "id" = $1 RETURNING ${GREETING}`,
      old.id, `${env.APP_URL.replace(/\/+$/, "")}/api/portal/greetings/${file}`, imagePath, JSON.stringify(facts), target.lang, old.message, message);
    if (!greeting) throw new AuthError("This client was deleted in the meantime.", 404);
    // Only now: until here the previous image stayed in use.
    if (old.imagePath) await deleteObject(old.imagePath).catch(() => undefined);
    response.json(shown(greeting));
  } catch (error) {
    const reason = error instanceof Error ? error.message : "The image could not be made.";
    logger.error({ clientId: target.clientId, siteId: target.siteId, occasion: occasion.id, error: reason }, "Greeting image failed");
    await run(`UPDATE "PortalGreeting" SET "generatingAt" = NULL, "error" = $2 WHERE "id" = $1`, old.id, reason.slice(0, 500));
    if (error instanceof AuthError) throw error;
    throw new AuthError(`The image could not be made: ${reason}`, 502);
  }
});

greetingsRouter.patch("/:id", async (request, response) => {
  const body = z.object({
    showOnPortal: z.boolean().optional(),
    message: z.string().trim().min(1, "Write a message.").max(1000, "Use at most 1000 characters.").optional(),
    showUntil: z.iso.date("Choose a date.").optional(),
  }).refine((b) => Object.values(b).some((v) => v !== undefined), "Nothing to change.").parse(request.body);
  const greeting = await greetingOf(request);
  if (body.showOnPortal && !greeting.imageUrl) throw new AuthError("Generate the image first.", 409);
  const [saved] = await rows<Greeting>(
    `UPDATE "PortalGreeting" g SET "showOnPortal" = COALESCE($2, "showOnPortal"), "message" = COALESCE($3, "message"), "showUntil" = COALESCE($4::date, "showUntil"), "updatedAt" = NOW()
     WHERE "id" = $1 RETURNING ${GREETING}`, greeting.id, body.showOnPortal ?? null, body.message ?? null, body.showUntil ?? null);
  response.json(shown(saved));
});

/**
 * Emails one greeting. It is claimed first, so two people or two clicks never send it twice; "emailSentAt" is
 * saved only after the mail server accepted it. "again" is for a greeting that was already sent.
 */
async function emailGreeting(id: string, again: boolean): Promise<{ sent: true; greeting: Greeting } | { sent: false; already?: Greeting; reason: string; status: number }> {
  const [greeting] = await rows<Greeting>(
    `UPDATE "PortalGreeting" g SET "emailingAt" = NOW() WHERE "id" = $1 AND "imagePath" IS NOT NULL AND ("emailSentAt" IS NULL OR $2)
       AND ("emailingAt" IS NULL OR "emailingAt" <= NOW() - ${STALE}) RETURNING ${GREETING}`, id, again);
  if (!greeting) {
    const [now] = await rows<Greeting>(`SELECT ${GREETING} FROM "PortalGreeting" g WHERE g."id" = $1`, id);
    if (!now) return { sent: false, reason: "Greeting not found.", status: 404 };
    if (!now.imageUrl) return { sent: false, reason: "Generate the image first.", status: 409 };
    if (now.emailSentAt && !again) return { sent: false, already: now, reason: `Already sent on ${when(now.emailSentAt)} to ${now.emailSentTo}.`, status: 409 };
    return { sent: false, reason: "This email is being sent right now.", status: 409 };
  }
  const done = async (sentTo: string | null) => (await rows<Greeting>(
    sentTo
      ? `UPDATE "PortalGreeting" g SET "emailingAt" = NULL, "emailSentAt" = NOW(), "emailSentTo" = $2, "status" = 'sent', "updatedAt" = NOW() WHERE "id" = $1 RETURNING ${GREETING}`
      : `UPDATE "PortalGreeting" g SET "emailingAt" = NULL WHERE "id" = $1 AND $2::text IS NULL RETURNING ${GREETING}`, id, sentTo))[0];
  try {
    const target = await targetOf(greeting.clientId, greeting.siteId);
    const url = target && await clientAddress(target.clientId, target.siteId);
    if (!url) { await done(null); return { sent: false, reason: NO_LINK, status: 409 }; }
    const image = await getObject(greeting.imagePath!);
    if (!image) { await done(null); return { sent: false, reason: "The image is missing in the file storage. Generate it again.", status: 409 }; }
    const text = occasionOf(greeting.occasion)?.text[greeting.lang];
    const accepted = await sendGreeting(
      { email: target.email, name: target.clientName, lang: greeting.lang },
      { subject: text?.subject ?? titleOf(greeting), title: titleOf(greeting), message: greeting.message, image: image.body }, url);
    if (accepted) return { sent: true, greeting: await done(target.email) };
    logger.error({ clientId: greeting.clientId, siteId: greeting.siteId, occasion: greeting.occasion }, "Greeting email failed");
    await done(null);
    return { sent: false, reason: "The mail server did not accept the email. Try again.", status: 502 };
  } catch (error) {
    await done(null).catch(() => undefined);
    throw error;
  }
}

greetingsRouter.post("/:id/send-email", async (request, response) => {
  const { confirmResend } = z.object({ confirmResend: z.boolean().default(false) }).parse(request.body ?? {});
  await greetingOf(request);
  if (!canSendMail()) throw new AuthError(CANNOT_SEND, 409);
  const result = await emailGreeting(String(request.params.id), confirmResend);
  if (result.sent) { response.json(shown(result.greeting)); return; }
  response.status(result.status).json({
    message: result.reason, ...(result.already && { alreadySent: true, emailSentAt: result.already.emailSentAt, emailSentTo: result.already.emailSentTo }),
  });
});

/** Everything that is ready and was not sent or shown yet, one by one. */
greetingsRouter.post("/send-all", async (request, response) => {
  const body = z.object({ occasion: occasionInput, email: z.boolean(), portal: z.boolean() })
    .refine((b) => b.email || b.portal, "Choose email, portal or both.").parse(request.body);
  if (body.email && !canSendMail()) throw new AuthError(CANNOT_SEND, 409);
  const ready = await rows<Greeting & Target>(
    `SELECT ${GREETING}, t."clientName", t."email", t."siteName", t."hasLink" FROM "PortalGreeting" g
     JOIN (${TARGETS} ${PER_TARGET}) t ON t."clientId" = g."clientId" AND t."siteId" = g."siteId"
     WHERE g."occasion" = $1 AND g."imageUrl" IS NOT NULL ORDER BY t."clientName", t."siteName", g."id"`, body.occasion.id);
  type Result = { id: string; clientName: string; siteName: string; email: string; result: "sent" | "skipped" | "failed"; reason: string | null; shown: boolean };
  const results: Result[] = [];
  for (const g of ready) {
    const base = { id: g.id, clientName: g.clientName, siteName: g.siteName, email: g.email };
    if (!g.hasLink) { results.push({ ...base, result: "skipped", reason: "No working link for this website", shown: false }); continue; }
    try {
      const turnedOn = body.portal && (await run(`UPDATE "PortalGreeting" SET "showOnPortal" = TRUE, "updatedAt" = NOW() WHERE "id" = $1 AND NOT "showOnPortal"`, g.id)) > 0;
      if (!body.email) { results.push({ ...base, result: turnedOn ? "sent" : "skipped", reason: turnedOn ? null : "Already on the portal", shown: turnedOn }); continue; }
      const mail = await emailGreeting(g.id, false);
      results.push({ ...base, result: mail.sent ? "sent" : mail.already ? "skipped" : "failed", reason: mail.sent ? null : mail.reason, shown: turnedOn });
    } catch (error) {
      logger.error({ clientId: g.clientId, siteId: g.siteId, error: error instanceof Error ? error.message : error }, "Greeting: sending all, one failed");
      results.push({ ...base, result: "failed", reason: "Something went wrong. Try this one again.", shown: false });
    }
  }
  const count = (result: Result["result"]) => results.filter((r) => r.result === result).length;
  response.json({ sent: count("sent"), skipped: count("skipped"), failed: count("failed"), results });
});
