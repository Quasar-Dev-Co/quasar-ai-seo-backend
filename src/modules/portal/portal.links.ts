import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

import { Router, type Request } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";

import { prisma } from "../../lib/prisma.js";
import { requireAuth } from "../auth/auth.middleware.js";
import { AuthError } from "../auth/auth.service.js";
import type { PortalPerson } from "./portal.auth.js";
import { PORTAL_URL, portalKey } from "./portal.config.js";
import { googleOptions, hostOf, pathOf } from "./portal.live.js";
import { canSendMail, sendClientLinks, sendLink } from "./portal.mail.js";
import { addSite } from "./portal.sites.js";
import { LINK_CLIENTS, rows, run } from "./portal.tables.js";

// Client links: made in the main dashboard, they open the portal without a login. One link is for
// one customer and one website, and also shows the other websites that have a working link for the same
// email address (sitesFor). Whoever has the link can open it, so it can be turned off and can expire;
// both are checked on every request. A client profile (PortalClient) keeps the name, email address and
// language of a customer, so links for more websites are made and emailed in one go.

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

/** The address that opens this website for this client, or null when none of their links for it works. */
export async function clientAddress(clientId: string, siteId: string): Promise<string | null> {
  const [link] = (await rows<LinkRow>(
    `SELECT ${LINK} FROM "PortalLink" WHERE "clientId" = $1 AND "siteId" = $2 ORDER BY "expiresAt" DESC NULLS FIRST, "createdAt" DESC`, clientId, siteId)).filter(usable);
  return link ? address(link.id) : null;
}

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

export const CANNOT_SEND = "Emails cannot be sent from here: the client portal is not online yet, or email is not set up. You can still copy the link.";

const websiteInput = z.object({
  name: z.string().trim().min(1).max(120),
  url: z.string().trim().url("Choose a website.").max(300).refine((v) => /^https?:\/\//i.test(v), "Choose a website."),
});
const nameInput = z.string().trim().min(1, "Enter the customer's name.").max(120);
const emailInput = z.string().trim().toLowerCase().email("Enter a valid email address.").max(255);
const langInput = z.enum(["nl", "en"]);
const daysInput = z.number().int().min(1).max(730).nullable();
const expiry = (days: number | null) => (days ? new Date(Date.now() + days * DAY_MS).toISOString() : null);
const newId = () => randomBytes(12).toString("base64url");

clientLinksRouter.post("/", async (request, response) => {
  const body = z.object({
    website: websiteInput,
    name: nameInput,
    email: emailInput,
    lang: langInput.default("nl"),
    days: daysInput.default(90),
    send: z.boolean().default(false),
  }).parse(request.body);
  if (body.send && !canSendMail()) throw new AuthError(CANNOT_SEND, 409);
  const site = await portalSite(body.website.url, body.website.name);
  const [link] = await rows<LinkRow>(
    `INSERT INTO "PortalLink" ("id", "siteId", "name", "email", "lang", "expiresAt", "createdBy")
     VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7) RETURNING ${LINK}`,
    newId(), site.id, body.name, body.email, body.lang, expiry(body.days), request.user!.sub);
  for (const sql of LINK_CLIENTS) await run(sql);
  response.status(201).json({ id: link.id, url: address(link.id), emailed: body.send ? await mail(link, site.name) : false });
});

// ─── Client profiles ───

type ClientRow = { id: string; name: string; email: string; lang: "nl" | "en" };
const CLIENT = `"id", "name", "email", "lang"`;
const EMAIL_TAKEN = "A client with this email already exists.";
const NO_CLIENT = "Client not found.";
const clientId = (request: Request) => String(request.params.id);

clientLinksRouter.get("/clients", async (_request, response) => {
  const [clients, links] = await Promise.all([
    rows<ClientRow>(`SELECT ${CLIENT} FROM "PortalClient" ORDER BY "createdAt" DESC, "id"`),
    rows<LinkRow & { clientId: string }>(
      `SELECT l."id", l."siteId", l."name", l."email", l."lang", l."active", l."expiresAt", l."createdAt", l."sentAt", l."openedAt", l."opens",
         s."name" AS "siteName", s."url" AS "siteUrl", l."clientId"
       FROM "PortalLink" l JOIN "PortalSite" s ON s."id" = l."siteId" WHERE l."clientId" IS NOT NULL ORDER BY l."createdAt" DESC, l."id"`),
  ]);
  const of = new Map<string, unknown[]>(clients.map((c) => [c.id, []]));
  for (const { clientId: id, ...l } of links) of.get(id)?.push({ ...l, url: address(l.id), usable: usable(l) });
  response.setHeader("Cache-Control", "no-store");
  response.json({ canSend: canSendMail(), clients: clients.map((c) => ({ ...c, links: of.get(c.id) })) });
});

clientLinksRouter.post("/clients", async (request, response) => {
  const body = z.object({ name: nameInput, email: emailInput, lang: langInput.default("nl") }).parse(request.body);
  const [client] = await rows<ClientRow>(
    `INSERT INTO "PortalClient" ("id", "name", "email", "lang", "createdBy") VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT ("email") DO NOTHING RETURNING ${CLIENT}`, randomUUID(), body.name, body.email, body.lang, request.user!.sub);
  if (!client) throw new AuthError(EMAIL_TAKEN, 409);
  response.status(201).json({ ...client, links: [] });
});

/** The portal groups a customer's websites by email address, so a new address goes to all their links as well. */
clientLinksRouter.patch("/clients/:id", async (request, response) => {
  const body = z.object({ name: nameInput.optional(), email: emailInput.optional(), lang: langInput.optional() })
    .refine((b) => Object.values(b).some((v) => v !== undefined), "Nothing to change.").parse(request.body);
  const client = await prisma.$transaction(async (tx) => {
    const [saved] = await tx.$queryRawUnsafe<ClientRow[]>(
      `UPDATE "PortalClient" SET "name" = COALESCE($2, "name"), "email" = COALESCE($3, "email"), "lang" = COALESCE($4, "lang"), "updatedAt" = NOW()
       WHERE "id" = $1 RETURNING ${CLIENT}`, clientId(request), body.name ?? null, body.email ?? null, body.lang ?? null);
    if (saved) await tx.$executeRawUnsafe(`UPDATE "PortalLink" SET "email" = $2 WHERE "clientId" = $1 AND "email" <> $2`, saved.id, saved.email);
    return saved;
  }).catch((error: unknown) => {
    // 23505: another client has this address.
    if (JSON.stringify((error as { meta?: unknown }).meta ?? "").includes("23505")) throw new AuthError(EMAIL_TAKEN, 409);
    throw error;
  });
  if (!client) throw new AuthError(NO_CLIENT, 404);
  response.json(client);
});

/** Like a link: only when nothing works any more, so a customer never loses access by mistake. */
clientLinksRouter.delete("/clients/:id", async (request, response) => {
  const id = clientId(request);
  await prisma.$transaction(async (tx) => {
    const [client] = await tx.$queryRawUnsafe<ClientRow[]>(`SELECT ${CLIENT} FROM "PortalClient" WHERE "id" = $1 FOR UPDATE`, id);
    if (!client) throw new AuthError(NO_CLIENT, 404);
    const links = await tx.$queryRawUnsafe<LinkRow[]>(`SELECT ${LINK} FROM "PortalLink" WHERE "clientId" = $1 FOR UPDATE`, id);
    if (links.some(usable)) throw new AuthError("This client still has a link that works. Turn off their links first, then delete the client.", 409);
    await tx.$executeRawUnsafe(`DELETE FROM "PortalLink" WHERE "clientId" = $1`, id);
    await tx.$executeRawUnsafe(`DELETE FROM "PortalClient" WHERE "id" = $1`, id);
  });
  response.json({ ok: true });
});

/** One link per website that has none yet, and one email that names them all. */
clientLinksRouter.post("/clients/:id/send-websites", async (request, response) => {
  const body = z.object({
    websites: z.array(websiteInput).min(1, "Choose at least one website.").max(50, "Choose at most 50 websites."),
    days: daysInput.default(90),
    send: z.boolean().default(false),
  }).parse(request.body);
  if (body.send && !canSendMail()) throw new AuthError(CANNOT_SEND, 409);
  const [found] = await rows<ClientRow>(`SELECT ${CLIENT} FROM "PortalClient" WHERE "id" = $1`, clientId(request));
  if (!found) throw new AuthError(NO_CLIENT, 404);

  const sites = new Map<string, { id: string; name: string; url: string }>();
  for (const website of body.websites) {
    const site = await portalSite(website.url, website.name);
    sites.set(site.id, site);
  }
  const expiresAt = expiry(body.days);
  const { client, created, skipped } = await prisma.$transaction(async (tx) => {
    // Locked, so two people (or a double click) never make the same link twice.
    const [client] = await tx.$queryRawUnsafe<ClientRow[]>(`SELECT ${CLIENT} FROM "PortalClient" WHERE "id" = $1 FOR UPDATE`, found.id);
    if (!client) throw new AuthError(NO_CLIENT, 404);
    // Longest-working first.
    const working = (await tx.$queryRawUnsafe<LinkRow[]>(
      `SELECT ${LINK} FROM "PortalLink" WHERE LOWER("email") = $1 AND "siteId" = ANY($2::text[]) ORDER BY "expiresAt" DESC NULLS FIRST, "createdAt" DESC`,
      client.email, [...sites.keys()])).filter(usable);
    const created: LinkRow[] = [], skipped: LinkRow[] = [];
    for (const siteId of sites.keys()) {
      const known = working.find((l) => l.siteId === siteId);
      if (known) { skipped.push(known); continue; }
      const [link] = await tx.$queryRawUnsafe<LinkRow[]>(
        `INSERT INTO "PortalLink" ("id", "siteId", "name", "email", "lang", "expiresAt", "createdBy", "clientId")
         VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8) RETURNING ${LINK}`,
        newId(), siteId, client.name, client.email, client.lang, expiresAt, request.user!.sub, client.id);
      created.push(link);
    }
    return { client, created, skipped };
  }, { timeout: 20_000 });

  // Every link opens all websites of this email address. A new one works as long as was just chosen.
  const link = created[0] ?? [...skipped].sort((a, b) => (b.expiresAt?.getTime() ?? Infinity) - (a.expiresAt?.getTime() ?? Infinity))[0];
  const emailed = body.send && await sendClientLinks(
    { ...client, siteNames: [...sites.values()].map((s) => s.name), expiresAt: link.expiresAt }, address(link.id));
  if (emailed) await run(`UPDATE "PortalLink" SET "sentAt" = NOW() WHERE "id" = ANY($1::text[])`, [...created, ...skipped].map((l) => l.id));
  const shown = (l: LinkRow) => ({ id: l.id, siteName: sites.get(l.siteId)!.name, siteUrl: sites.get(l.siteId)!.url, url: address(l.id) });
  response.status(created.length ? 201 : 200).json({ created: created.map(shown), skipped: skipped.map(shown), emailed, url: address(link.id) });
});

// ─── One link ───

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
