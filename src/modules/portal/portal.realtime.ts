import type { Server as HttpServer } from "node:http";

import type { Request, Response } from "express";
import { Server, type Namespace, type Socket } from "socket.io";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { authRepository } from "../auth/auth.repository.js";
import { authService } from "../auth/auth.service.js";
import { requirePortalLogin, type PortalPerson } from "./portal.auth.js";
import { PORTAL_ORIGINS } from "./portal.config.js";
import { sitesFor } from "./portal.sites.js";
import { rows } from "./portal.tables.js";

// Live updates for portal questions (Socket.IO on this backend, path /socket.io):
//   /portal  the client portal, signed in with the portal login. Joins a room per website it may see.
//   /team    the main dashboard (Client messages), signed in with the dashboard login.
// Both get "thread" when a question changes (they then fetch it again over HTTP, which checks
// access), and "typing" while the other side writes. Nothing secret is sent over the socket.

let portalNs: Namespace | null = null;
let teamNs: Namespace | null = null;

/** The portal person behind a portal login, checked the same way as every HTTP request. */
async function portalPerson(token: unknown): Promise<PortalPerson> {
  const request = { headers: { authorization: `Bearer ${String(token ?? "")}` } } as Request;
  await requirePortalLogin(request, {} as Response, () => undefined);
  return request.portal!;
}

async function siteOfThread(threadId: unknown): Promise<string | null> {
  if (typeof threadId !== "string" || threadId.length > 64) return null;
  const [row] = await rows<{ siteId: string }>(`SELECT "siteId" FROM "PortalThread" WHERE "id" = $1`, threadId);
  return row?.siteId ?? null;
}

/** At most one "typing" per person every 1.5 seconds. */
function throttled(socket: Socket): boolean {
  const now = Date.now();
  if (now - (socket.data.typedAt ?? 0) < 1500) return true;
  socket.data.typedAt = now;
  return false;
}

const RECHECK_MS = 5 * 60_000;

export function attachRealtime(server: HttpServer): Server {
  const io = new Server(server, {
    path: "/socket.io",
    serveClient: false,
    cors: { origin: [...new Set([...PORTAL_ORIGINS, env.FRONTEND_URL, "http://localhost:3000"])] },
  });
  portalNs = io.of("/portal");
  teamNs = io.of("/team");

  portalNs.use((socket, next) => {
    portalPerson(socket.handshake.auth?.token)
      .then((person) => { socket.data.person = person; next(); })
      .catch(() => next(new Error("Please sign in again.")));
  });
  portalNs.on("connection", async (socket) => {
    const person = socket.data.person as PortalPerson;
    const sites = new Set((await sitesFor(person).catch(() => [])).map((s) => s.id));
    socket.data.sites = sites;
    for (const id of sites) void socket.join(`site:${id}`);
    // Links can be turned off, expire or be added while the page is open: then the websites change, or the socket closes.
    const recheck = setInterval(() => {
      portalPerson(socket.handshake.auth?.token).then(async (now) => {
        const allowed = new Set((await sitesFor(now)).map((s) => s.id));
        for (const id of sites) if (!allowed.has(id)) { sites.delete(id); void socket.leave(`site:${id}`); }
        for (const id of allowed) if (!sites.has(id)) { sites.add(id); void socket.join(`site:${id}`); }
      }).catch(() => socket.disconnect(true));
    }, RECHECK_MS);
    socket.on("disconnect", () => clearInterval(recheck));
    socket.on("typing", async (data: { threadId?: unknown }) => {
      if (throttled(socket)) return;
      const siteId = await siteOfThread(data?.threadId).catch(() => null);
      if (!siteId || !sites.has(siteId)) return;
      const event = { siteId, threadId: data.threadId, from: person.role === "team" ? "team" : "client", name: person.name };
      socket.to(`site:${siteId}`).emit("typing", event);
      teamNs?.emit("typing", event);
    });
  });

  teamNs.use((socket, next) => {
    void (async () => {
      const payload = authService.verifyToken(String(socket.handshake.auth?.token ?? ""));
      const user = await authRepository.findById(payload.sub);
      if (!user) throw new Error("unknown user");
      socket.data.user = { id: user.id, name: user.name };
    })().then(() => next(), () => next(new Error("Please sign in again.")));
  });
  teamNs.on("connection", (socket) => {
    socket.on("typing", async (data: { threadId?: unknown }) => {
      if (throttled(socket)) return;
      const siteId = await siteOfThread(data?.threadId).catch(() => null);
      if (!siteId) return;
      const event = { siteId, threadId: data.threadId, from: "team", name: socket.data.user.name };
      portalNs?.to(`site:${siteId}`).emit("typing", event);
      socket.broadcast.emit("typing", event);
    });
  });

  logger.info("Live portal messages ready (Socket.IO)");
  return io;
}

/** Tells everyone who can see this website that a question changed. */
export function announce(siteId: string, threadId: string, kind: "new" | "message" | "status" | "read" | "deleted"): void {
  const event = { siteId, threadId, kind };
  portalNs?.to(`site:${siteId}`).emit("thread", event);
  teamNs?.emit("thread", event);
}

/** Tells the team (never the portal) that something waits for approval, or was approved. They fetch the list again over HTTP. */
export function announceApproval(): void {
  teamNs?.emit("approval", {});
}

/** Tells the team (never the portal) that an enquiry came in or changed. Only the id: they fetch the list again over HTTP. */
export function announceEnquiry(id: string, kind: "new" | "status" | "deleted"): void {
  teamNs?.emit("enquiry", { id, kind });
}
