import fs from "node:fs";
import path from "node:path";

import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

import { env } from "../config/env.js";
import { logger } from "../config/logger.js";

/**
 * Every file the backend saves lives in one bucket (AWS_S3_BUCKET). S3_ENDPOINT
 * points it at our own S3-compatible server on the VPS; without it, AWS S3 is used.
 *
 * Images and logos are read and written straight from the bucket. Files that tools
 * need as real files (skills, reports, chat uploads) also keep a working copy under
 * STORAGE_DIR: the bucket has the same path as its key, and a missing working copy
 * is fetched back from the bucket. Losing the server's disk loses nothing.
 */

const ROOT = path.resolve(env.STORAGE_DIR);
const TRANSFERS_AT_ONCE = 8;

let client: S3Client | null = null;

export function storageConfigured(): boolean {
  return Boolean(env.AWS_S3_BUCKET && env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY);
}

function s3(): S3Client {
  if (!storageConfigured()) throw new Error("File storage is not configured on the server.");
  client ??= new S3Client({
    region: env.AWS_REGION,
    endpoint: env.S3_ENDPOINT || undefined,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.AWS_ACCESS_KEY_ID!, secretAccessKey: env.AWS_SECRET_ACCESS_KEY! },
    // S3-compatible servers do not all support AWS's newer default checksums.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return client;
}

const CONTENT_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json",
  ".html": "text/html; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

function contentTypeFor(key: string): string {
  return CONTENT_TYPES[path.extname(key).toLowerCase()] || "application/octet-stream";
}

async function eachLimited<T>(items: T[], work: (item: T) => Promise<unknown>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(TRANSFERS_AT_ONCE, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
    }),
  );
}

// ─── Bucket objects ───

export type StoredObject = { body: Buffer; contentType?: string };

export async function putObject(key: string, body: Buffer, opts: { contentType?: string; cacheControl?: string } = {}): Promise<void> {
  await s3().send(new PutObjectCommand({
    Bucket: env.AWS_S3_BUCKET,
    Key: key,
    Body: body,
    ContentType: opts.contentType || contentTypeFor(key),
    CacheControl: opts.cacheControl,
  }));
}

/** The object, or null when it is not in the bucket. Other problems (server down, wrong key) throw. */
export async function getObject(key: string): Promise<StoredObject | null> {
  try {
    const found = await s3().send(new GetObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: key }));
    if (!found.Body) return null;
    return { body: Buffer.from(await found.Body.transformToByteArray()), contentType: found.ContentType };
  } catch (error) {
    if ((error as { name?: string }).name === "NoSuchKey") return null;
    throw error;
  }
}

/** One page of objects under a prefix, with size and date (External MCP storage tools). */
export async function listObjects(prefix: string, opts: { limit?: number; after?: string } = {}) {
  const page = await s3().send(new ListObjectsV2Command({
    Bucket: env.AWS_S3_BUCKET, Prefix: prefix, MaxKeys: Math.min(opts.limit ?? 200, 1000), StartAfter: opts.after || undefined,
  }));
  return {
    objects: (page.Contents ?? []).filter((item) => item.Key).map((item) => ({ key: item.Key!, size: item.Size ?? 0, modified: item.LastModified ?? null })),
    more: Boolean(page.IsTruncated),
  };
}

export async function deleteObject(key: string): Promise<void> {
  await s3().send(new DeleteObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: key }));
}

/** Remove this server's working copy of a bucket key, so the next read fetches the bucket's version. */
export function dropLocalCopy(key: string): void {
  if (key.split("/").includes("..")) return;
  fs.rmSync(path.join(ROOT, ...key.split("/")), { force: true });
}

async function listKeys(prefix: string): Promise<string[]> {
  const keys: string[] = [];
  let next: string | undefined;
  do {
    const page = await s3().send(new ListObjectsV2Command({ Bucket: env.AWS_S3_BUCKET, Prefix: prefix, ContinuationToken: next }));
    for (const item of page.Contents ?? []) if (item.Key) keys.push(item.Key);
    next = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (next);
  return keys;
}

// ─── Files with a working copy on disk ───

/** Bucket key for a file under STORAGE_DIR. Also understands paths saved by an earlier server. */
export function storageKey(filePath: string): string {
  let key: string | undefined;
  const inside = path.relative(ROOT, path.resolve(filePath));
  if (inside && !inside.startsWith("..") && !path.isAbsolute(inside)) {
    key = inside.replace(/\\/g, "/");
  } else {
    key = /\/storage\/((?:skills|post-skills|outputs|mcp-chat)\/.+)$/.exec(filePath.replace(/\\/g, "/"))?.[1];
  }
  if (!key || key.split("/").includes("..")) throw new Error("This path is outside the file storage.");
  return key;
}

/** Where the working copy of a saved path is on this server. */
export function localPath(filePath: string): string {
  return path.join(ROOT, ...storageKey(filePath).split("/"));
}

function writeLocal(file: string, data: Buffer | string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

function localFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? localFiles(full) : entry.isFile() ? [full] : [];
  });
}

/** Put a file that is already on disk into the bucket. */
export async function storeFile(filePath: string): Promise<void> {
  if (!storageConfigured()) {
    logger.warn({ filePath }, "File storage is not configured; this file is only on the server's disk");
    return;
  }
  await putObject(storageKey(filePath), fs.readFileSync(localPath(filePath)));
}

/** Write a file and store it in the bucket. Returns its size in bytes. */
export async function saveFile(filePath: string, data: Buffer | string): Promise<number> {
  const file = localPath(filePath);
  writeLocal(file, data);
  await storeFile(file);
  return fs.statSync(file).size;
}

/** Put every file of a folder into the bucket. */
export async function storeFolder(dirPath: string): Promise<void> {
  await eachLimited(localFiles(localPath(dirPath)), storeFile);
}

/** Path of the working copy, fetched from the bucket if needed; null when the file does not exist anywhere. */
export async function openFile(filePath: string): Promise<string | null> {
  try {
    const file = localPath(filePath);
    if (fs.existsSync(file)) return file;
    if (!storageConfigured()) return null;
    const stored = await getObject(storageKey(filePath));
    if (!stored) return null;
    writeLocal(file, stored.body);
    return file;
  } catch (error) {
    logger.error({ filePath, error: error instanceof Error ? error.message : error }, "Could not read a file from storage");
    return null;
  }
}

/** Text of a saved file; null when the file does not exist anywhere. */
export async function readStoredText(filePath: string): Promise<string | null> {
  const file = await openFile(filePath);
  return file ? fs.readFileSync(file, "utf8") : null;
}

/** Folders already checked against the bucket since this server started. */
const checkedFolders = new Set<string>();

/** Path of a folder's working copy, with any files missing on disk fetched from the bucket. */
export async function openFolder(dirPath: string): Promise<string> {
  const dir = localPath(dirPath);
  if (!storageConfigured() || (checkedFolders.has(dir) && fs.existsSync(dir))) return dir;
  try {
    const keys = await listKeys(`${storageKey(dirPath)}/`);
    const missing = keys.filter((key) => !key.endsWith("/") && !fs.existsSync(localPath(path.join(ROOT, key))));
    await eachLimited(missing, async (key) => {
      const stored = await getObject(key);
      if (stored) writeLocal(localPath(path.join(ROOT, key)), stored.body);
    });
    checkedFolders.add(dir);
  } catch (error) {
    logger.error({ dirPath, error: error instanceof Error ? error.message : error }, "Could not read a folder from storage");
  }
  return dir;
}

/** Delete a file from disk and from the bucket. */
export async function deleteFile(filePath: string): Promise<void> {
  fs.rmSync(localPath(filePath), { force: true });
  if (storageConfigured()) await s3().send(new DeleteObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: storageKey(filePath) }));
}

/** Delete a folder from disk and from the bucket. */
export async function deleteFolder(dirPath: string): Promise<void> {
  const key = storageKey(dirPath);
  // Only one skill or chat folder at a time, never a whole kind of file such as "skills".
  if (!key.includes("/")) throw new Error("Refusing to delete a top-level storage folder.");
  fs.rmSync(localPath(dirPath), { recursive: true, force: true });
  if (!storageConfigured()) return;
  await eachLimited(await listKeys(`${key}/`), (item) => s3().send(new DeleteObjectCommand({ Bucket: env.AWS_S3_BUCKET, Key: item })));
}
