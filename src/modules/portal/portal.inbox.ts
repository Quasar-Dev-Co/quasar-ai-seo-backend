import { randomUUID } from "node:crypto";

import { Router, type Response } from "express";
import { z } from "zod";

import { logger } from "../../config/logger.js";
import { requireAuth } from "../auth/auth.middleware.js";
import { authRepository } from "../auth/auth.repository.js";
import { AuthError } from "../auth/auth.service.js";
import { WAITING } from "./portal.approvals.js";
import { afterMessage, markRead } from "./portal.chat.js";
import { announce } from "./portal.realtime.js";
import { LINKS_FOR_SITE } from "./portal.sites.js";
import { rows, run } from "./portal.tables.js";

// Client messages in the main dashboard (/api/client-messages), for everyone signed in, like
// Client links and Enquiries: the questions customers ask in the portal, answered live.

export const clientMessagesRouter = Router();
clientMessagesRouter.use(requireAuth);
clientMessagesRouter.use((_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
});

const fail = (response: Response, error: unknown, fallback: string) => {
  if (error instanceof AuthError) return void response.status(error.statusCode).json({ message: error.message });
  if (error instanceof z.ZodError) return void response.status(400).json({ message: error.issues[0]?.message ?? "Check the input." });
  response.status(500).json({ message: error instanceof Error ? error.message : fallback });
};

const messageText = z.string().trim().min(1, "Please write a message.").max(5000, "This message is too long.");

clientMessagesRouter.get("/", async (_request, response) => {
  try {
    const threads = await rows(
      `SELECT t."id", t."siteId", s."name" AS "siteName", s."url" AS "siteUrl", t."type", t."status", t."title", t."createdAt",
         t."teamReadAt", t."clientReadAt", l."body" AS "lastText", l."fromTeam" AS "lastFromTeam", l."authorName" AS "lastAuthor", l."createdAt" AS "lastAt",
         (SELECT COUNT(*)::int FROM "PortalMessage" m WHERE m."threadId" = t."id" AND NOT m."fromTeam"
            AND m."createdAt" > COALESCE(t."teamReadAt", 'epoch'::timestamptz)) AS "unread",
         (SELECT COUNT(*)::int FROM "PortalMessage" m WHERE m."threadId" = t."id") AS "messages"
       FROM "PortalThread" t JOIN "PortalSite" s ON s."id" = t."siteId"
       JOIN LATERAL (SELECT m."body", m."fromTeam", m."authorName", m."createdAt" FROM "PortalMessage" m WHERE m."threadId" = t."id"
                     ORDER BY m."createdAt" DESC, m."id" DESC LIMIT 1) l ON TRUE
       WHERE s."active"
       ORDER BY l."createdAt" DESC
       LIMIT 500`);
    const sites = await rows(`SELECT "id", "name", "url" FROM "PortalSite" WHERE "active" ORDER BY "name"`);
    response.json({ threads, sites });
  } catch (error) {
    fail(response, error, "Could not load the client messages.");
  }
});

/** The numbers in the dashboard menu: unread customer messages, enquiries not marked done, and items waiting for approval. */
clientMessagesRouter.get("/counts", async (_request, response) => {
  try {
    const [counts] = await rows<{ messages: number; enquiries: number; approvals: number }>(
      `SELECT
         (SELECT COUNT(*)::int FROM "PortalMessage" m JOIN "PortalThread" t ON t."id" = m."threadId" JOIN "PortalSite" s ON s."id" = t."siteId"
            WHERE s."active" AND NOT m."fromTeam" AND m."createdAt" > COALESCE(t."teamReadAt", 'epoch'::timestamptz)) AS "messages",
         (SELECT COUNT(*)::int FROM "PortalEnquiry" WHERE "status" = 'new') AS "enquiries",
         ${WAITING} AS "approvals"`);
    response.json(counts);
  } catch (error) {
    fail(response, error, "Could not count the messages.");
  }
});

type ThreadRow = { id: string; siteId: string; siteName: string; siteUrl: string; type: string; status: string; title: string; linked: string | null; createdAt: Date; teamReadAt: Date | null; clientReadAt: Date | null };

async function threadOf(id: string): Promise<ThreadRow> {
  const [thread] = await rows<ThreadRow>(
    `SELECT t."id", t."siteId", s."name" AS "siteName", s."url" AS "siteUrl", t."type", t."status", t."title", t."linked", t."createdAt",
       t."teamReadAt", t."clientReadAt"
     FROM "PortalThread" t JOIN "PortalSite" s ON s."id" = t."siteId" WHERE t."id" = $1 AND s."active"`, id);
  if (!thread) throw new AuthError("This question was not found.", 404);
  return thread;
}

clientMessagesRouter.get("/:id", async (request, response) => {
  try {
    const thread = await threadOf(String(request.params.id));
    const [messages, clients] = await Promise.all([
      rows(`SELECT "id", "fromTeam", "authorName", "body", "createdAt" FROM "PortalMessage" WHERE "threadId" = $1 ORDER BY "createdAt", "id"`, thread.id),
      rows(
        `SELECT "name", "email", 'link' AS "kind" FROM "PortalLink" WHERE "siteId" = $1 AND "active" AND ("expiresAt" IS NULL OR "expiresAt" > NOW())
         UNION ALL
         SELECT u."name", u."email", 'account' FROM "PortalUser" u JOIN "PortalMember" m ON m."userId" = u."id" WHERE m."siteId" = $1 AND u."active"`,
        thread.siteId),
    ]);
    const [push] = await rows<{ devices: number }>(
      `SELECT COUNT(*)::int AS "devices" FROM "PortalPushSubscription" p
       WHERE (p."personKind" = 'link' AND p."personId" IN (${LINKS_FOR_SITE}))
          OR (p."personKind" = 'user' AND p."personId" IN (SELECT "userId" FROM "PortalMember" WHERE "siteId" = $1))`, thread.siteId);
    response.json({ thread, messages, clients, pushDevices: push?.devices ?? 0 });
  } catch (error) {
    fail(response, error, "Could not load this question.");
  }
});

clientMessagesRouter.post("/:id/read", async (request, response) => {
  try {
    const thread = await threadOf(String(request.params.id));
    await markRead(thread.id, "team");
    response.json({ ok: true });
  } catch (error) {
    fail(response, error, "Could not mark as read.");
  }
});

async function author(userId: string) {
  const user = await authRepository.findById(userId);
  if (!user) throw new AuthError("Please sign in again.", 401);
  return user;
}

clientMessagesRouter.post("/:id/messages", async (request, response) => {
  try {
    const { text } = z.object({ text: messageText }).parse(request.body);
    const thread = await threadOf(String(request.params.id));
    const user = await author(request.user!.sub);
    const id = randomUUID();
    await run(
      `INSERT INTO "PortalMessage" ("id", "threadId", "fromTeam", "authorId", "authorName", "body") VALUES ($1, $2, TRUE, $3, $4, $5)`,
      id, thread.id, user.id, user.name, text);
    // An answer from the team means we are on it.
    await run(`UPDATE "PortalThread" SET "status" = 'progress' WHERE "id" = $1 AND "status" IN ('new', 'done')`, thread.id);
    await afterMessage({ siteId: thread.siteId, siteName: thread.siteName, threadId: thread.id, title: thread.title, fromTeam: true, text });
    response.status(201).json({ id });
  } catch (error) {
    fail(response, error, "Could not send the message.");
  }
});

clientMessagesRouter.patch("/:id", async (request, response) => {
  try {
    const { status } = z.object({ status: z.enum(["new", "progress", "done"]) }).parse(request.body);
    const thread = await threadOf(String(request.params.id));
    await run(`UPDATE "PortalThread" SET "status" = $2 WHERE "id" = $1`, thread.id, status);
    announce(thread.siteId, thread.id, "status");
    response.json({ ok: true });
  } catch (error) {
    fail(response, error, "Could not change the status.");
  }
});

/** Deletes a conversation with all its messages, for the team and the customer. It cannot be undone. */
clientMessagesRouter.delete("/:id", async (request, response) => {
  try {
    const thread = await threadOf(String(request.params.id));
    await run(`DELETE FROM "PortalThread" WHERE "id" = $1`, thread.id); // its messages go with it
    logger.info({ threadId: thread.id, siteId: thread.siteId, userId: request.user!.sub }, "Client conversation deleted");
    announce(thread.siteId, thread.id, "deleted");
    response.json({ ok: true });
  } catch (error) {
    fail(response, error, "Could not delete the conversation.");
  }
});

/** The team starts a conversation with a customer. */
clientMessagesRouter.post("/", async (request, response) => {
  try {
    const body = z.object({
      siteId: z.string().min(1, "Choose a website."),
      title: z.string().trim().min(1, "Please enter a subject.").max(200),
      text: messageText,
    }).parse(request.body);
    const [site] = await rows<{ id: string; name: string }>(`SELECT "id", "name" FROM "PortalSite" WHERE "id" = $1 AND "active"`, body.siteId);
    if (!site) throw new AuthError("This website is not in the client portal.", 404);
    const user = await author(request.user!.sub);
    const id = randomUUID();
    await run(
      `WITH t AS (INSERT INTO "PortalThread" ("id", "siteId", "type", "status", "title") VALUES ($1, $2, 'update', 'progress', $3) RETURNING "id")
       INSERT INTO "PortalMessage" ("id", "threadId", "fromTeam", "authorId", "authorName", "body") VALUES ($4, (SELECT "id" FROM t), TRUE, $5, $6, $7)`,
      id, site.id, body.title, randomUUID(), user.id, user.name, body.text);
    await afterMessage({ siteId: site.id, siteName: site.name, threadId: id, title: body.title, fromTeam: true, text: body.text, isNew: true });
    response.status(201).json({ id });
  } catch (error) {
    fail(response, error, "Could not send the message.");
  }
});
