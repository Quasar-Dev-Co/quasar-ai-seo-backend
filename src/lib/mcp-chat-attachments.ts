import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import sharp from "sharp";

import { env } from "../config/env.js";
import { localPath, openFile, openFolder, saveFile, storeFile } from "./storage.js";

const require = createRequire(import.meta.url);

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_BYTES = MAX_ATTACHMENT_BYTES;
/** How much of a file goes straight into the message it was attached to. */
const MAX_PROMPT_TEXT = 20_000;
/** How much extracted text is kept, so later turns can read the whole file. */
const MAX_STORED_TEXT = 2_000_000;
const MAX_SHEETS = 30;

const ALLOWED_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "webp", "gif",
  "pdf",
  "csv", "tsv", "xls", "xlsx", "ods",
  "doc", "docx", "odt", "rtf", "txt", "md", "json", "html", "htm", "xml",
]);

const TEXT_EXTENSIONS = new Set(["txt", "md", "csv", "tsv", "json", "html", "htm", "xml", "rtf"]);

export type ChatAttachmentKind = "image" | "sheet" | "document" | "pdf" | "file";

export type ChatAttachment = {
  id: string;
  fileName: string;
  mimeType: string;
  kind: ChatAttachmentKind;
  size: number;
  url: string;
  mediaId?: number;
  excerpt?: string;
};

export type SheetInfo = { name: string; rows: number; columns: string[] };

type AttachmentIndex = ChatAttachment & {
  userId: string;
  sessionId: string;
  filePath: string;
  text?: string;
  uploadedAt?: string;
  sheets?: SheetInfo[];
};

type XlsxModule = {
  read: (data: Buffer | string, opts: { type: "buffer" | "string"; FS?: string }) => { SheetNames: string[]; Sheets: Record<string, unknown> };
  utils: {
    sheet_to_csv: (sheet: unknown) => string;
    sheet_to_json: (sheet: unknown, opts: { header: 1; defval: string; raw: false; blankrows: true }) => unknown[][];
    decode_range: (ref: string) => { s: { r: number; c: number } };
  };
};

function rootDir(): string {
  return path.resolve(env.STORAGE_DIR, "mcp-chat");
}

function indexPath(id: string): string {
  return path.join(rootDir(), "_index", `${id}.json`);
}

function kindFor(fileName: string, mimeType: string): ChatAttachmentKind {
  const ext = fileName.split(".").pop()?.toLowerCase() || "";
  if (mimeType.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return "image";
  if (ext === "pdf" || mimeType === "application/pdf") return "pdf";
  if (["csv", "tsv", "xls", "xlsx", "ods"].includes(ext) || mimeType.includes("spreadsheet") || mimeType === "text/csv") return "sheet";
  if (["doc", "docx", "odt", "rtf", "txt", "md", "json", "html", "htm", "xml"].includes(ext) || mimeType.includes("word") || mimeType.startsWith("text/")) return "document";
  return "file";
}

function safeName(fileName: string): string {
  const base = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 80);
  return base || "file";
}

function clip(text: string, max = MAX_STORED_TEXT): string {
  const cleaned = text.replace(/\u0000/g, "").trim();
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max)}\n…[truncated]`;
}

async function extractText(buffer: Buffer, fileName: string, mimeType: string): Promise<string> {
  const ext = fileName.split(".").pop()?.toLowerCase() || "";
  const kind = kindFor(fileName, mimeType);
  if (kind === "image") return "";

  if (TEXT_EXTENSIONS.has(ext) || mimeType.startsWith("text/")) {
    const raw = buffer.toString("utf8");
    return clip(ext === "html" || ext === "htm" ? raw.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") : raw);
  }

  if (ext === "xlsx" || ext === "xls" || ext === "ods") {
    const XLSX = require("xlsx") as XlsxModule;
    const book = XLSX.read(buffer, { type: "buffer" });
    const parts = book.SheetNames.slice(0, MAX_SHEETS).map((name) => {
      const csv = XLSX.utils.sheet_to_csv(book.Sheets[name]);
      return `# ${name}\n${csv}`;
    });
    return clip(parts.join("\n\n"));
  }

  if (ext === "docx") {
    const mammoth = require("mammoth") as { extractRawText: (input: { buffer: Buffer }) => Promise<{ value: string }> };
    const result = await mammoth.extractRawText({ buffer });
    return clip(result.value || "");
  }

  if (ext === "pdf" || mimeType === "application/pdf") {
    const { PDFParse } = require("pdf-parse") as {
      PDFParse: new (options: { data: Uint8Array }) => {
        getText: () => Promise<{ text: string }>;
        destroy: () => Promise<void>;
      };
    };
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText();
      return clip(result.text || "");
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }

  return "";
}

export type ParsedSheet = { name: string; firstRow: number; rows: string[][] };

/**
 * Every row of a sheet file, with the row numbers the user sees in Excel or
 * Google Sheets. CSV/TSV are read as UTF-8 text (reading them as a buffer
 * garbles letters like ø and å).
 */
export function parseSheetFile(buffer: Buffer, fileName: string): ParsedSheet[] {
  const ext = fileName.split(".").pop()?.toLowerCase() || "";
  const XLSX = require("xlsx") as XlsxModule;
  const book = ext === "csv" || ext === "tsv"
    ? XLSX.read(buffer.toString("utf8").replace(/^\uFEFF/, ""), { type: "string", ...(ext === "tsv" ? { FS: "\t" } : {}) })
    : XLSX.read(buffer, { type: "buffer" });
  return book.SheetNames.slice(0, MAX_SHEETS).map((name) => {
    const sheet = book.Sheets[name] as { "!ref"?: string } | undefined;
    if (!sheet?.["!ref"]) return { name, firstRow: 1, rows: [] };
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false, blankrows: true })
      .map((row) => (row as unknown[]).map((cell) => String(cell ?? "")));
    while (rows.length && rows[rows.length - 1].every((cell) => !cell.trim())) rows.pop();
    return { name, firstRow: XLSX.utils.decode_range(sheet["!ref"]).s.r + 1, rows };
  });
}

function sheetInfo(sheets: ParsedSheet[]): SheetInfo[] {
  return sheets.map((sheet) => ({
    name: sheet.name,
    rows: sheet.rows.length,
    columns: (sheet.rows.find((row) => row.some((cell) => cell.trim())) || []).slice(0, 30).map((cell) => cell.trim().slice(0, 60)),
  }));
}

function isSheetFile(fileName: string): boolean {
  return ["csv", "tsv", "xls", "xlsx", "ods"].includes(fileName.split(".").pop()?.toLowerCase() || "");
}

export function publicAttachmentUrl(id: string): string {
  return `${env.APP_URL}/api/keyword-mcp/attachments/${id}`;
}

export async function saveChatAttachment(
  userId: string,
  sessionId: string,
  fileName: string,
  mimeType: string,
  buffer: Buffer,
): Promise<ChatAttachment> {
  const ext = fileName.split(".").pop()?.toLowerCase() || "";
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(`"${path.basename(fileName)}" is not supported. Upload a sheet (CSV, XLSX), document (DOCX, TXT, MD), PDF, or image.`);
  }
  if (!buffer.length) throw new Error(`"${path.basename(fileName)}" is empty.`);
  if (buffer.length > MAX_BYTES) throw new Error(`"${path.basename(fileName)}" is larger than ${MAX_BYTES / 1024 / 1024} MB.`);

  const id = randomUUID();
  const storedName = `${id}-${safeName(fileName)}`;
  const filePath = path.join(rootDir(), userId, sessionId, storedName);
  await saveFile(filePath, buffer);

  let text = "";
  try {
    text = await extractText(buffer, fileName, mimeType);
  } catch {
    text = "";
  }
  const kind = kindFor(fileName, mimeType);
  let sheets: SheetInfo[] | undefined;
  if (isSheetFile(fileName)) {
    try {
      sheets = sheetInfo(parseSheetFile(buffer, fileName));
    } catch {
      sheets = undefined;
    }
  }
  if (!text && kind !== "image") {
    // Tell the model the file arrived but its text could not be read (e.g. a
    // scanned PDF or an old .doc), instead of silently giving it nothing.
    text = ext === "doc"
      ? "[This is an old .doc Word file; its text could not be read. Ask the user to save it as .docx or PDF.]"
      : "[No readable text could be extracted from this file — it may be scanned or image-only.]";
  }

  const attachment: ChatAttachment = {
    id,
    fileName: path.basename(fileName),
    mimeType: mimeType || "application/octet-stream",
    kind,
    size: buffer.length,
    url: publicAttachmentUrl(id),
    excerpt: text ? text.slice(0, 4000) : undefined,
  };

  const index: AttachmentIndex = {
    ...attachment,
    userId,
    sessionId,
    filePath,
    text: text || undefined,
    uploadedAt: new Date().toISOString(),
    sheets,
  };
  await saveFile(indexPath(id), JSON.stringify(index));
  return attachment;
}

/** Bring an upload back from storage if this server's working copy is missing. */
export async function restoreChatAttachment(id: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(id) || !(await openFile(indexPath(id)))) return;
  const stored = readChatAttachment(id);
  if (stored) await openFile(stored.filePath);
}

/** The same for every file of a thread. Call before a turn reads them. */
export async function restoreSessionAttachments(userId: string, sessionId: string): Promise<void> {
  if (!/^[\w-]+$/.test(userId) || !/^[\w-]+$/.test(sessionId)) return;
  const dir = await openFolder(path.join(rootDir(), userId, sessionId));
  if (!fs.existsSync(dir)) return;
  await Promise.all(fs.readdirSync(dir).map((name) => openFile(indexPath(name.slice(0, 36)))));
}

export function readChatAttachment(id: string): AttachmentIndex | null {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const file = indexPath(id);
  if (!fs.existsSync(file)) return null;
  try {
    const stored = JSON.parse(fs.readFileSync(file, "utf8")) as AttachmentIndex;
    // Files uploaded on an earlier server carry that server's path.
    return { ...stored, filePath: localPath(stored.filePath) };
  } catch {
    return null;
  }
}

export function loadOwnedAttachment(userId: string, sessionId: string, id: string): ChatAttachment | null {
  const stored = readChatAttachment(id);
  if (!stored || stored.userId !== userId || stored.sessionId !== sessionId) return null;
  return {
    id: stored.id,
    fileName: stored.fileName,
    mimeType: stored.mimeType,
    kind: stored.kind,
    size: stored.size,
    url: stored.url,
    excerpt: stored.excerpt,
  };
}

export function attachmentText(id: string): string {
  return readChatAttachment(id)?.text || "";
}

/**
 * The part of a file that goes into the message it was attached to. Longer
 * files are cut, with a pointer to read_uploaded_file for the rest.
 */
export function attachmentPromptText(id: string): string {
  const text = attachmentText(id);
  if (text.length <= MAX_PROMPT_TEXT) return text;
  return `${text.slice(0, MAX_PROMPT_TEXT)}\n…[only the first ${MAX_PROMPT_TEXT.toLocaleString("en-US")} of ${text.length.toLocaleString("en-US")} characters are shown here — call read_uploaded_file with file_id "${id}" to read the rest]`;
}

export type ThreadAttachment = AttachmentIndex;

/** Every file uploaded to one chat thread, oldest first. */
export function listSessionAttachments(userId: string, sessionId: string): ThreadAttachment[] {
  if (!/^[\w-]+$/.test(userId) || !/^[\w-]+$/.test(sessionId)) return [];
  const dir = path.join(rootDir(), userId, sessionId);
  if (!fs.existsSync(dir)) return [];
  const found: ThreadAttachment[] = [];
  for (const name of fs.readdirSync(dir)) {
    const stored = readChatAttachment(name.slice(0, 36));
    if (!stored || stored.userId !== userId || stored.sessionId !== sessionId) continue;
    if (!stored.uploadedAt) {
      try {
        stored.uploadedAt = fs.statSync(stored.filePath).mtime.toISOString();
      } catch {
        stored.uploadedAt = new Date(0).toISOString();
      }
    }
    found.push(stored);
  }
  return found.sort((a, b) => String(a.uploadedAt).localeCompare(String(b.uploadedAt)));
}

/** All rows of an uploaded sheet, read again from the original file. */
export function readAttachmentSheets(stored: ThreadAttachment): ParsedSheet[] | null {
  if (!isSheetFile(stored.fileName) || !fs.existsSync(stored.filePath)) return null;
  try {
    return parseSheetFile(fs.readFileSync(stored.filePath), stored.fileName);
  } catch {
    return null;
  }
}

/** Sheet names, row counts and headers; worked out again for files uploaded before this was stored. */
export function attachmentSheetInfo(stored: ThreadAttachment): SheetInfo[] | undefined {
  if (stored.sheets) return stored.sheets;
  const sheets = readAttachmentSheets(stored);
  if (!sheets) return undefined;
  stored.sheets = sheetInfo(sheets);
  try {
    const index = readChatAttachment(stored.id);
    if (index) {
      fs.writeFileSync(indexPath(stored.id), JSON.stringify({ ...index, sheets: stored.sheets }));
      storeFile(indexPath(stored.id)).catch(() => undefined);
    }
  } catch {
    // Only a cache; it is worked out again next time.
  }
  return stored.sheets;
}

/**
 * A small JPEG data URL of an uploaded image, so vision-capable models can
 * actually look at it instead of only seeing its link.
 */
export async function attachmentImageDataUrl(id: string): Promise<string | null> {
  const stored = readChatAttachment(id);
  if (!stored || stored.kind !== "image" || !fs.existsSync(stored.filePath)) return null;
  try {
    const jpeg = await sharp(fs.readFileSync(stored.filePath), { failOn: "none" })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 80 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    return null;
  }
}
