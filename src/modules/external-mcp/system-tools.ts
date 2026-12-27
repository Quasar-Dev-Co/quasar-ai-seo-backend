import { spawn } from "node:child_process";
import os from "node:os";

import { z } from "zod";

import { prisma } from "../../lib/prisma.js";
import { deleteObject, dropLocalCopy, getObject, listObjects, putObject } from "../../lib/storage.js";
import { tool, type McpTool, type McpToolContext } from "../admin-mcp/mcp-tools.js";

// "Full" tools for the External MCP page: the whole database, the file storage and
// the server this backend runs on. Only connections with full access see them.
// Every change is reported through ctx.track (before, after and how to undo it),
// so the admin can follow and take back what an outside AI app did.

type Tx = Pick<typeof prisma, "$queryRawUnsafe" | "$executeRawUnsafe">;
type Row = Record<string, unknown>;

const qi = (name: string) => `"${name.replace(/"/g, '""')}"`;
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? Number(v) : v)));

/** Rows larger than this many are refused unless allow_many is true. */
const MANY = 100;
const QUERY_ROWS_MAX = 2000;

// ─── Tables ───

type TableInfo = { name: string; columns: Array<{ name: string; type: string; writable: boolean }>; primaryKey: string[] };

async function tableInfo(db: Tx, table: string): Promise<TableInfo> {
  const columns = await db.$queryRawUnsafe<Array<{ name: string; type: string; generated: string; identity: string }>>(
    `SELECT column_name AS name, data_type AS type, is_generated AS generated, COALESCE(identity_generation, '') AS identity
     FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`, table);
  if (columns.length === 0) {
    const names = await db.$queryRawUnsafe<Array<{ name: string }>>(
      `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND lower(table_name) = lower($1)`, table);
    throw new Error(`There is no table "${table}".${names[0] ? ` Did you mean "${names[0].name}"? Table names are case-sensitive.` : " Call db_list_tables."}`);
  }
  const pk = await db.$queryRawUnsafe<Array<{ name: string }>>(
    `SELECT a.attname AS name FROM pg_index i
     JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
     WHERE i.indrelid = format('%I.%I', 'public', $1::text)::regclass AND i.indisprimary
     ORDER BY array_position(i.indkey, a.attnum)`, table);
  return {
    name: table,
    columns: columns.map((c) => ({ name: c.name, type: c.type, writable: c.generated !== "ALWAYS" && c.identity !== "ALWAYS" })),
    primaryKey: pk.map((p) => p.name),
  };
}

function checkColumns(info: TableInfo, names: string[], what: string): void {
  const known = new Set(info.columns.map((c) => c.name));
  const unknown = names.filter((n) => !known.has(n));
  if (unknown.length) throw new Error(`${what}: no column ${unknown.map((n) => `"${n}"`).join(", ")} in "${info.name}". Columns: ${[...known].join(", ")}.`);
}

/** WHERE for alias t, from equal-to values (w = the values as a typed row) and/or a raw condition. */
function whereClause(info: TableInfo, where: Row | undefined, whereSql: string | undefined): string {
  const keys = Object.keys(where ?? {});
  checkColumns(info, keys, "where");
  const parts = keys.map((k) => `t.${qi(k)} IS NOT DISTINCT FROM w.${qi(k)}`);
  if (whereSql?.trim()) parts.push(`(${whereSql})`);
  if (parts.length === 0) throw new Error('Give "where" (column values) or "where_sql". To change every row on purpose, use where_sql: "true".');
  return parts.join(" AND ");
}

const pkWhere = (info: TableInfo) => info.primaryKey.map((k) => `t.${qi(k)} = s.${qi(k)}`).join(" AND ");
const stable = (value: unknown): string => JSON.stringify(value, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));

async function currentRows(db: Tx, info: TableInfo, keysOf: Row[]): Promise<Row[]> {
  if (!info.primaryKey.length || !keysOf.length) return [];
  const rows = await db.$queryRawUnsafe<Array<{ row: Row }>>(
    `SELECT to_jsonb(t.*) AS row FROM ${qi(info.name)} t, jsonb_populate_recordset(null::${qi(info.name)}, $1::jsonb) s WHERE ${pkWhere(info)}`,
    JSON.stringify(keysOf));
  return rows.map((r) => r.row);
}

async function insertRows(db: Tx, info: TableInfo, rows: Row[], columns: string[]): Promise<Row[]> {
  const cols = columns.map(qi).join(", ");
  const inserted = await db.$queryRawUnsafe<Array<{ row: Row }>>(
    `INSERT INTO ${qi(info.name)} AS t (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(null::${qi(info.name)}, $1::jsonb) RETURNING to_jsonb(t.*) AS row`,
    JSON.stringify(rows));
  return inserted.map((r) => r.row);
}

const undoNote = (info: TableInfo) => (info.primaryKey.length ? undefined : `"${info.name}" has no primary key, so this cannot be undone from the tracker.`);

// ─── Undo (also used by the tracker's Undo button) ───

export type UndoResult = { summary: string; before: unknown; after: unknown };

export class UndoConflict extends Error {}

/** Takes a tracked change back. Refuses (UndoConflict) when the data changed since, unless force. */
export async function runUndo(undo: Record<string, unknown>, force: boolean): Promise<UndoResult> {
  if (undo.type === "db") return undoDatabase(undo as DbStep & { also?: DbStep[] }, force);
  if (undo.type === "storage") return undoStorage(undo as { key: string; op: "write" | "delete"; backup: string | null }, force);
  throw new Error("This change cannot be undone.");
}

type DbStep = { table: string; op: "insert" | "update" | "delete"; before: Row[]; after: Row[] };

/** "also" holds rows of other tables that changed in the same call: all are taken back, or none. */
async function undoDatabase({ also = [], ...first }: DbStep & { also?: DbStep[] }, force: boolean): Promise<UndoResult> {
  return prisma.$transaction(async (tx) => {
    const done = [];
    for (const step of [first, ...also]) done.push(await undoRows(tx, step, force));
    return { summary: done.map((d) => d.summary).join("; "), before: done.flatMap((d) => d.before), after: done.flatMap((d) => d.after) };
  }, { timeout: 60_000 });
}

async function undoRows(tx: Tx, u: DbStep, force: boolean): Promise<{ summary: string; before: Row[]; after: Row[] }> {
  const info = await tableInfo(tx, u.table);
  if (!info.primaryKey.length) throw new Error(`"${u.table}" has no primary key; this cannot be undone.`);
  const expected = u.op === "delete" ? [] : u.after;
  const now = await currentRows(tx, info, u.op === "delete" ? u.before : u.after);
  if (!force) {
    const same = u.op === "delete" ? now.length === 0 : now.length === expected.length && now.every((r) => expected.some((e) => stable(e) === stable(r)));
    if (!same) throw new UndoConflict(`The ${u.op === "delete" ? "deleted rows exist again" : "rows changed again since"}. Undo anyway to overwrite them with the old values.`);
  }
  const writable = info.columns.filter((c) => c.writable).map((c) => c.name);
  if (u.op === "insert") {
    const removed = await tx.$queryRawUnsafe<Array<{ row: Row }>>(
      `DELETE FROM ${qi(info.name)} AS t USING jsonb_populate_recordset(null::${qi(info.name)}, $1::jsonb) s WHERE ${pkWhere(info)} RETURNING to_jsonb(t.*) AS row`,
      JSON.stringify(u.after));
    return { summary: `Removed the ${removed.length} added row(s) from ${info.name}`, before: removed.map((r) => r.row), after: [] };
  }
  if (u.op === "update") {
    const restored = await tx.$queryRawUnsafe<Array<{ row: Row }>>(
      `UPDATE ${qi(info.name)} AS t SET (${writable.map(qi).join(", ")}) = ROW(${writable.map((c) => `s.${qi(c)}`).join(", ")})
       FROM jsonb_populate_recordset(null::${qi(info.name)}, $1::jsonb) s WHERE ${pkWhere(info)} RETURNING to_jsonb(t.*) AS row`,
      JSON.stringify(u.before));
    return { summary: `Put back the old values of ${restored.length} row(s) in ${info.name}`, before: now, after: restored.map((r) => r.row) };
  }
  if (force && now.length) {
    await tx.$executeRawUnsafe(
      `DELETE FROM ${qi(info.name)} AS t USING jsonb_populate_recordset(null::${qi(info.name)}, $1::jsonb) s WHERE ${pkWhere(info)}`,
      JSON.stringify(u.before));
  }
  const back = await insertRows(tx, info, u.before, writable);
  return { summary: `Put back ${back.length} deleted row(s) in ${info.name}`, before: [], after: back };
}

const TRASH = "_mcp-trash/";

async function undoStorage(u: { key: string; op: "write" | "delete"; backup: string | null }, _force: boolean): Promise<UndoResult> {
  if (u.backup) {
    const old = await getObject(u.backup);
    if (!old) throw new Error("The saved copy of the old file is gone, so this cannot be undone.");
    await putObject(u.key, old.body, { contentType: old.contentType });
    dropLocalCopy(u.key);
    return { summary: `Put back the old ${u.key}`, before: null, after: { key: u.key, size: old.body.length } };
  }
  await deleteObject(u.key);
  dropLocalCopy(u.key);
  return { summary: `Removed the new file ${u.key}`, before: { key: u.key }, after: null };
}

// ─── Database tools ───

const tableArg = z.string().trim().min(1).describe('Exact table name from db_list_tables, for example "User" (case-sensitive).');
const rowObject = z.record(z.string(), z.unknown());

const dbTools: McpTool[] = [
  tool({
    name: "db_list_tables",
    title: "List database tables",
    description: "Every table in the Quasar database (PostgreSQL), with its approximate row count and number of columns. Start here before any db_ tool.",
    input: z.object({}),
    access: "full",
    readOnly: true,
    run: async () => {
      const rows = await prisma.$queryRawUnsafe<Array<{ name: string; rows: number; columns: bigint }>>(
        `SELECT c.relname AS name, GREATEST(c.reltuples, 0)::bigint::int AS rows,
                (SELECT COUNT(*) FROM information_schema.columns k WHERE k.table_schema = 'public' AND k.table_name = c.relname) AS columns
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY c.relname`);
      return { tables: plain(rows), note: "Row counts are estimates. Use db_query with COUNT(*) for an exact number." };
    },
  }),
  tool({
    name: "db_describe_table",
    title: "Describe a table",
    description: "Columns (type, nullable, default), primary key, foreign keys and indexes of one table.",
    input: z.object({ table: tableArg }),
    access: "full",
    readOnly: true,
    run: async ({ table }) => {
      const info = await tableInfo(prisma, table);
      const columns = await prisma.$queryRawUnsafe(
        `SELECT column_name AS name, data_type AS type, udt_name AS "udt", is_nullable = 'YES' AS nullable, column_default AS "default"
         FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`, table);
      const foreignKeys = await prisma.$queryRawUnsafe(
        `SELECT conname AS name, pg_get_constraintdef(oid) AS definition FROM pg_constraint
         WHERE conrelid = format('%I.%I', 'public', $1::text)::regclass AND contype = 'f'`, table);
      const indexes = await prisma.$queryRawUnsafe(`SELECT indexname AS name, indexdef AS definition FROM pg_indexes WHERE schemaname = 'public' AND tablename = $1`, table);
      return plain({ table, primaryKey: info.primaryKey, columns, foreignKeys, indexes });
    },
  }),
  tool({
    name: "db_query",
    title: "Read from the database (SQL)",
    description:
      "Run one read-only SQL statement (SELECT, WITH … SELECT, EXPLAIN) and get the rows. It runs in a read-only transaction, so it can never change data. " +
      'Quote table and column names: SELECT "id", "email" FROM "User" LIMIT 10. Use $1, $2… with "params" for values.',
    input: z.object({
      sql: z.string().trim().min(1),
      params: z.array(z.unknown()).max(50).optional(),
      max_rows: z.number().int().min(1).max(QUERY_ROWS_MAX).default(200),
    }),
    access: "full",
    readOnly: true,
    run: async ({ sql, params, max_rows }) =>
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET TRANSACTION READ ONLY`);
        await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = '30s'`);
        const rows = await tx.$queryRawUnsafe<Row[]>(sql, ...(params ?? []));
        return plain({ rowCount: rows.length, rows: rows.slice(0, max_rows), truncated: rows.length > max_rows ? `Showing ${max_rows} of ${rows.length} rows; add LIMIT/OFFSET or raise max_rows.` : undefined });
      }, { timeout: 40_000 }),
  }),
  tool({
    name: "db_insert",
    title: "Add rows",
    description: "Add one or more rows to a table. Columns you leave out get NULL if any row sets them, else their default. Returns the new rows. Can be undone in the tracker.",
    input: z.object({ table: tableArg, rows: z.array(rowObject).min(1).max(500) }),
    access: "full",
    run: async ({ table, rows }, ctx) =>
      prisma.$transaction(async (tx) => {
        const info = await tableInfo(tx, table);
        const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
        checkColumns(info, columns, "rows");
        const added = await insertRows(tx, info, rows, columns);
        ctx.track?.({
          target: `table ${info.name}`,
          summary: `Added ${added.length} row(s) to ${info.name}`,
          before: [],
          after: added,
          undo: info.primaryKey.length ? { type: "db", table: info.name, op: "insert", before: [], after: added } : undefined,
        });
        return plain({ added: added.length, rows: added.slice(0, 50), note: undoNote(info) });
      }, { timeout: 60_000 }),
  }),
  tool({
    name: "db_update",
    title: "Change rows",
    description:
      'Change rows in a table: "where" picks rows by equal column values (for example {"id": "…"}), "where_sql" adds any condition on alias t ' +
      `(for example t."createdAt" < now() - interval '30 days'), "set" gives the new values. More than ${MANY} rows needs allow_many: true. ` +
      "Returns the rows before and after. Can be undone in the tracker.",
    input: z.object({
      table: tableArg,
      where: rowObject.optional(),
      where_sql: z.string().max(2000).optional(),
      set: rowObject.refine((s) => Object.keys(s).length > 0, "Give at least one column to change."),
      allow_many: z.boolean().default(false),
    }),
    access: "full",
    run: async ({ table, where, where_sql, set, allow_many }, ctx) =>
      prisma.$transaction(async (tx) => {
        const info = await tableInfo(tx, table);
        const cond = whereClause(info, where, where_sql);
        const cols = Object.keys(set);
        checkColumns(info, cols, "set");
        const w = JSON.stringify(where ?? {});
        const before = (await tx.$queryRawUnsafe<Array<{ row: Row }>>(
          `SELECT to_jsonb(t.*) AS row FROM ${qi(info.name)} t, jsonb_populate_record(null::${qi(info.name)}, $1::jsonb) w WHERE ${cond} FOR UPDATE OF t`, w)).map((r) => r.row);
        if (before.length === 0) return { changed: 0, message: "No rows matched, so nothing was changed." };
        if (before.length > MANY && !allow_many) throw new Error(`${before.length} rows match. Nothing was changed. Send allow_many: true if all of them should change.`);
        const after = (await tx.$queryRawUnsafe<Array<{ row: Row }>>(
          `UPDATE ${qi(info.name)} AS t SET (${cols.map(qi).join(", ")}) = ROW(${cols.map((c) => `v.${qi(c)}`).join(", ")})
           FROM jsonb_populate_record(null::${qi(info.name)}, $1::jsonb) w, jsonb_populate_record(null::${qi(info.name)}, $2::jsonb) v
           WHERE ${cond} RETURNING to_jsonb(t.*) AS row`, w, JSON.stringify(set))).map((r) => r.row);
        ctx.track?.({
          target: `table ${info.name}`,
          summary: `Changed ${cols.join(", ")} in ${after.length} row(s) of ${info.name}`,
          before,
          after,
          undo: info.primaryKey.length ? { type: "db", table: info.name, op: "update", before, after } : undefined,
        });
        return plain({ changed: after.length, before: before.slice(0, 20), after: after.slice(0, 20), note: undoNote(info) });
      }, { timeout: 60_000 }),
  }),
  tool({
    name: "db_delete",
    title: "Delete rows",
    description:
      `Delete rows picked by "where" (equal column values) and/or "where_sql" (condition on alias t). More than ${MANY} rows needs allow_many: true. ` +
      "Ask the user before deleting. The deleted rows are kept in the tracker and can be put back with Undo.",
    input: z.object({ table: tableArg, where: rowObject.optional(), where_sql: z.string().max(2000).optional(), allow_many: z.boolean().default(false) }),
    access: "full",
    destructive: true,
    run: async ({ table, where, where_sql, allow_many }, ctx) =>
      prisma.$transaction(async (tx) => {
        const info = await tableInfo(tx, table);
        const cond = whereClause(info, where, where_sql);
        const w = JSON.stringify(where ?? {});
        const count = await tx.$queryRawUnsafe<Array<{ n: bigint }>>(
          `SELECT COUNT(*) AS n FROM ${qi(info.name)} t, jsonb_populate_record(null::${qi(info.name)}, $1::jsonb) w WHERE ${cond}`, w);
        const n = Number(count[0]?.n ?? 0);
        if (n === 0) return { deleted: 0, message: "No rows matched, so nothing was deleted." };
        if (n > MANY && !allow_many) throw new Error(`${n} rows match. Nothing was deleted. Send allow_many: true if all of them should go.`);
        const removed = (await tx.$queryRawUnsafe<Array<{ row: Row }>>(
          `DELETE FROM ${qi(info.name)} AS t USING jsonb_populate_record(null::${qi(info.name)}, $1::jsonb) w WHERE ${cond} RETURNING to_jsonb(t.*) AS row`, w)).map((r) => r.row);
        ctx.track?.({
          target: `table ${info.name}`,
          summary: `Deleted ${removed.length} row(s) from ${info.name}`,
          before: removed,
          after: [],
          undo: info.primaryKey.length ? { type: "db", table: info.name, op: "delete", before: removed, after: [] } : undefined,
        });
        return plain({ deleted: removed.length, rows: removed.slice(0, 20), note: undoNote(info) });
      }, { timeout: 60_000 }),
  }),
  tool({
    name: "db_execute_sql",
    title: "Run any SQL",
    description:
      "Run one SQL statement that changes the database: complex UPDATE/DELETE, CREATE/ALTER/DROP TABLE, indexes and so on. " +
      "It is recorded in the tracker but cannot be undone there, so prefer db_insert, db_update and db_delete when they can do the job. Ask the user before dropping or truncating anything.",
    input: z.object({ sql: z.string().trim().min(1), params: z.array(z.unknown()).max(50).optional() }),
    access: "full",
    destructive: true,
    run: async ({ sql, params }, ctx) =>
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = '120s'`);
        const returning = /\breturning\b/i.test(sql) || /^\s*(select|with)\b/i.test(sql);
        const result = returning ? await tx.$queryRawUnsafe<Row[]>(sql, ...(params ?? [])) : await tx.$executeRawUnsafe(sql, ...(params ?? []));
        const count = Array.isArray(result) ? result.length : result;
        ctx.track?.({
          target: "database",
          summary: `Ran SQL: ${sql.replace(/\s+/g, " ").slice(0, 160)}${sql.length > 160 ? "…" : ""} (${count} row(s))`,
          after: Array.isArray(result) ? plain(result.slice(0, 50)) : { rowsAffected: count },
        });
        return plain(Array.isArray(result) ? { rowCount: result.length, rows: result.slice(0, 200) } : { rowsAffected: result });
      }, { timeout: 130_000 }),
  }),
];

// ─── Storage tools ───

const keyArg = z.string().trim().min(1).max(1024).refine((k) => !k.split("/").includes(".."), "A file key cannot contain '..'.").describe("Object key in the bucket, for example skills/abc/SKILL.md.");

async function backup(key: string): Promise<string | null> {
  const old = await getObject(key);
  if (!old) return null;
  const copy = `${TRASH}${new Date().toISOString().replace(/[:.]/g, "-")}/${key}`;
  await putObject(copy, old.body, { contentType: old.contentType });
  return copy;
}

const storageTools: McpTool[] = [
  tool({
    name: "storage_list",
    title: "List stored files",
    description: "Files in Quasar's file storage (the bucket on the VPS) under a prefix, for example \"skills/\" or \"images/\". Empty prefix lists from the top. Use \"after\" with the last key to page.",
    input: z.object({ prefix: z.string().max(1024).default(""), limit: z.number().int().min(1).max(1000).default(200), after: z.string().optional() }),
    access: "full",
    readOnly: true,
    run: async ({ prefix, limit, after }) => listObjects(prefix, { limit, after }),
  }),
  tool({
    name: "storage_read",
    title: "Read a stored file",
    description: "One file from the storage. Text files come back as text; other files as base64 (up to 5 MB).",
    input: z.object({ key: keyArg, as: z.enum(["auto", "text", "base64"]).default("auto") }),
    access: "full",
    readOnly: true,
    run: async ({ key, as }) => {
      const file = await getObject(key);
      if (!file) throw new Error(`There is no file "${key}". Use storage_list to find it.`);
      if (file.body.length > 5 * 1024 * 1024) return { key, size: file.body.length, contentType: file.contentType, message: "Larger than 5 MB; not returned." };
      const isText = as === "text" || (as === "auto" && /^(text\/|application\/(json|xml|javascript)|image\/svg)/.test(file.contentType ?? ""));
      return isText ? { key, size: file.body.length, contentType: file.contentType, text: file.body.toString("utf8") } : { key, size: file.body.length, contentType: file.contentType, base64: file.body.toString("base64") };
    },
  }),
  tool({
    name: "storage_write",
    title: "Save a file",
    description: "Create or replace a file in the storage, from text or base64. A replaced file is kept, so the change can be undone in the tracker.",
    input: z.object({ key: keyArg, text: z.string().optional(), base64: z.string().optional(), content_type: z.string().max(200).optional() })
      .refine((v) => (v.text === undefined) !== (v.base64 === undefined), "Give either text or base64."),
    access: "full",
    run: async ({ key, text, base64, content_type }, ctx) => {
      if (key.startsWith(TRASH)) throw new Error("The _mcp-trash/ folder keeps copies for undo; write somewhere else.");
      const body = text !== undefined ? Buffer.from(text, "utf8") : Buffer.from(base64!, "base64");
      const saved = await backup(key);
      await putObject(key, body, { contentType: content_type });
      dropLocalCopy(key);
      ctx.track?.({
        target: `file ${key}`,
        summary: `${saved ? "Replaced" : "Created"} ${key} (${body.length.toLocaleString("en")} bytes)`,
        before: saved ? { key, keptAs: saved } : null,
        after: { key, size: body.length },
        undo: { type: "storage", key, op: "write", backup: saved },
      });
      return { key, size: body.length, replaced: Boolean(saved) };
    },
  }),
  tool({
    name: "storage_delete",
    title: "Delete a stored file",
    description: "Delete one file from the storage. Ask the user first. A copy is kept, so Undo in the tracker puts it back.",
    input: z.object({ key: keyArg }),
    access: "full",
    destructive: true,
    run: async ({ key }, ctx) => {
      const saved = await backup(key);
      if (!saved) throw new Error(`There is no file "${key}".`);
      await deleteObject(key);
      dropLocalCopy(key);
      ctx.track?.({ target: `file ${key}`, summary: `Deleted ${key}`, before: { key, keptAs: saved }, after: null, undo: { type: "storage", key, op: "delete", backup: saved } });
      return { deleted: key };
    },
  }),
];

// ─── Server tools ───

const OUTPUT_MAX = 100_000;

function runShell(command: string, opts: { cwd?: string; timeoutSeconds: number }): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn("bash", ["-lc", command], { cwd: opts.cwd || os.homedir(), env: process.env });
    let stdout = "", stderr = "", timedOut = false;
    const keep = (current: string, chunk: Buffer) => (current.length < OUTPUT_MAX ? current + chunk.toString("utf8") : current);
    child.stdout.on("data", (c: Buffer) => { stdout = keep(stdout, c); });
    child.stderr.on("data", (c: Buffer) => { stderr = keep(stderr, c); });
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, opts.timeoutSeconds * 1000);
    child.on("error", (error) => { clearTimeout(timer); resolve({ exitCode: null, stdout, stderr: stderr + error.message, timedOut }); });
    child.on("close", (code) => {
      clearTimeout(timer);
      const cut = (s: string) => (s.length > OUTPUT_MAX ? `${s.slice(0, OUTPUT_MAX)}\n[output cut at ${OUTPUT_MAX} characters]` : s);
      resolve({ exitCode: code, stdout: cut(stdout), stderr: cut(stderr), timedOut });
    });
  });
}

const serverTools: McpTool[] = [
  tool({
    name: "server_status",
    title: "Server status",
    description: "The VPS this backend runs on: uptime, load, memory, disk, the user the backend runs as, and the pm2 processes with their state, memory and restarts.",
    input: z.object({}),
    access: "full",
    readOnly: true,
    run: async () => {
      const disk = await runShell("df -h / /srv 2>/dev/null | sort -u", { timeoutSeconds: 10 });
      const pm2 = await runShell("pm2 jlist 2>/dev/null", { timeoutSeconds: 15 });
      let processes: unknown = pm2.stdout.trim() || pm2.stderr.trim();
      try {
        processes = (JSON.parse(pm2.stdout) as Array<{ name: string; pm2_env: { status: string; restart_time: number; pm_uptime: number }; monit: { memory: number; cpu: number } }>)
          .map((p) => ({ name: p.name, status: p.pm2_env.status, restarts: p.pm2_env.restart_time, since: new Date(p.pm2_env.pm_uptime).toISOString(), memoryMb: Math.round(p.monit.memory / 1048576), cpu: p.monit.cpu }));
      } catch { /* not JSON: keep the text */ }
      return {
        host: os.hostname(), runsAs: os.userInfo().username, uptimeHours: Math.round(os.uptime() / 360) / 10, load: os.loadavg(),
        memory: { totalMb: Math.round(os.totalmem() / 1048576), freeMb: Math.round(os.freemem() / 1048576) },
        disk: disk.stdout.trim(), node: process.version, processes,
      };
    },
  }),
  tool({
    name: "server_logs",
    title: "Backend logs",
    description: "The latest lines of the backend's pm2 logs (output and errors).",
    input: z.object({ lines: z.number().int().min(1).max(2000).default(200), process: z.string().regex(/^[\w.-]+$/).default("quasar-ai-seo") }),
    access: "full",
    readOnly: true,
    run: async ({ lines, process: name }) => runShell(`pm2 logs ${name} --nostream --raw --lines ${lines} 2>&1`, { timeoutSeconds: 20 }),
  }),
  tool({
    name: "server_run_command",
    title: "Run a command on the server",
    description:
      "Run a shell command (bash) on the VPS, as the user the backend runs as. Returns exit code, output and errors. Recorded in the tracker; it cannot be undone, so ask the user " +
      "before anything that deletes, restarts or installs. Restarting the backend (pm2 restart quasar-ai-seo) ends this call.",
    input: z.object({ command: z.string().trim().min(1).max(10_000), cwd: z.string().max(500).optional(), timeout_seconds: z.number().int().min(1).max(300).default(60) }),
    access: "full",
    destructive: true,
    run: async ({ command, cwd, timeout_seconds }, ctx) => {
      const result = await runShell(command, { cwd, timeoutSeconds: timeout_seconds });
      ctx.track?.({
        target: "server",
        summary: `Ran: ${command.replace(/\s+/g, " ").slice(0, 160)}${command.length > 160 ? "…" : ""} (exit ${result.timedOut ? "timeout" : result.exitCode})`,
        after: { exitCode: result.exitCode, timedOut: result.timedOut, stdout: result.stdout.slice(-4000), stderr: result.stderr.slice(-4000) },
      });
      return result;
    },
  }),
];

export const SYSTEM_TOOLS: McpTool[] = [...dbTools, ...storageTools, ...serverTools];

export type { McpToolContext };
