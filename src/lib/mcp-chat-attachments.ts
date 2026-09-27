import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import sharp from "sharp";

import { env } from "../config/env.js";

const require = createRequire(import.meta.url);

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_BYTES = MAX_ATTACHMENT_BYTES;
const MAX_TEXT = 20_000;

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

type AttachmentIndex = ChatAttachment & {
  userId: string;
  sessionId: string;
  filePath: string;
  text?: string;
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

function clip(text: string, max = MAX_TEXT): string {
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
    const XLSX = require("xlsx") as {
      read: (data: Buffer, opts: { type: "buffer" }) => { SheetNames: string[]; Sheets: Record<string, unknown> };
      utils: { sheet_to_csv: (sheet: unknown) => string };
    };
    const book = XLSX.read(buffer, { type: "buffer" });
    const parts = book.SheetNames.slice(0, 10).map((name) => {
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
  const dir = path.join(rootDir(), userId, sessionId);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, storedName);
  fs.writeFileSync(filePath, buffer);

  let text = "";
  try {
    text = await extractText(buffer, fileName, mimeType);
  } catch {
    text = "";
  }
  const kind = kindFor(fileName, mimeType);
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

  const index: AttachmentIndex = { ...attachment, userId, sessionId, filePath, text: text || undefined };
  const indexDir = path.dirname(indexPath(id));
  fs.mkdirSync(indexDir, { recursive: true });
  fs.writeFileSync(indexPath(id), JSON.stringify(index));
  return attachment;
}

export function readChatAttachment(id: string): AttachmentIndex | null {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const file = indexPath(id);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as AttachmentIndex;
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
