import { randomUUID } from "node:crypto";

import cors from "cors";
import express, { Router } from "express";
import { z } from "zod";

import { getObject } from "../../lib/storage.js";
import { AuthError } from "../auth/auth.service.js";
import { changePassword, forgotPassword, requirePortalLogin, requireTeam, setPassword, signIn, visitorIp } from "./portal.auth.js";
import { PORTAL_ORIGINS } from "./portal.config.js";
import { saveEnquiry } from "./portal.enquiries.js";
import { greetingFor, sendCardImage } from "./portal.greetings.js";
import { openLink } from "./portal.links.js";
import { notifyTeam } from "./portal.mail.js";
import { fileLinkValid, listThreads, siteFor, sitePage, sitesFor } from "./portal.sites.js";
import { rows, run } from "./portal.tables.js";
import { portalTeamRouter } from "./portal.team.routes.js";
import { afterMessage, hasPushSubscription, markRead, pushPublicKey, removePushSubscription, savePushSubscription } from "./portal.chat.js";
import { announce } from "./portal.realtime.js";

// Backend of the client portal: /api/portal/...
export const portalRouter = Router();
portalRouter.use(cors({ origin: PORTAL_ORIGINS }));
portalRouter.use(express.json({ limit: "1mb" }));
portalRouter.use((_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
});

const email = z.string().trim().email("Please enter a valid email address.").max(255);
const newPassword = z.string().min(10, "Use at least 10 characters.").max(128, "Use at most 128 characters.");

// ─── Without login ───

portalRouter.post("/auth/login", async (request, response) => {
  const body = z.object({ email, password: z.string().min(1, "Password is required.").max(200) }).parse(request.body);
  response.json(await signIn(body.email, body.password, visitorIp(request)));
});

portalRouter.post("/auth/forgot", async (request, response) => {
  await forgotPassword(z.object({ email }).parse(request.body).email, visitorIp(request));
  response.json({ ok: true });
});

portalRouter.post("/auth/set-password", async (request, response) => {
  const body = z.object({ token: z.string().min(20).max(200), password: newPassword }).parse(request.body);
  response.json(await setPassword(body.token, body.password));
});

portalRouter.post("/auth/open", async (request, response) => {
  response.json(await openLink(z.object({ token: z.string().min(20).max(200) }).parse(request.body).token));
});

portalRouter.post("/enquiries", async (request, response) => {
  await saveEnquiry(request.body, visitorIp(request));
  response.json({ ok: true });
});

portalRouter.get("/reports/:id/file", async (request, response) => {
  const id = String(request.params.id);
  if (!fileLinkValid(id, Number(request.query.expires), String(request.query.signature ?? ""))) {
    response.status(403).type("text").send(
      "Deze link is verlopen. Open het rapport opnieuw vanuit het portaal.\nThis link has expired. Open the report again from the portal.");
    return;
  }
  const [report] = await rows<{ fileKey: string | null; fileName: string | null }>(
    `SELECT "fileKey", "fileName" FROM "PortalReport" WHERE "id" = $1`, id);
  const file = report?.fileKey ? await getObject(report.fileKey) : null;
  if (!file) throw new AuthError("Report not found.", 404);
  response.setHeader("Content-Type", "application/pdf");
  response.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(report.fileName ?? "rapport.pdf")}`);
  response.setHeader("Cache-Control", "private, max-age=3600");
  response.send(file.body);
});

portalRouter.get("/greetings/:file", sendCardImage);

// ─── With login ───

portalRouter.use(requirePortalLogin);

portalRouter.get("/me", async (request, response) => {
  const sites = await sitesFor(request.portal!);
  // Times seen in Google in the last 28 days, from the saved numbers.
  const seen = await rows<{ siteId: string; seen: number | null }>(
    `SELECT "siteId", ("data" #>> '{totals,1m,now,seen}')::int AS "seen" FROM "PortalCache" WHERE "key" = 'google' AND "siteId" = ANY($1::text[])`,
    sites.map((s) => s.id));
  response.json({
    user: request.portal,
    sites: sites.map((s) => ({ id: s.id, name: s.name, url: s.url, seen: seen.find((x) => x.siteId === s.id)?.seen ?? null })),
  });
});

portalRouter.patch("/me", async (request, response) => {
  const { lang } = z.object({ lang: z.enum(["nl", "en"]) }).parse(request.body);
  const { id, role, siteId } = request.portal!;
  if (role === "client") await run(`UPDATE "${siteId ? "PortalLink" : "PortalUser"}" SET "lang" = $2 WHERE "id" = $1`, id, lang);
  response.json({ ok: true });
});

portalRouter.post("/auth/change-password", async (request, response) => {
  const body = z.object({ current: z.string().min(1).max(200), password: newPassword }).parse(request.body);
  response.json(await changePassword(request.portal!, body.current, body.password, visitorIp(request)));
});

portalRouter.get("/sites/:slug", async (request, response) => {
  const site = await siteFor(request.portal!, request.params.slug);
  const [page, greeting] = await Promise.all([sitePage(site), greetingFor(request.portal!, site.id)]);
  response.json({ ...page, greeting });
});

portalRouter.post("/sites/:slug/content/:id/approve", async (request, response) => {
  const person = request.portal!;
  const site = await siteFor(person, request.params.slug);
  if (person.role !== "client") throw new AuthError("Only the client can approve an article.", 403);
  const [item] = await rows<{ title: string }>(
    `UPDATE "PortalContent" SET "approvedAt" = NOW(), "approvedBy" = $3
     WHERE "id" = $1 AND "siteId" = $2 AND "status" = 'review' AND "approvedAt" IS NULL RETURNING "title"`,
    request.params.id, site.id, person.name);
  if (item) notifyTeam(`${site.name}: article approved`, `${person.name} approved "${item.title}".`);
  response.json({ ok: true });
});

const messageText = z.string().trim().min(1, "Please write a message.").max(5000, "This message is too long.");

portalRouter.post("/sites/:slug/threads", async (request, response) => {
  const person = request.portal!;
  const site = await siteFor(person, request.params.slug);
  const body = z.object({
    type: z.enum(["update", "question", "comment"]),
    title: z.string().trim().min(1, "Please enter a subject.").max(200),
    text: messageText,
    linked: z.string().trim().max(300).nullish(),
  }).parse(request.body);
  const fromTeam = person.role === "team";
  const id = randomUUID();
  // One statement, so a question can never exist without its message.
  await run(
    `WITH t AS (INSERT INTO "PortalThread" ("id", "siteId", "type", "title", "linked") VALUES ($1, $2, $3, $4, $5) RETURNING "id")
     INSERT INTO "PortalMessage" ("id", "threadId", "fromTeam", "authorId", "authorName", "body")
     VALUES ($6, (SELECT "id" FROM t), $7, $8, $9, $10)`,
    id, site.id, body.type, body.title, body.linked || null, randomUUID(), fromTeam, person.id, person.name, body.text);
  if (!fromTeam) notifyTeam(`${site.name}: ${body.title}`, `${person.name}: ${body.text}`);
  await afterMessage({ siteId: site.id, siteName: site.name, threadId: id, title: body.title, fromTeam, text: body.text, isNew: true });
  response.status(201).json({ id, threads: await listThreads(site.id) });
});

async function threadOf(siteId: string, id: string) {
  const [thread] = await rows<{ id: string; title: string }>(
    `SELECT "id", "title" FROM "PortalThread" WHERE "id" = $1 AND "siteId" = $2`, id, siteId);
  if (!thread) throw new AuthError("Question not found.", 404);
  return thread;
}

portalRouter.post("/sites/:slug/threads/:id/messages", async (request, response) => {
  const person = request.portal!;
  const site = await siteFor(person, request.params.slug);
  const { text } = z.object({ text: messageText }).parse(request.body);
  const thread = await threadOf(site.id, request.params.id);
  const fromTeam = person.role === "team";
  await run(
    `INSERT INTO "PortalMessage" ("id", "threadId", "fromTeam", "authorId", "authorName", "body") VALUES ($1, $2, $3, $4, $5, $6)`,
    randomUUID(), thread.id, fromTeam, person.id, person.name, text);
  // An answer from the team means we are on it; a new message reopens a finished question.
  await run(
    `UPDATE "PortalThread" SET "status" = 'progress' WHERE "id" = $1 AND "status" = ANY($2::text[])`,
    thread.id, fromTeam ? ["new", "done"] : ["done"]);
  if (!fromTeam) notifyTeam(`${site.name}: ${thread.title}`, `${person.name}: ${text}`);
  await afterMessage({ siteId: site.id, siteName: site.name, threadId: thread.id, title: thread.title, fromTeam, text });
  response.status(201).json({ threads: await listThreads(site.id) });
});

portalRouter.patch("/sites/:slug/threads/:id", async (request, response) => {
  const site = await siteFor(request.portal!, request.params.slug);
  const { status } = z.object({ status: z.enum(["progress", "done"]) }).parse(request.body);
  const thread = await threadOf(site.id, request.params.id);
  await run(`UPDATE "PortalThread" SET "status" = $2 WHERE "id" = $1`, thread.id, status);
  announce(site.id, thread.id, "status");
  response.json({ threads: await listThreads(site.id) });
});

// ─── Live chat: the questions again after a live update, "seen", and push notifications ───

portalRouter.get("/sites/:slug/threads", async (request, response) => {
  const site = await siteFor(request.portal!, request.params.slug);
  response.json({ threads: await listThreads(site.id) });
});

portalRouter.post("/sites/:slug/threads/:id/read", async (request, response) => {
  const person = request.portal!;
  const site = await siteFor(person, request.params.slug);
  const thread = await threadOf(site.id, request.params.id);
  await markRead(thread.id, person.role === "team" ? "team" : "client");
  response.json({ ok: true });
});

const pushSubscription = z.object({
  endpoint: z.string().url().max(1000).refine((u) => u.startsWith("https://"), "Not a push address."),
  keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
});

portalRouter.get("/push/key", (_request, response) => {
  response.json({ publicKey: pushPublicKey() });
});

portalRouter.post("/push/subscriptions", async (request, response) => {
  const subscription = pushSubscription.parse(request.body);
  const saved = await savePushSubscription(request.portal!, subscription, request.headers["user-agent"]);
  if (!saved) throw new AuthError("Notifications are for clients.", 400);
  response.status(201).json({ ok: true });
});

portalRouter.post("/push/subscriptions/check", async (request, response) => {
  const { endpoint } = z.object({ endpoint: z.string().max(1000) }).parse(request.body);
  response.json({ on: await hasPushSubscription(request.portal!, endpoint) });
});

portalRouter.delete("/push/subscriptions", async (request, response) => {
  const { endpoint } = z.object({ endpoint: z.string().max(1000) }).parse(request.body);
  await removePushSubscription(request.portal!, endpoint);
  response.json({ ok: true });
});

portalRouter.use("/team", requireTeam, portalTeamRouter);
portalRouter.use((_request, response) => {
  response.status(404).json({ message: "Not found." });
});
