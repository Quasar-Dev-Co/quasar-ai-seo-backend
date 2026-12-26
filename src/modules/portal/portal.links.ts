import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { Router, type Request } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";

import { prisma } from "../../lib/prisma.js";
import { requireAuth } from "../auth/auth.middleware.js";
import { AuthError } from "../auth/auth.service.js";
import type { PortalPerson } from "./portal.auth.js";
import { PORTAL_URL, portalKey } from "./portal.config.js";
import { googleOptions, hostOf, pathOf } from "./portal.live.js";
import { canSendMail, sendLink } from "./portal.mail.js";
import { addSite } from "./portal.sites.js";
import { rows, run } from "./portal.tables.js";

// Client links: made in the main dashboard, they open the portal without a login. One link is for
// one customer and one website, and also shows the other websites that have a working link for the same
// email address (sitesFor). Whoever has the link can open it, so it can be turned off and can expire;
// both are checked on every request.

type LinkRow = {
  id: string; siteId: string; name: string; email: string; lang: "nl" | "en"; active: boolean; expiresAt: Date | null;
};
const LINK = `"id", "siteId", "name", "email", "lang", "active", "expiresAt"`;
const DAY_MS = 86_400_000;

// The secret half is calculated from the id, so nothing in the database can open the portal,
// while the team can still copy or send the same link again.
const secret = (id: string) => createHmac("sha256", portalKey("link")).update(id).digest("base64url");
/** After the #, so the secret never reaches a web server's log. */
const address = (id: string) => `${PORTAL_URL}/open#${id}.${secret(id)}`;
/** The customer's own link, opening one page of the portal (used in emails and notifications about a message). */
export const linkUrl = (id: string, page: string, thread?: string, siteId?: string) =>
  `${PORTAL_URL}/open?${new URLSearchParams({ to: page, ...(thread && { thread }), ...(siteId && { site: siteId }) })}#${id}.${secret(id)}`;

const usable = (link: LinkRow | undefined): link is LinkRow =>
  !!link?.active && (!link.expiresAt || link.expiresAt.getTime() > Date.now());

const person = (link: LinkRow): PortalPerson =>
  ({ id: link.id, name: link.name, email: link.email, lang: link.lang, role: "client", siteId: link.siteId });

// ─── In the portal ───

export async function openLink(token: string) {
  const [id = "", given = ""] = token.split(".");
  const a = Buffer.from(secret(id));
  const b = Buffer.from(given);
  const genuine = a.length === b.length && timingSafeEqual(a, b);
  const [link] = genuine
    ? await rows<LinkRow>(
      `UPDATE "PortalLink" SET "openedAt" = NOW(), "opens" = "opens" + 1
       WHERE "id" = $1 AND "active" AND ("expiresAt" IS NULL OR "expiresAt" > NOW()) RETURNING ${LINK}`, id)
    : [];
  if (!link) throw new AuthError("This link does not work any more. Ask us for a new one.", 400);
  // The link itself decides how long this lasts, see linkPerson.
  return { token: jwt.sign({ sub: link.id, role: "link" }, portalKey("login"), { expiresIn: "365d" }), user: person(link) };
}

/** The person behind a link, or null once it has expired or was turned off. */
export async function linkPerson(id: string): Promise<PortalPerson | null> {
  const [link] = await rows<LinkRow>(`SELECT ${LINK} FROM "PortalLink" WHERE "id" = $1`, id);
  return usable(link) ? person(link) : null;
}

// ─── In the main dashboard: /api/client-links, for everyone signed in (owner's decision, 2026-12-23) ───

export const clientLinksRouter = Router();
clientLinksRouter.use(requireAuth);

const keyOf = (url: string) => hostOf(url) + pathOf(url);
/** A Search Console property can be a whole domain instead of an address. */
const webAddress = (property: string) => property.replace(/^sc-domain:/, "https://");

clientLinksRouter.get("/", async (_request, response) => {
  const links = await rows<LinkRow>(
    `SELECT l."id", l."siteId", l."name", l."email", l."lang", l."active", l."expiresAt", l."createdAt", l."sentAt", l."openedAt", l."opens",
       s."name" AS "siteName", s."url" AS "siteUrl"
     FROM "PortalLink" l JOIN "PortalSite" s ON s."id" = l."siteId" ORDER BY l."createdAt" DESC`);
  response.setHeader("Cache-Control", "no-store");
  response.json({ canSend: canSendMail(), links: links.map((l) => ({ ...l, url: address(l.id), usable: usable(l) })) });
});

/** Every connected website, whether or not it is in the portal already. Slower, because it asks Google. */
clientLinksRouter.get("/websites", async (_request, response) => {
  const [portal, wordpress, google] = await Promise.all([
    rows<{ name: string; url: string; active: boolean }>(`SELECT "name", "url", "active" FROM "PortalSite"`),
    prisma.wordPressSite.findMany({ where: { connected: true }, select: { siteName: true, siteUrl: true } }),
    googleOptions(),
  ]);
  const found = new Map<string, { name: string; url: string; active?: boolean }>();
  for (const site of [
    ...portal,
    ...wordpress.map((w) => ({ name: w.siteName, url: w.siteUrl })),
    ...google.searchConsole.map(webAddress).map((url) => ({ name: keyOf(url), url })),
  ]) if (!found.has(keyOf(site.url))) found.set(keyOf(site.url), site);
  response.json({
    websites: [...found.values()].filter((s) => s.active !== false)
      .map(({ name, url }) => ({ name, url })).sort((a, b) => a.name.localeCompare(b.name)),
  });
});

/** The website in the portal; added there the first time a link is made for it. */
async function portalSite(url: string, name: string): Promise<{ id: string; name: string; url: string }> {
  const known = await rows<{ id: string; name: string; url: string; active: boolean }>(`SELECT "id", "name", "url", "active" FROM "PortalSite"`);
  const site = known.find((s) => keyOf(s.url) === keyOf(url));
  if (site && !site.active) throw new AuthError("This website is turned off in the client portal.", 409);
  if (site) return site;
  const wordpress = await prisma.wordPressSite.findMany({ where: { connected: true }, select: { id: true, siteUrl: true } });
  const { id } = await addSite({ name, url, wordpressSiteId: wordpress.find((w) => keyOf(w.siteUrl) === keyOf(url))?.id ?? null });
  return { id, name, url };
}

async function mail(link: LinkRow, siteName: string): Promise<boolean> {
  const sent = await sendLink({ ...link, siteName }, address(link.id));
  if (sent) await run(`UPDATE "PortalLink" SET "sentAt" = NOW() WHERE "id" = $1`, link.id);
  return sent;
}

const CANNOT_SEND = "Emails cannot be sent from here: the client portal is not online yet, or email is not set up. You can still copy the link.";

clientLinksRouter.post("/", async (request, response) => {
  const body = z.object({
    website: z.object({
      name: z.string().trim().min(1).max(120),
      url: z.string().trim().url("Choose a website.").max(300).refine((v) => /^https?:\/\//i.test(v), "Choose a website."),
    }),
    name: z.string().trim().min(1, "Enter the customer's name.").max(120),
    email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(255),
    lang: z.enum(["nl", "en"]).default("nl"),
    days: z.number().int().min(1).max(730).nullable().default(90),
    send: z.boolean().default(false),
  }).parse(request.body);
  if (body.send && !canSendMail()) throw new AuthError(CANNOT_SEND, 409);
  const site = await portalSite(body.website.url, body.website.name);
  const [link] = await rows<LinkRow>(
    `INSERT INTO "PortalLink" ("id", "siteId", "name", "email", "lang", "expiresAt", "createdBy")
     VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7) RETURNING ${LINK}`,
    randomBytes(12).toString("base64url"), site.id, body.name, body.email, body.lang,
    body.days ? new Date(Date.now() + body.days * DAY_MS).toISOString() : null, request.user!.sub);
  response.status(201).json({ id: link.id, url: address(link.id), emailed: body.send ? await mail(link, site.name) : false });
});

async function linkOf(request: Request) {
  const [link] = await rows<LinkRow & { siteName: string }>(
    `SELECT l."id", l."siteId", l."name", l."email", l."lang", l."active", l."expiresAt", s."name" AS "siteName"
     FROM "PortalLink" l JOIN "PortalSite" s ON s."id" = l."siteId" WHERE l."id" = $1`, String(request.params.id));
  if (!link) throw new AuthError("Link not found.", 404);
  return link;
}

clientLinksRouter.post("/:id/send", async (request, response) => {
  const link = await linkOf(request);
  if (!usable(link)) throw new AuthError("This link is off or has expired. Make a new one.", 409);
  if (!canSendMail()) throw new AuthError(CANNOT_SEND, 409);
  if (!(await mail(link, link.siteName))) throw new AuthError("The email could not be sent. Try again, or copy the link.", 502);
  response.json({ ok: true });
});

clientLinksRouter.patch("/:id", async (request, response) => {
  const link = await linkOf(request);
  const { active } = z.object({ active: z.boolean() }).parse(request.body);
  await run(`UPDATE "PortalLink" SET "active" = $2 WHERE "id" = $1`, link.id, active);
  response.json({ ok: true });
});

/** Only a link that no longer works (turned off or expired) can be deleted, so a working one is never removed by mistake. */
clientLinksRouter.delete("/:id", async (request, response) => {
  const link = await linkOf(request);
  const { id } = link;
  if (usable(link)) throw new AuthError("Turn this link off first, then delete it.", 409);
  await run(`DELETE FROM "PortalLink" WHERE "id" = $1`, id);
  response.json({ ok: true });
});
