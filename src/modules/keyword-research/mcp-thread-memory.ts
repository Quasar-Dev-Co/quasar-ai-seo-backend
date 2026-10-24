import { randomUUID } from "node:crypto";
import fs from "node:fs";

import { prisma } from "../../lib/prisma.js";
import {
  attachmentSheetInfo,
  listSessionAttachments,
  readAttachmentSheets,
  type ThreadAttachment,
} from "../../lib/mcp-chat-attachments.js";

/**
 * MCP Chat thread memory: files uploaded to a thread can be read again, in
 * full, on any later turn; notes the agent pins stay in every turn; and long
 * threads keep a digest of older messages instead of dropping them.
 */

const MAX_NOTES = 50;
const MAX_NOTE_CHARS = 600;
const MAX_RESULT_CHARS = 26_000;
const DEFAULT_ROWS = 200;
const MAX_ROWS = 500;
const DEFAULT_TEXT_CHARS = 15_000;

/** Recent messages are sent in full up to this many characters. */
const RECENT_CHAR_BUDGET = 160_000;
const RECENT_MAX_MESSAGES = 80;
/** Older messages are summarised in the system prompt up to this many characters. */
const DIGEST_CHAR_BUDGET = 24_000;
/** Tool results kept in the saved history (the UI shows a one-line preview). */
export const HISTORY_TOOL_RESULT_CHARS = 2_000;
/** File preview kept with the message a file was attached to. */
const HISTORY_PREVIEW_CHARS = 1_500;

export type ThreadNote = { id: string; note: string; at: string };

type HistoryAttachment = {
  id: string;
  fileName: string;
  kind: string;
  url: string;
  mediaId?: number;
  excerpt?: string;
};

type HistoryMessage = {
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  timestamp?: number;
  toolCalls?: Array<{ name: string; args: Record<string, unknown>; result?: string }>;
  attachments?: HistoryAttachment[];
};

// ─── Tools ───

export const THREAD_MEMORY_TOOLS = [
  {
    type: "function",
    function: {
      name: "read_uploaded_file",
      description: "Read a file the user uploaded to this chat thread — on this turn or any earlier turn — exactly as it is. Sheets (CSV, XLSX, XLS, ODS, TSV) come back as rows with their real spreadsheet row numbers; documents and PDFs as text. Use it whenever the user refers to an uploaded sheet or file ('the sheet', 'that file', 'the next rows', 'row 12'), before working from it. Never rely on memory or a preview of the file. Call it with no file to list the thread's files.",
      parameters: {
        type: "object",
        properties: {
          file_id: { type: "string", description: "The file's id from the FILES UPLOADED IN THIS THREAD list" },
          file_name: { type: "string", description: "Or the file's name (the latest upload with that name is used)" },
          sheet: { type: "string", description: "Sheet (tab) name or 1-based number. Default: the first sheet" },
          start_row: { type: "integer", description: "Spreadsheet row number to start from (row 1 is usually the header). Default: the first row" },
          max_rows: { type: "integer", description: `How many rows to return (default ${DEFAULT_ROWS}, max ${MAX_ROWS})` },
          columns: { type: "array", items: { type: "string" }, description: "Only these columns (header names or letters like A, C). Default: all" },
          search: { type: "string", description: "Only rows (sheets) or passages (documents) containing this text, case-insensitive" },
          offset: { type: "integer", description: "Documents: character position to start from (default 0)" },
          length: { type: "integer", description: `Documents: how many characters to return (default ${DEFAULT_TEXT_CHARS}, max 25000)` },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "remember",
      description: "Pin a short note to this chat thread's memory. Pinned notes are shown to you on every later turn, even after the messages they came from scroll out of view. Save decisions, user preferences for this thread, and progress through multi-step work (e.g. 'keywords.xlsx Sheet1: posts written for rows 2–11; next start_row=12'). Update progress notes by removing the old one. Use action 'list' to see the notes.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["add", "remove", "clear", "list"], description: "Default: add" },
          note: { type: "string", description: `With add: the note (max ${MAX_NOTE_CHARS} characters)` },
          id: { type: "string", description: "With remove: the note's id" },
          replace_id: { type: "string", description: "With add: remove this note id at the same time (to update a note)" },
        },
      },
    },
  },
] as const;

export const THREAD_MEMORY_TOOL_NAMES = new Set<string>(THREAD_MEMORY_TOOLS.map((t) => t.function.name));

// ─── Notes ───

export function readThreadNotes(lastReport: unknown): ThreadNote[] {
  const raw = (lastReport as { _memory?: unknown } | null)?._memory;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const note = item as Partial<ThreadNote>;
    return note && typeof note.note === "string" && typeof note.id === "string"
      ? [{ id: note.id, note: note.note, at: String(note.at || "") }]
      : [];
  });
}

async function saveThreadNotes(sessionId: string, notes: ThreadNote[]): Promise<void> {
  const latest = await prisma.keywordChatSession.findUnique({ where: { id: sessionId }, select: { lastReport: true } });
  const report = (latest?.lastReport as Record<string, unknown>) || {};
  await prisma.keywordChatSession.update({
    where: { id: sessionId },
    data: { lastReport: { ...report, _memory: notes } as never },
  });
}

async function executeRemember(args: Record<string, unknown>, sessionId: string): Promise<string> {
  const latest = await prisma.keywordChatSession.findUnique({ where: { id: sessionId }, select: { lastReport: true } });
  let notes = readThreadNotes(latest?.lastReport);
  const action = String(args.action || "add");
  const list = (items: ThreadNote[]) => items.length
    ? items.map((n) => `- [${n.id}] ${n.note}`).join("\n")
    : "(no pinned notes)";

  if (action === "list") return `Pinned notes for this thread:\n${list(notes)}`;
  if (action === "clear") {
    await saveThreadNotes(sessionId, []);
    return `Removed all ${notes.length} pinned notes.`;
  }
  if (action === "remove") {
    const id = String(args.id || "");
    const before = notes.length;
    notes = notes.filter((n) => n.id !== id);
    if (notes.length === before) return `No pinned note has id "${id}".\n${list(notes)}`;
    await saveThreadNotes(sessionId, notes);
    return `Removed note ${id}.`;
  }

  const text = String(args.note || "").replace(/\s+/g, " ").trim();
  if (!text) return "Give the note text in `note`.";
  if (args.replace_id) notes = notes.filter((n) => n.id !== String(args.replace_id));
  const note: ThreadNote = { id: randomUUID().slice(0, 8), note: text.slice(0, MAX_NOTE_CHARS), at: new Date().toISOString() };
  notes.push(note);
  const dropped = notes.length > MAX_NOTES ? notes.splice(0, notes.length - MAX_NOTES) : [];
  await saveThreadNotes(sessionId, notes);
  return `Pinned note ${note.id}${text.length > MAX_NOTE_CHARS ? ` (cut to ${MAX_NOTE_CHARS} characters)` : ""}.${dropped.length ? ` The oldest ${dropped.length} note(s) were removed to stay within ${MAX_NOTES}.` : ""}`;
}

// ─── Reading files ───

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function describeFile(file: ThreadAttachment): string {
  const parts = [`- id: ${file.id} — "${file.fileName}" (${file.kind}, ${formatSize(file.size)}, uploaded ${String(file.uploadedAt || "").slice(0, 16).replace("T", " ")} UTC)`];
  const sheets = file.kind === "sheet" ? attachmentSheetInfo(file) : undefined;
  if (sheets?.length) {
    for (const sheet of sheets.slice(0, 10)) {
      const cols = sheet.columns.filter(Boolean).slice(0, 15).join(", ");
      parts.push(`  • sheet "${sheet.name}": ${sheet.rows} rows${cols ? `; first row: ${cols}` : ""}`);
    }
    if (sheets.length > 10) parts.push(`  • …and ${sheets.length - 10} more sheets`);
  } else if (file.kind !== "image" && file.text) {
    parts.push(`  • ${file.text.length.toLocaleString("en-US")} characters of text`);
  }
  return parts.join("\n");
}

function findFile(files: ThreadAttachment[], args: Record<string, unknown>): ThreadAttachment | string {
  const id = String(args.file_id || "").trim();
  const name = String(args.file_name || "").trim().toLowerCase();
  if (id) {
    const byId = files.find((f) => f.id === id || f.id.startsWith(id));
    if (byId) return byId;
  }
  if (name) {
    const matches = files.filter((f) => f.fileName.toLowerCase() === name);
    const loose = matches.length ? matches : files.filter((f) => f.fileName.toLowerCase().includes(name));
    if (loose.length) return loose[loose.length - 1];
  }
  if (!id && !name && files.length === 1) return files[0];
  const listing = files.map(describeFile).join("\n");
  if (id || name) return `No file in this thread matches ${id ? `id "${id}"` : `name "${name}"`}. Files in this thread:\n${listing}`;
  return `Files uploaded to this thread (call again with file_id):\n${listing}`;
}

function readSheet(file: ThreadAttachment, args: Record<string, unknown>): string {
  const sheets = readAttachmentSheets(file);
  if (!sheets) return `"${file.fileName}" could not be opened as a sheet any more. Ask the user to upload it again.`;
  if (!sheets.length) return `"${file.fileName}" has no sheets.`;

  const wanted = String(args.sheet ?? "").trim();
  let sheet = sheets[0];
  if (wanted) {
    const byName = sheets.find((s) => s.name.toLowerCase() === wanted.toLowerCase());
    const byNumber = /^\d+$/.test(wanted) ? sheets[Number(wanted) - 1] : undefined;
    const found = byName || byNumber;
    if (!found) return `"${file.fileName}" has no sheet "${wanted}". Sheets: ${sheets.map((s, i) => `${i + 1}. ${s.name} (${s.rows.length} rows)`).join("; ")}.`;
    sheet = found;
  }

  const lastRow = sheet.firstRow + sheet.rows.length - 1;
  if (!sheet.rows.length) return `Sheet "${sheet.name}" of "${file.fileName}" is empty.`;

  const header = sheet.rows.find((row) => row.some((cell) => cell.trim())) || [];
  const headerRowNumber = sheet.firstRow + sheet.rows.indexOf(header);
  const width = Math.max(...sheet.rows.map((row) => row.length));

  let columnIndexes = Array.from({ length: width }, (_, i) => i);
  const requested = Array.isArray(args.columns) ? args.columns.map((c) => String(c).trim()).filter(Boolean) : [];
  if (requested.length) {
    const picked = requested.flatMap((col) => {
      const byHeader = header.findIndex((h) => h.trim().toLowerCase() === col.toLowerCase());
      if (byHeader >= 0) return [byHeader];
      if (/^[A-Z]{1,3}$/i.test(col)) {
        const idx = col.toUpperCase().split("").reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
        if (idx < width) return [idx];
      }
      return [];
    });
    if (!picked.length) return `None of the columns ${requested.join(", ")} exist. Columns: ${header.map((h, i) => `${columnLetter(i)}=${h || "(blank)"}`).join(", ")}.`;
    columnIndexes = picked;
  }

  const search = String(args.search || "").trim().toLowerCase();
  const maxRows = Math.min(Math.max(Number(args.max_rows) || DEFAULT_ROWS, 1), MAX_ROWS);
  const startRow = Math.max(Number(args.start_row) || sheet.firstRow, sheet.firstRow);

  const lines: string[] = [];
  let used = 0;
  let shown = 0;
  let matched = 0;
  let nextRow: number | null = null;
  for (let i = startRow - sheet.firstRow; i < sheet.rows.length; i++) {
    const row = sheet.rows[i];
    const rowNumber = sheet.firstRow + i;
    if (!row.some((cell) => cell.trim())) continue;
    if (search && (rowNumber === headerRowNumber || !row.some((cell) => cell.toLowerCase().includes(search)))) continue;
    matched++;
    if (shown >= maxRows) {
      nextRow = nextRow ?? rowNumber;
      if (!search) break;
      continue;
    }
    const line = [String(rowNumber), ...columnIndexes.map((c) => csvCell(row[c] ?? ""))].join(",");
    if (used + line.length > MAX_RESULT_CHARS) {
      nextRow = rowNumber;
      if (!search) break;
      continue;
    }
    lines.push(line);
    used += line.length + 1;
    shown++;
  }

  const headerLine = ["row", ...columnIndexes.map((c) => csvCell(header[c]?.trim() || columnLetter(c)))].join(",");
  const out = [
    `File "${file.fileName}" (id ${file.id}) — sheet "${sheet.name}"${sheets.length > 1 ? ` (sheets: ${sheets.map((s) => s.name).join(", ")})` : ""}.`,
    `The sheet has rows ${sheet.firstRow}–${lastRow}; the header is row ${headerRowNumber}. Columns: ${columnIndexes.map((c) => `${columnLetter(c)}=${header[c]?.trim() || "(blank)"}`).join(", ")}.`,
    search
      ? `Rows containing "${args.search}": ${matched} found, ${shown} shown.`
      : `Showing ${shown} non-empty rows from row ${startRow}${lines.length ? ` to row ${lines[lines.length - 1].split(",")[0]}` : ""}.`,
    "",
    headerLine,
    ...lines,
  ];
  if (nextRow !== null) out.push("", search ? `More matching rows exist — narrow the search or read from start_row=${nextRow}.` : `More rows follow — call read_uploaded_file again with start_row=${nextRow}.`);
  else if (!search) out.push("", "This is the end of the sheet.");
  return out.join("\n");
}

function readText(file: ThreadAttachment, args: Record<string, unknown>): string {
  const text = file.text || "";
  if (!text) return `No text could be read from "${file.fileName}".`;
  const search = String(args.search || "").trim();
  if (search) {
    const lower = text.toLowerCase();
    const needle = search.toLowerCase();
    const hits: string[] = [];
    let total = 0;
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length)) {
      total++;
      if (hits.length < 25) {
        const from = Math.max(0, at - 300);
        hits.push(`[offset ${from}] …${text.slice(from, at + needle.length + 300)}…`);
      }
    }
    if (!total) return `"${search}" does not appear in "${file.fileName}" (${text.length.toLocaleString("en-US")} characters).`;
    return `"${search}" appears ${total} time(s) in "${file.fileName}"${total > hits.length ? `; the first ${hits.length} are shown` : ""}. Read more around a passage with offset.\n\n${hits.join("\n\n")}`.slice(0, MAX_RESULT_CHARS);
  }
  const offset = Math.min(Math.max(Number(args.offset) || 0, 0), text.length);
  const length = Math.min(Math.max(Number(args.length) || DEFAULT_TEXT_CHARS, 500), 25_000);
  const part = text.slice(offset, offset + length);
  const end = offset + part.length;
  return [
    `File "${file.fileName}" (id ${file.id}) — characters ${offset.toLocaleString("en-US")}–${end.toLocaleString("en-US")} of ${text.length.toLocaleString("en-US")}.`,
    "",
    part,
    "",
    end < text.length ? `More text follows — call read_uploaded_file again with offset=${end}.` : "This is the end of the file.",
  ].join("\n");
}

async function executeReadUploadedFile(args: Record<string, unknown>, userId: string, sessionId: string): Promise<string> {
  const files = listSessionAttachments(userId, sessionId);
  if (!files.length) return "No files have been uploaded to this chat thread. Ask the user to attach the file with the paperclip button.";
  const file = findFile(files, args);
  if (typeof file === "string") return file;
  if (file.kind === "image") return `"${file.fileName}" is an image (${file.url}). Its pixels cannot be re-read with this tool; use its URL.`;
  if (file.kind === "sheet" && fs.existsSync(file.filePath)) return readSheet(file, args);
  return readText(file, args);
}

export async function executeThreadMemoryTool(
  toolName: string,
  args: Record<string, unknown>,
  userId: string,
  sessionId: string,
): Promise<string> {
  if (toolName === "read_uploaded_file") return executeReadUploadedFile(args, userId, sessionId);
  if (toolName === "remember") return executeRemember(args, sessionId);
  return `Unknown tool: ${toolName}`;
}

// ─── Prompt context ───

/** System-prompt section listing the thread's files and pinned notes. */
export function buildThreadMemoryPrompt(userId: string, sessionId: string, lastReport: unknown): string {
  const files = listSessionAttachments(userId, sessionId);
  const notes = readThreadNotes(lastReport);
  let out = `\n\n## THREAD MEMORY
This chat thread keeps its files and notes. Rules:
- Files the user uploaded on ANY turn of this thread stay available. When the user refers to an uploaded sheet or file — even many messages later ("read the sheet", "use that file", "do the next rows", "row 14") — call read_uploaded_file to read the exact content first. Do not work from memory or from a preview, do not guess cell values, and never say you can't see or access a file that is listed below.
- For large sheets, read in pages with start_row, or use search/columns to find what you need. Quote cell values exactly as the tool returns them.
- When work runs across several turns (row by row through a sheet, a batch of posts, a multi-step plan), pin progress with remember (what is done, what is next, ids created) and update that note as you go. Also pin decisions and preferences the user gives for this thread.
`;
  if (files.length) {
    out += `\n### FILES UPLOADED IN THIS THREAD (${files.length})\n${files.slice(-40).map(describeFile).join("\n")}\n`;
    if (files.length > 40) out += `(${files.length - 40} older files not listed — call read_uploaded_file with no file to list all.)\n`;
  }
  if (notes.length) {
    out += `\n### PINNED NOTES (saved with remember; newest last)\n${notes.map((n) => `- [${n.id}] ${n.note}`).join("\n")}\n`;
  }
  return out;
}

// ─── History ───

function renderHistoryAttachments(content: string, attachments?: HistoryAttachment[]): string {
  if (!attachments?.length) return content;
  const blocks = attachments.map((a) => {
    if (a.mediaId) return `Image "${a.fileName}" from the website media library. URL: ${a.url}. Media ID: ${a.mediaId}.`;
    const header = `File "${a.fileName}" (${a.kind}, file_id ${a.id}). URL: ${a.url}.`;
    if (a.kind === "image" || !a.excerpt) return header;
    const preview = a.excerpt.slice(0, HISTORY_PREVIEW_CHARS);
    return `${header}\nPREVIEW ONLY (start of the file) — call read_uploaded_file with file_id "${a.id}" for the exact, complete content:\n${preview}${a.excerpt.length > preview.length ? "\n…" : ""}`;
  });
  return `${content}\n\nAttached in this message:\n${blocks.join("\n\n")}`.trim();
}

function messageCost(m: HistoryMessage): number {
  let cost = (m.content || "").length;
  for (const a of m.attachments || []) cost += 200 + Math.min(a.excerpt?.length || 0, HISTORY_PREVIEW_CHARS);
  for (const tc of m.toolCalls || []) cost += JSON.stringify(tc.args || {}).length + (tc.result || "").length + 60;
  return cost;
}

function oneLine(text: string, max: number): string {
  const flat = (text || "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/**
 * Splits saved history into messages sent in full (the newest, within a size
 * budget) and a digest of the older ones for the system prompt, so nothing in
 * a long thread silently disappears.
 */
export function buildHistoryContext(history: HistoryMessage[]): { messages: Array<Record<string, unknown>>; digest: string } {
  let start = history.length;
  let used = 0;
  while (start > 0 && history.length - start < RECENT_MAX_MESSAGES) {
    const cost = messageCost(history[start - 1]);
    if (used + cost > RECENT_CHAR_BUDGET && history.length - start >= 4) break;
    used += cost;
    start--;
  }
  // Begin the full part on a user message so a reply is never shown without its question.
  while (start > 0 && start < history.length && history[start].role !== "user") start--;

  const messages: Array<Record<string, unknown>> = [];
  for (const m of history.slice(start)) {
    if (m.role === "user" || m.role === "system") {
      messages.push({ role: m.role, content: m.role === "user" ? renderHistoryAttachments(m.content, m.attachments) : m.content });
    } else if (m.role === "assistant") {
      const msg: Record<string, unknown> = { role: "assistant", content: m.content || "" };
      if (m.toolCalls?.length) {
        msg.tool_calls = m.toolCalls.map((tc, i) => ({
          id: `hist_tc_${m.timestamp}_${i}`,
          type: "function",
          function: { name: tc.name, arguments: JSON.stringify(tc.args) },
        }));
      }
      messages.push(msg);
      // Providers require a tool response after every tool call.
      for (let i = 0; i < (m.toolCalls?.length || 0); i++) {
        messages.push({ role: "tool", content: m.toolCalls![i].result || "Tool completed.", tool_call_id: `hist_tc_${m.timestamp}_${i}` });
      }
    }
  }

  if (start === 0) return { messages, digest: "" };

  const lines: string[] = [];
  let digestUsed = 0;
  let omitted = 0;
  for (let i = start - 1; i >= 0; i--) {
    const m = history[i];
    let line = "";
    if (m.role === "user") {
      const files = (m.attachments || []).map((a) => (a.mediaId ? `website image "${a.fileName}"` : `"${a.fileName}" (file_id ${a.id})`));
      line = `User: ${oneLine(m.content, 300)}${files.length ? ` [attached: ${files.join(", ")}]` : ""}`;
    } else if (m.role === "assistant") {
      const tools = (m.toolCalls || []).map((tc) => {
        const result = oneLine(tc.result || "", 140);
        return `${tc.name}${result ? ` → ${result}` : ""}`;
      });
      line = `Assistant: ${oneLine(m.content, 350)}${tools.length ? `\n  tools: ${tools.join("; ")}` : ""}`;
    } else {
      continue;
    }
    if (digestUsed + line.length > DIGEST_CHAR_BUDGET) {
      omitted = i + 1;
      break;
    }
    lines.unshift(line);
    digestUsed += line.length + 1;
  }
  const digest = `\n\n## EARLIER IN THIS THREAD
The ${start} oldest messages of this thread are summarised here (newer ones follow as normal messages). Files mentioned here can still be read in full with read_uploaded_file.
${omitted ? `(${omitted} even older messages are not shown.)\n` : ""}${lines.join("\n")}\n`;
  return { messages, digest };
}
