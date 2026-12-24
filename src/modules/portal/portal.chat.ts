import { createECDH, createHmac, randomUUID } from "node:crypto";

import webpush from "web-push";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import type { PortalPerson } from "./portal.auth.js";
import { PORTAL_URL } from "./portal.config.js";
import { linkUrl } from "./portal.links.js";
import { canSendMail, sendMessageEmail, teamMailbox } from "./portal.mail.js";
import { announce } from "./portal.realtime.js";
import { rows, run } from "./portal.tables.js";

// Live chat around the portal's questions:
//   - push notifications to the customer's phone or computer when the team answers (Web Push),
//   - an email when a message has had no answer for REMIND_HOURS hours: to our mailbox when a
//     client waits for us, to the client when they have not read or answered our message.

const REMIND_HOURS = Math.max(1, Number(process.env.PORTAL_REMIND_HOURS) || 5);
/** Older messages are not emailed about any more (also: no flood of emails about old questions). */
const REMIND_WINDOW_HOURS = 48;

// ─── Push ───

/**
 * VAPID keys identify this server to the browsers' push services. Set VAPID_PUBLIC_KEY and
 * VAPID_PRIVATE_KEY to choose them; otherwise they are derived from JWT_SECRET, so they stay the
 * same after every restart and on every server without being stored anywhere.
 */
function vapidKeys(): { publicKey: string; privateKey: string } {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  }
  for (let i = 0; ; i++) {
    const privateKey = createHmac("sha256", env.JWT_SECRET).update(`client-portal:push:${i}`).digest();
    try {
      const ecdh = createECDH("prime256v1");
      ecdh.setPrivateKey(privateKey);
      return { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey: privateKey.toString("base64url") };
    } catch { /* not a valid key (almost never): try the next one */ }
  }
}

const VAPID = vapidKeys();
const subject = () => {
  const mailbox = teamMailbox();
  return mailbox.includes("@") ? `mailto:${mailbox}` : PORTAL_URL.startsWith("https://") ? PORTAL_URL : "mailto:info@quasarasoft.com";
};

export const pushPublicKey = () => VAPID.publicKey;

type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };

/** Who a subscription belongs to: a client link, or a client account. The team gets no portal push. */
function owner(person: PortalPerson): { kind: "link" | "user"; id: string } | null {
  if (person.role !== "client") return null;
  return { kind: person.siteId ? "link" : "user", id: person.id };
}

export async function savePushSubscription(person: PortalPerson, sub: Subscription, userAgent: string | undefined): Promise<boolean> {
  const who = owner(person);
  if (!who) return false;
  await run(
    `INSERT INTO "PortalPushSubscription" ("id", "endpoint", "p256dh", "auth", "personKind", "personId", "lang", "userAgent")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT ("endpoint") DO UPDATE SET "p256dh" = EXCLUDED."p256dh", "auth" = EXCLUDED."auth", "personKind" = EXCLUDED."personKind",
       "personId" = EXCLUDED."personId", "lang" = EXCLUDED."lang", "userAgent" = EXCLUDED."userAgent"`,
    randomUUID(), sub.endpoint, sub.keys.p256dh, sub.keys.auth, who.kind, who.id, person.lang ?? "nl", userAgent?.slice(0, 300) ?? null);
  return true;
}

export async function removePushSubscription(person: PortalPerson, endpoint: string): Promise<void> {
  const who = owner(person);
  if (who) await run(`DELETE FROM "PortalPushSubscription" WHERE "endpoint" = $1 AND "personKind" = $2 AND "personId" = $3`, endpoint, who.kind, who.id);
}

export async function hasPushSubscription(person: PortalPerson, endpoint: string): Promise<boolean> {
  const who = owner(person);
  if (!who) return false;
  const [row] = await rows<{ id: string }>(
    `SELECT "id" FROM "PortalPushSubscription" WHERE "endpoint" = $1 AND "personKind" = $2 AND "personId" = $3`, endpoint, who.kind, who.id);
  return !!row;
}

type PushTarget = { id: string; endpoint: string; p256dh: string; auth: string; personKind: "link" | "user"; personId: string; lang: string };

/** Every device of the customers who may see this website: its working links and its client accounts. */
function pushTargets(siteId: string): Promise<PushTarget[]> {
  return rows<PushTarget>(
    `SELECT p."id", p."endpoint", p."p256dh", p."auth", p."personKind", p."personId", p."lang" FROM "PortalPushSubscription" p
     WHERE (p."personKind" = 'link' AND p."personId" IN (
              SELECT l."id" FROM "PortalLink" l WHERE l."siteId" = $1 AND l."active" AND (l."expiresAt" IS NULL OR l."expiresAt" > NOW())))
        OR (p."personKind" = 'user' AND p."personId" IN (
              SELECT m."userId" FROM "PortalMember" m JOIN "PortalUser" u ON u."id" = m."userId" WHERE m."siteId" = $1 AND u."active"))`,
    siteId);
}

/** A notification on the customers' devices. Never fails the request that caused it. */
export async function pushToClients(site: { id: string; name: string }, thread: { id: string; title: string }, text: string): Promise<number> {
  let sent = 0;
  try {
    const targets = await pushTargets(site.id);
    await Promise.all(targets.map(async (t) => {
      const path = `/${site.id}/comments?thread=${encodeURIComponent(thread.id)}`;
      const payload = JSON.stringify({
        title: `${site.name}: ${thread.title}`.slice(0, 120),
        body: (t.lang === "en" ? "Quasar team: " : "Quasar-team: ") + (text.length > 180 ? `${text.slice(0, 177)}…` : text),
        tag: `thread-${thread.id}`,
        url: path,
        // A browser tab keeps no login: from a notification, the customer's own link opens the message.
        open: t.personKind === "link" ? linkUrl(t.personId, "comments", thread.id) : path,
      });
      try {
        await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, {
          vapidDetails: { subject: subject(), publicKey: VAPID.publicKey, privateKey: VAPID.privateKey },
          TTL: 24 * 3600,
          urgency: "high",
        });
        sent++;
        await run(`UPDATE "PortalPushSubscription" SET "lastSentAt" = NOW() WHERE "id" = $1`, t.id);
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        // The device unsubscribed or the app was removed: forget it.
        if (status === 404 || status === 410) await run(`DELETE FROM "PortalPushSubscription" WHERE "id" = $1`, t.id);
        else logger.warn({ status, error: error instanceof Error ? error.message : error }, "Portal push failed");
      }
    }));
  } catch (error) {
    logger.warn({ error: error instanceof Error ? error.message : error }, "Portal push failed");
  }
  return sent;
}

// ─── After a change ───

/** Reading a question: the other side sees "Seen". */
export async function markRead(threadId: string, side: "team" | "client"): Promise<void> {
  const [row] = await rows<{ siteId: string }>(
    `UPDATE "PortalThread" SET "${side === "team" ? "teamReadAt" : "clientReadAt"}" = NOW() WHERE "id" = $1 RETURNING "siteId"`, threadId);
  if (row) announce(row.siteId, threadId, "read");
}

/** After a message: the writer has read everything, everyone sees it live, and the customers get a push when the team wrote. */
export async function afterMessage(input: { siteId: string; siteName: string; threadId: string; title: string; fromTeam: boolean; text: string; isNew?: boolean }) {
  await run(`UPDATE "PortalThread" SET "${input.fromTeam ? "teamReadAt" : "clientReadAt"}" = NOW() WHERE "id" = $1`, input.threadId);
  announce(input.siteId, input.threadId, input.isNew ? "new" : "message");
  if (input.fromTeam) void pushToClients({ id: input.siteId, name: input.siteName }, { id: input.threadId, title: input.title }, input.text);
}

// ─── Email when nobody answers ───

type Waiting = {
  id: string; siteId: string; siteName: string; title: string; clientReadAt: Date | null;
  lastId: string; lastFromTeam: boolean; lastAt: Date;
};
type Message = { fromTeam: boolean; authorName: string; body: string; createdAt: Date };
export type PlannedEmail = { threadId: string; to: string; subject: string; paragraphs: string[]; button: { label: string; url: string } };

const time = (date: Date, lang: string) =>
  date.toLocaleString(lang === "en" ? "en-GB" : "nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" });

/** The messages of the last turn: everything since the other side last wrote. */
async function lastTurn(threadId: string): Promise<Message[]> {
  const all = await rows<Message>(
    `SELECT "fromTeam", "authorName", "body", "createdAt" FROM "PortalMessage" WHERE "threadId" = $1 ORDER BY "createdAt", "id"`, threadId);
  const side = all.at(-1)?.fromTeam;
  let i = all.length;
  while (i > 0 && all[i - 1].fromTeam === side) i--;
  return all.slice(i).slice(-10);
}

/** The customers of a website who can read its questions, with how to reach them. */
async function clientsOf(siteId: string) {
  return rows<{ kind: "link" | "user"; id: string; name: string; email: string; lang: string }>(
    `SELECT 'link' AS "kind", "id", "name", "email", "lang" FROM "PortalLink"
       WHERE "siteId" = $1 AND "active" AND ("expiresAt" IS NULL OR "expiresAt" > NOW())
     UNION ALL
     SELECT 'user', u."id", u."name", u."email", u."lang" FROM "PortalUser" u JOIN "PortalMember" m ON m."userId" = u."id"
       WHERE m."siteId" = $1 AND u."active"`, siteId);
}

/**
 * Finds messages that have waited REMIND_HOURS hours without an answer and emails about each once.
 * dryRun: only return the emails, send and record nothing (tests).
 */
export async function remindUnanswered(options: { dryRun?: boolean } = {}): Promise<PlannedEmail[]> {
  const waiting = await rows<Waiting>(
    `SELECT t."id", t."siteId", s."name" AS "siteName", t."title", t."clientReadAt",
       l."id" AS "lastId", l."fromTeam" AS "lastFromTeam", l."createdAt" AS "lastAt"
     FROM "PortalThread" t JOIN "PortalSite" s ON s."id" = t."siteId"
     JOIN LATERAL (SELECT m."id", m."fromTeam", m."createdAt" FROM "PortalMessage" m WHERE m."threadId" = t."id"
                   ORDER BY m."createdAt" DESC, m."id" DESC LIMIT 1) l ON TRUE
     WHERE s."active" AND t."status" <> 'done'
       AND l."createdAt" <= NOW() - $1::int * INTERVAL '1 hour'
       AND l."createdAt" > NOW() - $2::int * INTERVAL '1 hour'
       AND t."remindedFor" IS DISTINCT FROM l."id"`,
    REMIND_HOURS, REMIND_WINDOW_HOURS);

  const planned: PlannedEmail[] = [];
  for (const thread of waiting) {
    const emails: PlannedEmail[] = [];
    const turn = await lastTurn(thread.id);
    if (!thread.lastFromTeam) {
      // A client waits for us.
      const to = teamMailbox();
      if (to) emails.push({
        threadId: thread.id, to,
        subject: `No answer yet: ${thread.siteName} – ${thread.title}`,
        paragraphs: [
          `A client wrote in the portal ${REMIND_HOURS} hours ago and nobody has answered yet.`,
          `Website: ${thread.siteName}\nQuestion: ${thread.title}`,
          ...turn.map((m) => `${m.authorName} (${time(m.createdAt, "en")}):\n${m.body}`),
        ],
        button: { label: "Answer in Quasar AI SEO", url: `${env.FRONTEND_URL.replace(/\/+$/, "")}/client-messages?thread=${thread.id}` },
      });
    } else if (!thread.clientReadAt || thread.clientReadAt < thread.lastAt) {
      // We answered and the client has not seen it yet.
      const seen = new Set<string>();
      for (const c of await clientsOf(thread.siteId)) {
        if (!c.email || seen.has(c.email.toLowerCase())) continue;
        seen.add(c.email.toLowerCase());
        const en = c.lang === "en";
        const url = c.kind === "link" ? linkUrl(c.id, "comments", thread.id) : `${PORTAL_URL}/${thread.siteId}/comments?thread=${thread.id}`;
        emails.push({
          threadId: thread.id, to: c.email,
          subject: en ? `New message about ${thread.title}` : `Nieuw bericht over ${thread.title}`,
          paragraphs: [
            en ? `Hello ${c.name},` : `Beste ${c.name},`,
            en ? `We sent you a message in your portal about "${thread.title}" (${thread.siteName}):` : `Wij hebben u een bericht gestuurd in uw portaal over "${thread.title}" (${thread.siteName}):`,
            ...turn.map((m) => `${time(m.createdAt, c.lang)}:\n${m.body}`),
            en ? "You can answer in the portal." : "U kunt antwoorden in het portaal.",
          ],
          button: { label: en ? "Open the message" : "Open het bericht", url },
        });
      }
    }
    planned.push(...emails);
    if (options.dryRun) continue;
    let ok = true;
    for (const e of emails) ok = (await sendMessageEmail(e.to, e.subject, e.paragraphs, e.button)) && ok;
    // Recorded once sent (or when there was nobody to email), so each message is emailed about once.
    if (ok) await run(`UPDATE "PortalThread" SET "remindedFor" = $2 WHERE "id" = $1`, thread.id, thread.lastId);
  }
  return planned;
}

let started = false;

/** Checks every 10 minutes. Only where email works (not on a PC: links to localhost open nothing). */
export function startReminderRunner(): void {
  if (started) return;
  started = true;
  let busy = false;
  const tick = async () => {
    if (busy || !canSendMail()) return;
    busy = true;
    try {
      const sent = await remindUnanswered();
      if (sent.length) logger.info({ emails: sent.length }, "Portal message reminders sent");
    } catch (error) {
      logger.warn({ error: error instanceof Error ? error.message : error }, "Portal message reminders failed");
    } finally {
      busy = false;
    }
  };
  setTimeout(() => void tick(), 60_000).unref();
  setInterval(() => void tick(), 10 * 60_000).unref();
}
