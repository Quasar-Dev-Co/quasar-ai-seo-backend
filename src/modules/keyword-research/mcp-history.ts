import { createHash, randomUUID } from "node:crypto";

import { prisma } from "../../lib/prisma.js";
import { logger } from "../../config/logger.js";
import { readStoredText, saveFile } from "../../lib/storage.js";
import { openContentChannel } from "../../lib/wp-content.js";

// Change history for MCP Chat: before the chat edits a post, page or saved content
// file, the old state is saved here. Any change can then be undone from the History
// panel. Undoing is itself recorded (with the state it replaced), so an undo can be
// undone too and nothing is ever lost. It uses only routes the WordPress plugin
// already had (plus the exact-content route of plugin 2.0.3 or core WordPress for the post
// body, when available), so sites do not need a plugin update. With plugin 2.2.2 the
// snapshot also holds every stored copy of the SEO fields (seoStores), so Undo restores
// the SEO title a custom page design shows, not only the Yoast/Rank Math fields.

type SiteRow = NonNullable<Awaited<ReturnType<typeof prisma.wordPressSite.findFirst>>>;
export type SiteResolver = () => Promise<SiteRow | null>;

type PostSnapshot = {
  title: string;
  content: string;
  excerpt: string;
  status: string;
  slug: string;
  date: string;
  postType: string;
  seoPlugin: string;
  seo: Record<string, string>;
  /** Plugin 2.2.2+: every stored copy of the SEO fields (Custom Web Render, Yoast, Rank Math...), by meta key. */
  seoStores?: Record<string, string>;
  customRender?: { html: string; css: string; js: string; enabled: boolean } | null;
};

type FileSnapshot = { fileId: string; fileName: string; content: string };

export type ChangeKind = "post_update" | "post_create" | "post_trash" | "content_file";

export type ChangeRow = {
  id: string;
  userId: string;
  sessionId: string | null;
  siteId: string | null;
  ref: string | null;
  kind: ChangeKind;
  tool: string;
  label: string;
  title: string | null;
  postType: string | null;
  before: PostSnapshot | FileSnapshot | null;
  afterHash: string | null;
  createdAt: Date;
  revertedAt: Date | null;
  revertedBy: string | null;
  revertOf: string | null;
  url: string | null;
};

const MAX_SNAPSHOT_BYTES = 3 * 1024 * 1024;

export const HISTORY_TOOLS = new Set([
  "update_post", "patch_post_content", "delete_post", "update_post_meta", "fix_seo", "update_custom_render", "publish_content", "schedule_content", "update_content_page",
]);

const TOOL_LABEL: Record<string, string> = {
  update_post: "Edited post",
  patch_post_content: "Edited part of a post",
  delete_post: "Moved to trash",
  update_post_meta: "Changed title, link or SEO fields",
  fix_seo: "Fixed SEO",
  update_custom_render: "Changed custom page design",
  publish_content: "Published",
  schedule_content: "Scheduled",
  update_content_page: "Edited saved content page",
  create_post: "Created",
  schedule_posts: "Scheduled post",
  publish_landing_page: "Published landing page",
};

// ─── Table ───

let tableReady: Promise<void> | null = null;

export function ensureChangeTable(): Promise<void> {
  if (!tableReady) {
    tableReady = (async () => {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "McpChange" (
          "id" TEXT PRIMARY KEY,
          "userId" TEXT NOT NULL,
          "sessionId" TEXT,
          "siteId" TEXT,
          "ref" TEXT,
          "kind" TEXT NOT NULL,
          "tool" TEXT NOT NULL,
          "label" TEXT NOT NULL,
          "title" TEXT,
          "postType" TEXT,
          "before" JSONB,
          "afterHash" TEXT,
          "url" TEXT,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          "revertedAt" TIMESTAMPTZ,
          "revertedBy" TEXT,
          "revertOf" TEXT
        )`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "McpChange_user_idx" ON "McpChange" ("userId", "createdAt" DESC)`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "McpChange_session_idx" ON "McpChange" ("sessionId", "createdAt" DESC)`);
    })().catch((error) => { tableReady = null; throw error; });
  }
  return tableReady;
}

// ─── WordPress access (plugin routes that every plugin version has) ───

const hdr = (site: SiteRow) => ({ "X-Quasar-Token": site.token, "Content-Type": "application/json" });
const api = (site: SiteRow, path: string) => `${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1${path}`;
const timeout = () => AbortSignal.timeout(20_000);

async function readSnapshot(site: SiteRow, postId: number, withCustomRender: boolean): Promise<PostSnapshot | null> {
  const res = await fetch(api(site, `/posts/${postId}/meta`), { headers: hdr(site), signal: timeout() });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as { meta?: Record<string, unknown> } | null;
  const m = data?.meta;
  if (!m) return null;
  const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
  const seoPlugin = s(m.seo_plugin) || "none";
  const seo: Record<string, string> = {};
  if (seoPlugin === "yoast") for (const k of ["yoast_title", "yoast_description", "yoast_focus_keyword"]) seo[k] = s(m[k]);
  if (seoPlugin === "rankmath") for (const k of ["rankmath_title", "rankmath_description", "rankmath_focus_keyword"]) seo[k] = s(m[k]);
  const snap: PostSnapshot = {
    title: s(m.title), content: s(m.content), excerpt: s(m.excerpt), status: s(m.status), slug: s(m.slug),
    date: s(m.date), postType: s(m.post_type) || "post", seoPlugin, seo,
  };
  const stores = (m.seo as { stores?: Record<string, unknown> } | undefined)?.stores;
  if (stores && typeof stores === "object") {
    snap.seoStores = Object.fromEntries(Object.entries(stores).map(([k, v]) => [k, s(v)]));
  }
  if (withCustomRender) {
    const cr = await fetch(api(site, `/posts/${postId}/custom-render`), { headers: hdr(site), signal: timeout() }).catch(() => null);
    if (cr?.ok) {
      const c = (await cr.json().catch(() => null)) as { html?: string; css?: string; js?: string; enabled?: boolean } | null;
      snap.customRender = c ? { html: s(c.html), css: s(c.css), js: s(c.js), enabled: c.enabled === true } : null;
    } else {
      snap.customRender = null;
    }
  }
  return snap;
}

// JSON with sorted keys: Postgres stores JSONB with its own key order, so a saved
// snapshot must hash the same as a freshly read one.
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

function hashOf(snap: PostSnapshot): string {
  return createHash("sha1")
    .update(stable([snap.title, snap.content, snap.excerpt, snap.status, snap.slug, snap.seo, snap.customRender ?? null, ...(snap.seoStores ? [snap.seoStores] : [])]))
    .digest("hex");
}

/** Whether a post is still in a recorded state (also for states recorded before seoStores existed). */
function matchesHash(snap: PostSnapshot, hash: string): boolean {
  return hashOf(snap) === hash || (!!snap.seoStores && hashOf({ ...snap, seoStores: undefined }) === hash);
}

/** Puts a saved state back. Returns notes about anything that could not be restored exactly. */
async function writeSnapshot(site: SiteRow, postId: number, snap: PostSnapshot): Promise<string[]> {
  const notes: string[] = [];
  const restorableStatus = ["publish", "draft", "pending", "private", "future"].includes(snap.status) ? snap.status : "draft";

  // The body goes back through the exact-content channel when possible: the plugin's
  // update route filters the whole body (wp_kses_post), which could strip markup the old
  // version had.
  let contentRestored = false;
  const channel = await openContentChannel(site, postId, snap.postType || "post").catch(() => null);
  if (channel?.ok) {
    const saved = await channel.value.write(snap.content).catch(() => null);
    contentRestored = !!saved?.ok;
  }
  const patch = await fetch(api(site, `/posts/${postId}`), {
    method: "PATCH", headers: hdr(site), signal: timeout(),
    body: JSON.stringify({
      title: snap.title, ...(contentRestored ? {} : { content: snap.content }), excerpt: snap.excerpt,
      status: restorableStatus === "future" ? "draft" : restorableStatus,
    }),
  });
  if (!patch.ok) throw new Error(`WordPress refused the restore (HTTP ${patch.status}).`);

  if (restorableStatus === "future" && snap.date) {
    const sched = await fetch(api(site, `/posts/${postId}/schedule`), {
      method: "POST", headers: hdr(site), signal: timeout(), body: JSON.stringify({ scheduled_at: snap.date }),
    });
    if (!sched.ok) notes.push("The scheduled time could not be restored, so it was left as a draft.");
  }

  // Every SEO store exactly as it was when the plugin reported them (2.2.2+); otherwise
  // the Yoast / Rank Math fields an older plugin reported.
  const meta: Record<string, unknown> = { excerpt: snap.excerpt, ...(snap.seoStores ? { seo_stores: snap.seoStores } : snap.seo) };
  if (snap.title) meta.title = snap.title;
  if (snap.slug) meta.slug = snap.slug;
  const metaRes = await fetch(api(site, `/posts/${postId}/meta`), { method: "PATCH", headers: hdr(site), signal: timeout(), body: JSON.stringify(meta) });
  if (!metaRes.ok) notes.push("The link and SEO fields could not be restored.");

  if (snap.customRender) {
    const cr = await fetch(api(site, `/posts/${postId}/custom-render`), { method: "POST", headers: hdr(site), signal: timeout(), body: JSON.stringify(snap.customRender) });
    if (!cr.ok) notes.push("The custom page design could not be restored.");
  }
  return notes;
}

// ─── Recording ───

async function insertRow(row: {
  userId: string; sessionId?: string | null; siteId?: string | null; ref?: string | null; kind: ChangeKind; tool: string; label: string;
  title?: string | null; postType?: string | null; before?: unknown; afterHash?: string | null; url?: string | null; revertOf?: string | null;
}): Promise<string> {
  await ensureChangeTable();
  const id = randomUUID();
  const before = row.before == null ? null : JSON.stringify(row.before);
  if (before && Buffer.byteLength(before) > MAX_SNAPSHOT_BYTES) throw new Error("too large to keep in history");
  await prisma.$executeRawUnsafe(
    `INSERT INTO "McpChange" ("id","userId","sessionId","siteId","ref","kind","tool","label","title","postType","before","afterHash","url","revertOf")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14)`,
    id, row.userId, row.sessionId ?? null, row.siteId ?? null, row.ref ?? null, row.kind, row.tool, row.label, row.title ?? null,
    row.postType ?? null, before, row.afterHash ?? null, row.url ?? null, row.revertOf ?? null,
  );
  return id;
}

export type PendingChange =
  | { type: "post"; tool: string; site: SiteRow; postId: number; before: PostSnapshot }
  | { type: "file"; tool: string; before: FileSnapshot };

/** Call right before a tool edits something. Returns null if nothing could be saved (the edit still goes ahead). */
export async function beginChange(tool: string, args: Record<string, unknown>, userId: string, resolveSite: SiteResolver): Promise<PendingChange | null> {
  try {
    if (tool === "update_content_page") {
      const fileId = String(args.fileId || "");
      const file = fileId ? await prisma.generatedFile.findUnique({ where: { id: fileId } }) : null;
      if (!file) return null;
      const owner = await prisma.agentJob.findFirst({ where: { id: file.agentJobId, userId } });
      if (!owner) return null;
      const content = await readStoredText(file.filePath);
      if (content === null) return null;
      return { type: "file", tool, before: { fileId, fileName: file.fileName, content } };
    }
    const postId = Number(args.postId || args.post_id || 0);
    if (!postId) return null;
    const site = await resolveSite();
    if (!site) return null;
    const before = await readSnapshot(site, postId, tool === "update_custom_render");
    if (!before) return null;
    return { type: "post", tool, site, postId, before };
  } catch (error) {
    logger.warn({ tool, error: error instanceof Error ? error.message : error }, "Could not save the state before a change");
    return null;
  }
}

/** Call after the tool succeeded. */
export async function commitChange(pending: PendingChange, ctx: { userId: string; sessionId?: string | null }): Promise<void> {
  try {
    if (pending.type === "file") {
      const file = await prisma.generatedFile.findUnique({ where: { id: pending.before.fileId } });
      const now = (file && (await readStoredText(file.filePath))) ?? "";
      if (now === pending.before.content) return; // nothing actually changed
      await insertRow({
        userId: ctx.userId, sessionId: ctx.sessionId, ref: pending.before.fileId, kind: "content_file", tool: pending.tool,
        label: TOOL_LABEL[pending.tool] ?? pending.tool, title: pending.before.fileName, before: pending.before,
        afterHash: createHash("sha1").update(now).digest("hex"),
      });
      return;
    }
    const after = await readSnapshot(pending.site, pending.postId, pending.tool === "update_custom_render");
    if (after && hashOf(after) === hashOf(pending.before)) return; // nothing actually changed
    await insertRow({
      userId: ctx.userId, sessionId: ctx.sessionId, siteId: pending.site.id, ref: String(pending.postId), kind: "post_update", tool: pending.tool,
      label: TOOL_LABEL[pending.tool] ?? pending.tool, title: pending.before.title, postType: pending.before.postType, before: pending.before,
      afterHash: after ? hashOf(after) : null,
    });
  } catch (error) {
    logger.warn({ tool: pending.tool, error: error instanceof Error ? error.message : error }, "Could not record a change in history");
  }
}

/** A post or page the chat (or the scheduler) created: undo = move it to the trash. */
export async function recordCreated(opts: {
  userId: string; sessionId?: string | null; site: SiteRow; postId: number; tool: string; postType?: string; title?: string; url?: string | null;
}): Promise<void> {
  try {
    const after = await readSnapshot(opts.site, opts.postId, false);
    await insertRow({
      userId: opts.userId, sessionId: opts.sessionId, siteId: opts.site.id, ref: String(opts.postId), kind: "post_create", tool: opts.tool,
      label: TOOL_LABEL[opts.tool] ?? "Created", title: opts.title ?? after?.title ?? null, postType: opts.postType ?? after?.postType ?? "post",
      before: null, afterHash: after ? hashOf(after) : null, url: opts.url ?? null,
    });
  } catch (error) {
    logger.warn({ tool: opts.tool, error: error instanceof Error ? error.message : error }, "Could not record a created post in history");
  }
}

/** True when a tool's text result says it did not work. */
export function looksFailed(result: string): boolean {
  return /^(error|failed|no connected|cannot|update failed|tool error|unknown tool)|\b(error|failed)\b.{0,40}\(http|^.{0,40}(error|failed):/i.test(result.trim().slice(0, 120));
}

// ─── Listing ───

export async function listChanges(userId: string, opts: { sessionId?: string; limit?: number }) {
  await ensureChangeTable();
  const limit = Math.min(200, Math.max(1, opts.limit ?? 60));
  const rows = await prisma.$queryRawUnsafe<Array<Omit<ChangeRow, "before"> & { siteName: string | null }>>(
    `SELECT c."id", c."sessionId", c."siteId", c."ref", c."kind", c."tool", c."label", c."title", c."postType", c."createdAt", c."revertedAt", c."revertedBy", c."revertOf", c."url",
            s."siteName" AS "siteName"
     FROM "McpChange" c LEFT JOIN "WordPressSite" s ON s."id" = c."siteId"
     WHERE c."userId" = $1 ${opts.sessionId ? `AND c."sessionId" = $2` : ""}
     ORDER BY c."createdAt" DESC LIMIT ${limit}`,
    ...(opts.sessionId ? [userId, opts.sessionId] : [userId]),
  );
  return rows.map((r) => ({
    id: r.id, sessionId: r.sessionId, kind: r.kind, tool: r.tool, label: r.label, title: r.title, postType: r.postType,
    siteName: r.siteName, createdAt: r.createdAt, reverted: !!r.revertedAt, revertedAt: r.revertedAt, isUndo: !!r.revertOf, url: r.url,
    canUndo: !r.revertedAt,
  }));
}

// ─── Undo ───

const UNREACHABLE = "Could not reach the WordPress site, so nothing was changed. Try again in a moment.";

export type RevertResult = { ok: boolean; message: string; needsConfirm?: boolean };

export async function revertChange(userId: string, changeId: string, force: boolean): Promise<RevertResult> {
  await ensureChangeTable();
  const rows = await prisma.$queryRawUnsafe<ChangeRow[]>(`SELECT * FROM "McpChange" WHERE "id" = $1 AND "userId" = $2`, changeId, userId);
  const change = rows[0];
  if (!change) return { ok: false, message: "That change was not found." };
  if (change.revertedAt) return { ok: false, message: "This change was already undone." };

  const markReverted = async (byId: string) => {
    await prisma.$executeRawUnsafe(`UPDATE "McpChange" SET "revertedAt" = NOW(), "revertedBy" = $2 WHERE "id" = $1`, change.id, byId);
  };

  // ── Saved content page (markdown file) ──
  if (change.kind === "content_file") {
    const snap = change.before as FileSnapshot | null;
    if (!snap) return { ok: false, message: "No saved copy to restore." };
    const file = await prisma.generatedFile.findUnique({ where: { id: snap.fileId } });
    if (!file) return { ok: false, message: "The saved content file no longer exists." };
    const current = await readStoredText(file.filePath);
    if (current === null) return { ok: false, message: "The saved content file could not be found in storage." };
    if (!force && change.afterHash && createHash("sha1").update(current).digest("hex") !== change.afterHash) {
      return { ok: false, needsConfirm: true, message: "This page was edited again after that change. Undoing will replace those newer edits (they are kept in history, so you can undo this too)." };
    }
    const undoId = await insertRow({
      userId, sessionId: change.sessionId, ref: snap.fileId, kind: "content_file", tool: "undo", label: "Undid a change", title: snap.fileName,
      before: { fileId: snap.fileId, fileName: snap.fileName, content: current }, revertOf: change.id,
      afterHash: createHash("sha1").update(snap.content).digest("hex"),
    });
    const fileSize = await saveFile(file.filePath, snap.content);
    await prisma.generatedFile.update({ where: { id: file.id }, data: { fileSize } });
    await markReverted(undoId);
    return { ok: true, message: `Restored “${snap.fileName}” to how it was before.` };
  }

  // ── WordPress posts and pages ──
  const site = change.siteId ? await prisma.wordPressSite.findFirst({ where: { id: change.siteId, userId } }) : null;
  if (!site || !site.connected) return { ok: false, message: "The WordPress site is not connected any more." };
  const postId = Number(change.ref);
  if (!postId) return { ok: false, message: "This change has no post to restore." };

  let current: PostSnapshot | null;
  try {
    current = await readSnapshot(site, postId, change.kind === "post_update" && (change.before as PostSnapshot | null)?.customRender !== undefined);
  } catch {
    return { ok: false, message: UNREACHABLE };
  }

  if (change.kind === "post_create") {
    // The post was created by the chat: undo moves it to the trash (WordPress can restore it from there).
    if (!current) return { ok: false, message: "The post no longer exists on the site." };
    if (current.status === "trash") { await markReverted("already-trashed"); return { ok: true, message: "It was already in the trash." }; }
    if (!force && change.afterHash && !matchesHash(current, change.afterHash)) {
      return { ok: false, needsConfirm: true, message: "This post was edited after it was created. Undoing moves it to the trash with those edits (you can undo this to bring it back exactly as it is now)." };
    }
    const undoId = await insertRow({
      userId, sessionId: change.sessionId, siteId: site.id, ref: String(postId), kind: "post_trash", tool: "undo", label: "Moved to trash",
      title: current.title, postType: current.postType, before: current, revertOf: change.id,
    });
    let del: Response;
    try {
      del = await fetch(api(site, `/posts/${postId}`), { method: "DELETE", headers: hdr(site), signal: timeout() });
    } catch {
      await prisma.$executeRawUnsafe(`DELETE FROM "McpChange" WHERE "id" = $1`, undoId).catch(() => {});
      return { ok: false, message: UNREACHABLE };
    }
    if (!del.ok) {
      await prisma.$executeRawUnsafe(`DELETE FROM "McpChange" WHERE "id" = $1`, undoId).catch(() => {});
      return { ok: false, message: `WordPress could not move it to the trash (HTTP ${del.status}). Nothing was changed.` };
    }
    await markReverted(undoId);
    return { ok: true, message: `“${current.title}” was moved to the WordPress trash. Nothing was deleted for good.` };
  }

  // post_update and post_trash (undoing an undo) both restore a saved state.
  const snap = change.before as PostSnapshot | null;
  if (!snap) return { ok: false, message: "No saved copy to restore." };
  if (change.kind === "post_trash" && current && current.status !== "trash") {
    return { ok: false, message: "This post is not in the trash any more, so there is nothing to bring back." };
  }
  if (change.kind === "post_update") {
    if (!current) return { ok: false, message: "The post no longer exists on the site (it may be deleted)." };
    if (!force && change.afterHash && !matchesHash(current, change.afterHash)) {
      return { ok: false, needsConfirm: true, message: "This post was edited again after that change (in the chat or in WordPress). Undoing will replace those newer edits. They are kept in history, so you can undo this too." };
    }
  }
  const undoId = await insertRow({
    userId, sessionId: change.sessionId, siteId: site.id, ref: String(postId), kind: "post_update", tool: "undo", label: "Undid a change",
    title: snap.title, postType: snap.postType, before: current ?? snap, revertOf: change.id, afterHash: hashOf(snap),
  });
  try {
    const notes = await writeSnapshot(site, postId, snap);
    const after = await readSnapshot(site, postId, !!snap.customRender);
    const exact = after ? matchesHash(after, hashOf(snap)) || matchesHash(snap, hashOf(after)) : false;
    await markReverted(undoId);
    const extra = notes.length ? ` ${notes.join(" ")}` : !exact ? " Some small details (like the link) may differ slightly from before." : "";
    return { ok: true, message: `Restored “${snap.title}” to how it was before.${extra}` };
  } catch (error) {
    await prisma.$executeRawUnsafe(`DELETE FROM "McpChange" WHERE "id" = $1`, undoId).catch(() => {});
    const message = error instanceof Error ? error.message : "";
    return { ok: false, message: message.startsWith("WordPress refused") ? message : UNREACHABLE };
  }
}
