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
function rootDir() {
    return path.resolve(env.STORAGE_DIR, "mcp-chat");
}
function indexPath(id) {
    return path.join(rootDir(), "_index", `${id}.json`);
}
function kindFor(fileName, mimeType) {
    const ext = fileName.split(".").pop()?.toLowerCase() || "";
    if (mimeType.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext))
        return "image";
    if (ext === "pdf" || mimeType === "application/pdf")
        return "pdf";
    if (["csv", "tsv", "xls", "xlsx", "ods"].includes(ext) || mimeType.includes("spreadsheet") || mimeType === "text/csv")
        return "sheet";
    if (["doc", "docx", "odt", "rtf", "txt", "md", "json", "html", "htm", "xml"].includes(ext) || mimeType.includes("word") || mimeType.startsWith("text/"))
        return "document";
    return "file";
}
function safeName(fileName) {
    const base = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 80);
    return base || "file";
}
function clip(text, max = MAX_TEXT) {
    const cleaned = text.replace(/\u0000/g, "").trim();
    if (cleaned.length <= max)
        return cleaned;
    return `${cleaned.slice(0, max)}\n…[truncated]`;
}
async function extractText(buffer, fileName, mimeType) {
    const ext = fileName.split(".").pop()?.toLowerCase() || "";
    const kind = kindFor(fileName, mimeType);
    if (kind === "image")
        return "";
    if (TEXT_EXTENSIONS.has(ext) || mimeType.startsWith("text/")) {
        const raw = buffer.toString("utf8");
        return clip(ext === "html" || ext === "htm" ? raw.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") : raw);
    }
    if (ext === "xlsx" || ext === "xls" || ext === "ods") {
        const XLSX = require("xlsx");
        const book = XLSX.read(buffer, { type: "buffer" });
        const parts = book.SheetNames.slice(0, 10).map((name) => {
            const csv = XLSX.utils.sheet_to_csv(book.Sheets[name]);
            return `# ${name}\n${csv}`;
        });
        return clip(parts.join("\n\n"));
    }
    if (ext === "docx") {
        const mammoth = require("mammoth");
        const result = await mammoth.extractRawText({ buffer });
        return clip(result.value || "");
    }
    if (ext === "pdf" || mimeType === "application/pdf") {
        const { PDFParse } = require("pdf-parse");
        const parser = new PDFParse({ data: new Uint8Array(buffer) });
        try {
            const result = await parser.getText();
            return clip(result.text || "");
        }
        finally {
            await parser.destroy().catch(() => undefined);
        }
    }
    return "";
}
export function publicAttachmentUrl(id) {
    return `${env.APP_URL}/api/keyword-mcp/attachments/${id}`;
}
export async function saveChatAttachment(userId, sessionId, fileName, mimeType, buffer) {
    const ext = fileName.split(".").pop()?.toLowerCase() || "";
    if (!ALLOWED_EXTENSIONS.has(ext)) {
        throw new Error(`"${path.basename(fileName)}" is not supported. Upload a sheet (CSV, XLSX), document (DOCX, TXT, MD), PDF, or image.`);
    }
    if (!buffer.length)
        throw new Error(`"${path.basename(fileName)}" is empty.`);
    if (buffer.length > MAX_BYTES)
        throw new Error(`"${path.basename(fileName)}" is larger than ${MAX_BYTES / 1024 / 1024} MB.`);
    const id = randomUUID();
    const storedName = `${id}-${safeName(fileName)}`;
    const dir = path.join(rootDir(), userId, sessionId);
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, storedName);
    fs.writeFileSync(filePath, buffer);
    let text = "";
    try {
        text = await extractText(buffer, fileName, mimeType);
    }
    catch {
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
    const attachment = {
        id,
        fileName: path.basename(fileName),
        mimeType: mimeType || "application/octet-stream",
        kind,
        size: buffer.length,
        url: publicAttachmentUrl(id),
        excerpt: text ? text.slice(0, 4000) : undefined,
    };
    const index = { ...attachment, userId, sessionId, filePath, text: text || undefined };
    const indexDir = path.dirname(indexPath(id));
    fs.mkdirSync(indexDir, { recursive: true });
    fs.writeFileSync(indexPath(id), JSON.stringify(index));
    return attachment;
}
export function readChatAttachment(id) {
    if (!/^[0-9a-f-]{36}$/i.test(id))
        return null;
    const file = indexPath(id);
    if (!fs.existsSync(file))
        return null;
    try {
        return JSON.parse(fs.readFileSync(file, "utf8"));
    }
    catch {
        return null;
    }
}
export function loadOwnedAttachment(userId, sessionId, id) {
    const stored = readChatAttachment(id);
    if (!stored || stored.userId !== userId || stored.sessionId !== sessionId)
        return null;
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
export function attachmentText(id) {
    return readChatAttachment(id)?.text || "";
}
/**
 * A small JPEG data URL of an uploaded image, so vision-capable models can
 * actually look at it instead of only seeing its link.
 */
export async function attachmentImageDataUrl(id) {
    const stored = readChatAttachment(id);
    if (!stored || stored.kind !== "image" || !fs.existsSync(stored.filePath))
        return null;
    try {
        const jpeg = await sharp(fs.readFileSync(stored.filePath), { failOn: "none" })
            .rotate()
            .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
            .flatten({ background: "#ffffff" })
            .jpeg({ quality: 80 })
            .toBuffer();
        return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=mcp-chat-attachments.js.map