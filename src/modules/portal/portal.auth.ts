import { createHash, randomBytes } from "node:crypto";

import bcrypt from "bcryptjs";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";

import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { AuthError } from "../auth/auth.service.js";
import { PORTAL_URL, portalKey } from "./portal.config.js";
import { linkPerson } from "./portal.links.js";
import { sendReset } from "./portal.mail.js";
import { rows, run } from "./portal.tables.js";

// Who uses the portal:
//   client  an account in PortalUser, sees only the websites in PortalMember
//   team    a super user of the main app, sees every website and the Team page
//   link    a client who opened a link from the main dashboard, see portal.links.ts: no login, the websites of that email address

export type PortalPerson = { id: string; name: string; email: string; lang: "nl" | "en" | null; role: "client" | "team"; siteId?: string };

declare module "express-serve-static-core" {
  interface Request {
    portal?: PortalPerson;
  }
}

type UserRow = {
  id: string; email: string; name: string; passwordHash: string | null; lang: "nl" | "en"; active: boolean; linkExpires: Date | null;
};
const USER = `"id", "email", "name", "passwordHash", "lang", "active", "linkExpires"`;

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
/** Part of every login token, so changing the password signs out all devices. */
const stamp = (passwordHash: string) => sha(passwordHash).slice(0, 16);

const clientPerson = (user: UserRow): PortalPerson => ({ id: user.id, name: user.name, email: user.email, lang: user.lang, role: "client" });

function issue(person: PortalPerson, passwordHash: string) {
  const token = jwt.sign({ sub: person.id, role: person.role, stamp: stamp(passwordHash) }, portalKey("login"), { expiresIn: "30d" });
  return { token, user: person };
}

// ─── Slow down password guessing (per email + address, and per address) ───

const WINDOW_MS = 15 * 60 * 1000;
const failures = new Map<string, { count: number; until: number }>();

function assertAllowed(keys: Array<[string, number]>): void {
  const now = Date.now();
  if (failures.size > 5000) for (const [key, f] of failures) if (f.until < now) failures.delete(key);
  for (const [key, max] of keys) {
    const f = failures.get(key);
    if (f && f.until > now && f.count >= max) throw new AuthError("Too many attempts. Please try again in 15 minutes.", 429);
  }
}

function countFailure(keys: Array<[string, number]>): void {
  const now = Date.now();
  for (const [key] of keys) {
    const f = failures.get(key);
    if (f && f.until > now) f.count += 1;
    else failures.set(key, { count: 1, until: now + WINDOW_MS });
  }
}

/** nginx puts the visitor's real address in X-Forwarded-For. */
export const visitorIp = (request: Request) =>
  String(request.headers["x-forwarded-for"] ?? "").split(",")[0].trim() || request.ip || "unknown";

// ─── Sign in ───

const DUMMY_HASH = bcrypt.hashSync(randomBytes(16).toString("hex"), env.BCRYPT_ROUNDS);

export async function signIn(emailInput: string, password: string, ip: string) {
  const email = emailInput.trim().toLowerCase();
  const limits: Array<[string, number]> = [[`${email}|${ip}`, 6], [`ip|${ip}`, 40]];
  assertAllowed(limits);

  const [client] = await rows<UserRow>(`SELECT ${USER} FROM "PortalUser" WHERE "email" = $1`, email);
  const member = client ? null : await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" }, role: "super" } });
  const hash = client?.passwordHash ?? member?.passwordHash;
  // Always compare, so the answer takes equally long whether or not the account exists.
  const correct = await bcrypt.compare(password, hash ?? DUMMY_HASH);
  if (!hash || !correct || (client && !client.active)) {
    countFailure(limits);
    throw new AuthError("Email or password is not correct.", 401);
  }
  failures.delete(limits[0][0]);

  if (client) {
    await run(`UPDATE "PortalUser" SET "lastLoginAt" = NOW() WHERE "id" = $1`, client.id);
    return issue(clientPerson(client), hash);
  }
  return issue({ id: member!.id, name: member!.name, email: member!.email, lang: null, role: "team" }, hash);
}

// ─── Links to choose a password (invite and forgotten password) ───

export async function createPasswordLink(userId: string, hours: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await run(`UPDATE "PortalUser" SET "linkHash" = $2, "linkExpires" = NOW() + make_interval(hours => $3::int) WHERE "id" = $1`, userId, sha(token), hours);
  // After the #, so the token never reaches a web server's log.
  return `${PORTAL_URL}/set-password#${token}`;
}

/** Same answer whether or not the account exists, so nobody can find out who the clients are. */
export async function forgotPassword(emailInput: string, ip: string): Promise<void> {
  const limits: Array<[string, number]> = [[`forgot|${emailInput.trim().toLowerCase()}`, 3], [`forgot-ip|${ip}`, 10]];
  assertAllowed(limits);
  countFailure(limits);
  const [user] = await rows<UserRow>(`SELECT ${USER} FROM "PortalUser" WHERE "email" = $1 AND "active"`, emailInput.trim().toLowerCase());
  if (user) void createPasswordLink(user.id, 1).then((url) => sendReset(user, url)).catch(() => undefined);
}

export async function setPassword(token: string, password: string) {
  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
  const [user] = await rows<UserRow>(
    `UPDATE "PortalUser" SET "passwordHash" = $2, "linkHash" = NULL, "linkExpires" = NULL, "lastLoginAt" = NOW()
     WHERE "linkHash" = $1 AND "linkExpires" > NOW() AND "active" RETURNING ${USER}`, sha(token), passwordHash);
  if (!user) throw new AuthError("This link has expired or was already used. Ask for a new one.", 400);
  return issue(clientPerson(user), passwordHash);
}

export async function changePassword(person: PortalPerson, current: string, next: string, ip: string) {
  if (person.role === "team") throw new AuthError("Change your password in the main Quasar AI SEO app.", 400);
  if (person.siteId) throw new AuthError("You opened this with a link, which has no password.", 400);
  const limits: Array<[string, number]> = [[`change|${person.id}|${ip}`, 6]];
  assertAllowed(limits);
  const [user] = await rows<UserRow>(`SELECT ${USER} FROM "PortalUser" WHERE "id" = $1`, person.id);
  if (!user?.passwordHash || !(await bcrypt.compare(current, user.passwordHash))) {
    countFailure(limits);
    throw new AuthError("Your current password is not correct.", 400);
  }
  const passwordHash = await bcrypt.hash(next, env.BCRYPT_ROUNDS);
  await run(`UPDATE "PortalUser" SET "passwordHash" = $2 WHERE "id" = $1`, person.id, passwordHash);
  return issue(person, passwordHash);
}

// ─── Who is asking ───

/** Checked against the database on every request, so removing access works immediately. */
export async function requirePortalLogin(request: Request, _response: Response, next: NextFunction) {
  const [scheme, token] = (request.headers.authorization ?? "").split(" ");
  const expired = () => new AuthError("Please sign in again.", 401);
  let claims: { sub?: string; role?: string; stamp?: string };
  try {
    if (scheme !== "Bearer" || !token) throw expired();
    claims = jwt.verify(token, portalKey("login")) as typeof claims;
  } catch {
    throw expired();
  }

  if (claims.role === "team") {
    const user = await prisma.user.findUnique({ where: { id: String(claims.sub) } });
    if (!user || user.role !== "super" || stamp(user.passwordHash) !== claims.stamp) throw expired();
    request.portal = { id: user.id, name: user.name, email: user.email, lang: null, role: "team" };
  } else if (claims.role === "link") {
    const person = await linkPerson(String(claims.sub));
    if (!person) throw expired();
    request.portal = person;
  } else {
    const [user] = await rows<UserRow>(`SELECT ${USER} FROM "PortalUser" WHERE "id" = $1`, String(claims.sub));
    if (!user?.active || !user.passwordHash || stamp(user.passwordHash) !== claims.stamp) throw expired();
    request.portal = clientPerson(user);
  }
  next();
}

export function requireTeam(request: Request, _response: Response, next: NextFunction) {
  if (request.portal?.role !== "team") throw new AuthError("Only the team can do this.", 403);
  next();
}
