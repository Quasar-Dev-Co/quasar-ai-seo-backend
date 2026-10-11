// Small, exact edits to stored WordPress post HTML.
//
// The text a person sees ("the paragraph about townhouse layouts") is found in the
// raw post_content, even when it is split by tags, entities or line breaks. Every
// visible character keeps the position it came from in the raw HTML, so an edit only
// inserts new bytes at one spot (or wraps the anchor text in a link) and leaves every
// other byte — blocks, images, tables, links, shortcodes, comments — exactly as it was.

const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "dd", "details", "div", "dl", "dt", "figcaption", "figure", "footer", "form",
  "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "nav", "ol", "p", "pre", "section", "summary",
  "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul",
]);

/** Elements a new paragraph can be placed before or after. */
const PARAGRAPH_ANCHORS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "figure", "table", "ul", "ol", "dl"]);

/** Tags that may never be inserted by the chat. */
const FORBIDDEN_INSERT_TAGS = new Set(["script", "style", "iframe", "object", "embed", "form", "input", "textarea", "button", "select", "link", "meta", "base", "frame", "frameset"]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ",
  ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„",
  hellip: "…", laquo: "«", raquo: "»", bull: "•", middot: "·", deg: "°", times: "×", divide: "÷",
  euro: "€", pound: "£", yen: "¥", cent: "¢", copy: "©", reg: "®", trade: "™", sect: "§", para: "¶",
  iexcl: "¡", iquest: "¿", shy: "­", sup2: "²", sup3: "³", frac12: "½", frac14: "¼", frac34: "¾",
  agrave: "à", aacute: "á", acirc: "â", atilde: "ã", auml: "ä", aring: "å", aelig: "æ", ccedil: "ç", egrave: "è", eacute: "é", ecirc: "ê", euml: "ë",
  igrave: "ì", iacute: "í", icirc: "î", iuml: "ï", ntilde: "ñ", ograve: "ò", oacute: "ó", ocirc: "ô", otilde: "õ", ouml: "ö", oslash: "ø",
  ugrave: "ù", uacute: "ú", ucirc: "û", uuml: "ü", yacute: "ý", yuml: "ÿ", szlig: "ß",
  Agrave: "À", Aacute: "Á", Acirc: "Â", Atilde: "Ã", Auml: "Ä", Aring: "Å", AElig: "Æ", Ccedil: "Ç", Egrave: "È", Eacute: "É", Ecirc: "Ê", Euml: "Ë",
  Igrave: "Ì", Iacute: "Í", Icirc: "Î", Iuml: "Ï", Ntilde: "Ñ", Ograve: "Ò", Oacute: "Ó", Ocirc: "Ô", Otilde: "Õ", Ouml: "Ö", Oslash: "Ø",
  Ugrave: "Ù", Uacute: "Ú", Ucirc: "Û", Uuml: "Ü", Yacute: "Ý",
};

type Tag = { name: string; start: number; end: number; closing: boolean; selfClosing: boolean; comment?: string; element?: number };
type Char = { ch: string; orig: string; start: number; end: number; sep: boolean };
type Element = { name: string; openStart: number; openEnd: number; closeStart: number; closeEnd: number; parent: number };

export type ParsedHtml = {
  raw: string;
  tags: Tag[];
  chars: Char[];
  elements: Element[];
  /** Visible text, normalized for matching (lowercase, one space between words). */
  text: string;
  /** For each UTF-16 unit of `text`, the index in `chars` it came from. */
  map: number[];
};

export type TextMatch = { rawStart: number; rawEnd: number };

function normChar(s: string): string {
  if (/^\s$/u.test(s) || s === " " || s === " " || s === "​") return " ";
  if ("‘’‚‛′`´".includes(s)) return "'";
  if ("“”„‟″«»".includes(s)) return "\"";
  if ("‐‑‒–—―−".includes(s)) return "-";
  if (s === "­") return "";
  return s.toLowerCase();
}

function decodeEntity(body: string): string | null {
  if (body[0] === "#") {
    const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return null;
    try { return String.fromCodePoint(code); } catch { return null; }
  }
  return NAMED_ENTITIES[body] ?? NAMED_ENTITIES[body.toLowerCase()] ?? null;
}

/** Index just after the `>` that ends the tag starting at `start`, skipping quoted attribute values. */
function tagEnd(raw: string, start: number): number {
  let quote = "";
  for (let i = start + 1; i < raw.length; i++) {
    const c = raw[i];
    if (quote) { if (c === quote) quote = ""; continue; }
    if (c === "\"" || c === "'") { quote = c; continue; }
    if (c === ">") return i + 1;
  }
  return raw.length;
}

export function parseHtml(raw: string): ParsedHtml {
  const tags: Tag[] = [];
  const chars: Char[] = [];
  const elements: Element[] = [];
  const stack: number[] = [];
  const lower = raw.toLowerCase();

  const sep = (pos: number) => chars.push({ ch: " ", orig: "\n", start: pos, end: pos, sep: true });
  const closeElement = (idx: number, closeStart: number, closeEnd: number) => {
    elements[idx].closeStart = closeStart;
    elements[idx].closeEnd = closeEnd;
  };

  let i = 0;
  while (i < raw.length) {
    const c = raw[i];
    if (c === "<") {
      if (raw.startsWith("<!--", i)) {
        const close = raw.indexOf("-->", i + 4);
        const end = close < 0 ? raw.length : close + 3;
        tags.push({ name: "!--", start: i, end, closing: false, selfClosing: true, comment: raw.slice(i, end) });
        i = end;
        continue;
      }
      const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)/.exec(raw.slice(i, i + 80));
      if (m) {
        const end = tagEnd(raw, i);
        const name = m[2].toLowerCase();
        const closing = m[1] === "/";
        const selfClosing = !closing && (VOID_TAGS.has(name) || raw[end - 2] === "/");
        const tag: Tag = { name, start: i, end, closing, selfClosing };
        tags.push(tag);
        if (BLOCK_TAGS.has(name) || name === "br") sep(i);
        const parent = stack.length ? stack[stack.length - 1] : -1;

        if (!closing && (name === "script" || name === "style")) {
          const close = lower.indexOf(`</${name}`, end);
          const closeStart = close < 0 ? raw.length : close;
          const closeEnd = close < 0 ? raw.length : tagEnd(raw, close);
          tag.element = elements.length;
          elements.push({ name, openStart: i, openEnd: end, closeStart, closeEnd, parent });
          if (close >= 0) tags.push({ name, start: closeStart, end: closeEnd, closing: true, selfClosing: false, element: tag.element });
          i = closeEnd;
          continue;
        }

        if (closing) {
          let k = stack.length - 1;
          while (k >= 0 && elements[stack[k]].name !== name) k--;
          if (k >= 0) {
            // Anything still open inside it was closed implicitly here.
            for (let j = stack.length - 1; j > k; j--) closeElement(stack[j], i, i);
            closeElement(stack[k], i, end);
            tag.element = stack[k];
            stack.length = k;
          }
        } else if (!selfClosing) {
          // HTML closes an open <p> when a block starts, and an open <li> at the next <li>.
          const top = stack.length ? elements[stack[stack.length - 1]] : null;
          if (top && ((top.name === "p" && BLOCK_TAGS.has(name)) || (top.name === "li" && name === "li"))) {
            closeElement(stack.pop()!, i, i);
          }
          tag.element = elements.length;
          elements.push({ name, openStart: i, openEnd: end, closeStart: -1, closeEnd: -1, parent: stack.length ? stack[stack.length - 1] : -1 });
          stack.push(tag.element);
        }
        i = end;
        continue;
      }
    }
    if (c === "&") {
      const m = /^&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/.exec(raw.slice(i, i + 40));
      const decoded = m ? decodeEntity(m[1]) : null;
      if (m && decoded !== null) {
        for (const ch of decoded) chars.push({ ch: normChar(ch), orig: ch, start: i, end: i + m[0].length, sep: false });
        i += m[0].length;
        continue;
      }
    }
    const ch = String.fromCodePoint(raw.codePointAt(i)!);
    chars.push({ ch: normChar(ch), orig: ch, start: i, end: i + ch.length, sep: false });
    i += ch.length;
  }
  for (const idx of stack) closeElement(idx, raw.length, raw.length);

  let text = "";
  const map: number[] = [];
  chars.forEach((char, idx) => {
    if (!char.ch) return;
    if (char.ch === " " && (text.length === 0 || text.endsWith(" "))) return;
    for (let u = 0; u < char.ch.length; u++) map.push(idx);
    text += char.ch;
  });
  return { raw, tags, chars, elements, text, map };
}

/** Plain (already decoded) text, normalized the same way as `parseHtml().text`. */
export function normalizePlain(text: string): string {
  let out = "";
  for (const ch of text) {
    const n = normChar(ch);
    if (n === " " && (out.length === 0 || out.endsWith(" "))) continue;
    out += n;
  }
  return out.trim();
}

/** Visible text of a fragment, normalized the same way as `parseHtml().text`. */
export function normalizeVisible(fragment: string): string {
  return parseHtml(fragment).text.trim();
}

export function findText(parsed: ParsedHtml, needle: string): TextMatch[] {
  const wanted = normalizeVisible(needle);
  if (!wanted) return [];
  const out: TextMatch[] = [];
  let from = 0;
  for (;;) {
    const at = parsed.text.indexOf(wanted, from);
    if (at < 0) break;
    const first = parsed.chars[parsed.map[at]];
    const last = parsed.chars[parsed.map[at + wanted.length - 1]];
    out.push({ rawStart: first.start, rawEnd: last.end });
    from = at + wanted.length;
  }
  return out;
}

/** Elements that fully contain [start, end), innermost first. */
function ancestors(parsed: ParsedHtml, start: number, end: number): number[] {
  let best = -1;
  parsed.elements.forEach((el, idx) => {
    if (el.openEnd <= start && el.closeStart >= end && el.name !== "script" && el.name !== "style") {
      if (best < 0 || el.openStart >= parsed.elements[best].openStart) best = idx;
    }
  });
  const chain: number[] = [];
  for (let idx = best; idx >= 0; idx = parsed.elements[idx].parent) chain.push(idx);
  return chain;
}

function visibleBetween(parsed: ParsedHtml, start: number, end: number): string {
  let out = "";
  for (const c of parsed.chars) if (c.start >= start && c.end <= end && !(c.sep && (c.start === start || c.start === end))) out += c.orig;
  return out;
}

function collapse(s: string): string {
  return s.replace(/[\s ]+/g, " ").trim();
}

const BLANK_LINE = /\n[ \t\r]*\n/g;

/** Bounds of the classic-editor paragraph (text separated by blank lines) around a position. */
function classicParagraph(parsed: ParsedHtml, start: number, end: number): { start: number; end: number } {
  const raw = parsed.raw;
  let pStart = 0;
  let pEnd = raw.length;
  BLANK_LINE.lastIndex = 0;
  for (let m = BLANK_LINE.exec(raw); m; m = BLANK_LINE.exec(raw)) {
    if (m.index + m[0].length <= start) pStart = m.index + m[0].length;
    else if (m.index >= end) { pEnd = m.index; break; }
  }
  // A block tag also ends a classic paragraph.
  for (const tag of parsed.tags) {
    if (!BLOCK_TAGS.has(tag.name)) continue;
    if (tag.end <= start && tag.end > pStart) pStart = tag.end;
    if (tag.start >= end && tag.start < pEnd) pEnd = tag.start;
  }
  return { start: pStart, end: pEnd };
}

function gutenbergWrapper(parsed: ParsedHtml, el: Element): { start: number; end: number } | null {
  const raw = parsed.raw;
  const before = parsed.tags.filter((t) => t.comment && t.end <= el.openStart && raw.slice(t.end, el.openStart).trim() === "");
  const after = parsed.tags.filter((t) => t.comment && t.start >= el.closeEnd && raw.slice(el.closeEnd, t.start).trim() === "");
  const open = before[before.length - 1];
  const close = after[0];
  const openName = open?.comment?.match(/^<!--\s+wp:([a-z0-9/_-]+)/)?.[1];
  const closeName = close?.comment?.match(/^<!--\s+\/wp:([a-z0-9/_-]+)/)?.[1];
  if (!openName || openName !== closeName) return null;
  return { start: open.start, end: close.end };
}

// ─── Validation of what the chat wants to insert ───

export function isSafeUrl(url: string): boolean {
  const u = url.trim();
  if (!u || /[\s<>"]/.test(u)) return false;
  if (/^(https?:\/\/|mailto:|tel:|\/|#|\?|\.\.?\/)/i.test(u)) return true;
  // A relative path without a scheme ("guide/") is fine; "javascript:" and friends are not.
  return !/^[a-z][a-z0-9+.-]*:/i.test(u);
}

export function escapeAttr(value: string): string {
  return value.replace(/&(?!(#\d+|#x[0-9a-f]+|[a-z]+);)/gi, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Returns a problem description, or null when the HTML is fine to insert. */
export function checkInsertHtml(fragment: string): string | null {
  const parsed = parseHtml(fragment);
  if (parsed.tags.some((t) => !t.comment && /\son[a-z]+\s*=/i.test(fragment.slice(t.start, t.end)))) return "event handler attributes (onclick=…) are not allowed";
  const open: string[] = [];
  for (const tag of parsed.tags) {
    if (tag.comment) continue;
    if (FORBIDDEN_INSERT_TAGS.has(tag.name)) return `<${tag.name}> tags are not allowed in inserted text`;
    if (tag.selfClosing) continue;
    if (!tag.closing) { open.push(tag.name); continue; }
    if (open[open.length - 1] !== tag.name) return `the HTML is not balanced (unexpected </${tag.name}>)`;
    open.pop();
  }
  if (open.length) return `the HTML is not balanced (<${open[open.length - 1]}> is never closed)`;
  for (const m of fragment.matchAll(/\s(href|src)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const url = m[3] ?? m[4] ?? m[5] ?? "";
    if (!isSafeUrl(url.replace(/&amp;/g, "&"))) return `the link "${url}" is not a normal web address`;
  }
  return null;
}

function startsWithBlock(fragment: string): boolean {
  return /^\s*(<!--\s+wp:|<(p|h[1-6]|ul|ol|dl|div|figure|table|blockquote|pre|section|hr)[\s>/])/i.test(fragment);
}

function hasBlockTag(fragment: string): boolean {
  return parseHtml(fragment).tags.some((t) => BLOCK_TAGS.has(t.name));
}

// ─── Edits ───

export type PatchError = { ok: false; error: string; suggestions?: string[] };
export type PatchOk = { ok: true; raw: string; at: number; inserted: string; summary: string };

function pickMatch(parsed: ParsedHtml, matches: TextMatch[], occurrence: number | undefined, label: string, needle: string): TextMatch | PatchError {
  if (matches.length === 0) return { ok: false, error: `${label} "${needle}" was not found in the post.`, suggestions: suggestBlocks(parsed, needle) };
  if (occurrence !== undefined) {
    if (occurrence < 1 || occurrence > matches.length) return { ok: false, error: `${label} occurs ${matches.length} time(s); occurrence ${occurrence} does not exist.` };
    return matches[occurrence - 1];
  }
  if (matches.length > 1) {
    const where = matches.slice(0, 5).map((m, n) => `${n + 1}: …${collapse(visibleBetween(parsed, Math.max(0, m.rawStart - 160), Math.min(parsed.raw.length, m.rawEnd + 160)))}…`);
    return { ok: false, error: `${label} occurs ${matches.length} times. Use a longer, unique piece of text, or pass the occurrence number.`, suggestions: where };
  }
  return matches[0];
}

export type LinkOptions = { linkText: string; url: string; newTab?: boolean; rel?: string; occurrence?: number; within?: TextMatch };

export function addLink(raw: string, opts: LinkOptions): PatchOk | PatchError | { ok: true; noop: true; summary: string } {
  if (!isSafeUrl(opts.url)) return { ok: false, error: `"${opts.url}" is not a normal web address.` };
  const parsed = parseHtml(raw);
  let matches = findText(parsed, opts.linkText);
  if (opts.within) {
    const w = opts.within;
    const inside = matches.filter((m) => m.rawStart >= w.rawStart && m.rawEnd <= w.rawEnd);
    if (inside.length) matches = inside;
    else if (matches.length) return { ok: false, error: `The anchor text "${opts.linkText}" is not inside the text given in find_text.` };
  }
  const picked = pickMatch(parsed, matches, opts.occurrence, "The anchor text", opts.linkText);
  if ("ok" in picked) return picked;

  const chain = ancestors(parsed, picked.rawStart, picked.rawEnd);
  const inLink = chain.map((idx) => parsed.elements[idx]).find((el) => el.name === "a");
  if (inLink) {
    const href = /\shref\s*=\s*("([^"]*)"|'([^']*)')/i.exec(raw.slice(inLink.openStart, inLink.openEnd));
    const existing = (href?.[2] ?? href?.[3] ?? "").replace(/&amp;/g, "&");
    if (existing.replace(/\/+$/, "") === opts.url.replace(/\/+$/, "")) return { ok: true, noop: true, summary: `"${opts.linkText}" already links to ${opts.url}; nothing changed.` };
    return { ok: false, error: `"${opts.linkText}" is already a link (to ${existing || "another address"}). Remove or change that link in WordPress first, or pick other anchor text.` };
  }
  const inner = parsed.tags.filter((t) => t.start >= picked.rawStart && t.end <= picked.rawEnd && !t.comment);
  if (inner.some((t) => t.name === "a")) return { ok: false, error: `The anchor text "${opts.linkText}" already contains a link.` };
  if (inner.some((t) => BLOCK_TAGS.has(t.name) || t.name === "br")) return { ok: false, error: `The anchor text "${opts.linkText}" runs across two paragraphs or lines; pick text inside one paragraph.` };
  const open: string[] = [];
  for (const t of inner) {
    if (t.selfClosing) continue;
    if (!t.closing) open.push(t.name);
    else if (open[open.length - 1] === t.name) open.pop();
    else return { ok: false, error: `The anchor text "${opts.linkText}" starts and ends in differently formatted parts (for example half bold). Pick text with the same formatting.` };
  }
  if (open.length) return { ok: false, error: `The anchor text "${opts.linkText}" starts and ends in differently formatted parts (for example half bold). Pick text with the same formatting.` };

  const relParts = new Set((opts.rel || "").split(/\s+/).filter(Boolean));
  if (opts.newTab) relParts.add("noopener");
  const attrs = `href="${escapeAttr(opts.url.trim())}"${opts.newTab ? ` target="_blank"` : ""}${relParts.size ? ` rel="${escapeAttr([...relParts].join(" "))}"` : ""}`;
  const anchorHtml = raw.slice(picked.rawStart, picked.rawEnd);
  const replacement = `<a ${attrs}>${anchorHtml}</a>`;
  return {
    ok: true,
    raw: raw.slice(0, picked.rawStart) + replacement + raw.slice(picked.rawEnd),
    at: picked.rawStart,
    inserted: replacement,
    summary: `Linked "${collapse(visibleBetween(parsed, picked.rawStart, picked.rawEnd))}" to ${opts.url}.`,
  };
}

export type InsertOptions = {
  findText: string;
  occurrence?: number;
  text: string;
  where: "before" | "after";
  placement?: "auto" | "same_paragraph" | "new_paragraph";
  allowDuplicate?: boolean;
};

/** Moves an inline insert point past formatting tags that wrap exactly the matched text. */
function inlineBounds(parsed: ParsedHtml, m: TextMatch): { start: number; end: number } {
  const byStart = new Map(parsed.tags.map((t) => [t.start, t]));
  const byEnd = new Map(parsed.tags.map((t) => [t.end, t]));
  const isInline = (t: Tag | undefined) => !!t && !t.comment && !t.selfClosing && !BLOCK_TAGS.has(t.name) && t.element !== undefined;

  let outer = m.rawStart;
  for (let t = byEnd.get(outer); isInline(t) && !t!.closing; t = byEnd.get(outer)) outer = t!.start;
  let end = m.rawEnd;
  for (let t = byStart.get(end); isInline(t) && t!.closing && parsed.elements[t!.element!].openStart >= outer; t = byStart.get(end)) end = t!.end;
  let start = m.rawStart;
  for (let t = byEnd.get(start); isInline(t) && !t!.closing && parsed.elements[t!.element!].closeEnd <= end; t = byEnd.get(start)) start = t!.start;
  return { start, end };
}

export function insertText(raw: string, opts: InsertOptions): PatchOk | PatchError {
  const text = opts.text.trim();
  if (!text) return { ok: false, error: "The text to insert is empty." };
  const problem = checkInsertHtml(text);
  if (problem) return { ok: false, error: `The text to insert can't be used: ${problem}.` };

  const parsed = parseHtml(raw);
  const picked = pickMatch(parsed, findText(parsed, opts.findText), opts.occurrence, "The text", opts.findText);
  if ("ok" in picked) return picked;

  const insertVisible = normalizeVisible(text);
  if (!opts.allowDuplicate && insertVisible.length >= 20 && parsed.text.includes(insertVisible)) {
    return { ok: false, error: "This text is already in the post, so it was not added again (pass allow_duplicate: true to add it anyway)." };
  }

  const chain = ancestors(parsed, picked.rawStart, picked.rawEnd);
  const block = chain.map((idx) => parsed.elements[idx]).find((el) => BLOCK_TAGS.has(el.name));
  const classic = block ? null : classicParagraph(parsed, picked.rawStart, picked.rawEnd);
  const blockText = block ? visibleBetween(parsed, block.openEnd, block.closeStart) : visibleBetween(parsed, classic!.start, classic!.end);
  const wholeBlock = normalizePlain(blockText) === normalizeVisible(opts.findText);

  let placement = opts.placement && opts.placement !== "auto" ? opts.placement : null;
  if (!placement) placement = wholeBlock && (!block || /^(p|h[1-6])$/.test(block.name)) ? "new_paragraph" : "same_paragraph";
  if (placement === "same_paragraph" && hasBlockTag(text)) {
    if (opts.placement === "same_paragraph") return { ok: false, error: "The text contains paragraphs or other blocks, so it can't go inside an existing paragraph. Use placement new_paragraph." };
    placement = "new_paragraph";
  }

  const where = opts.where;
  if (placement === "same_paragraph") {
    const bounds = inlineBounds(parsed, picked);
    let at = where === "after" ? bounds.end : bounds.start;
    // A whole sentence added after part of a sentence goes after that sentence's end mark.
    if (where === "after" && /[.!?…]["'”’)]?\s*$/.test(normalizeVisible(text))) {
      const tail = /^[.!?…]+(["'”’)]|&[a-z]+;|&#\d+;)?/i.exec(raw.slice(at));
      if (tail) at += tail[0].length;
    }
    const inserted = where === "after"
      ? (/^[\s.,;:!?)]/.test(text) ? text : ` ${text}`)
      : (/\s$/.test(text) ? text : `${text} `);
    return { ok: true, raw: raw.slice(0, at) + inserted + raw.slice(at), at, inserted, summary: `Added the text ${where} the found text, in the same paragraph.` };
  }

  // New paragraph: next to the block that holds the text.
  const anchorIdx = chain.find((idx) => PARAGRAPH_ANCHORS.has(parsed.elements[idx].name));
  const blockMarkup = raw.includes("<!-- wp:");
  let at: number;
  let inserted: string;
  if (anchorIdx !== undefined) {
    let wrapper: { start: number; end: number } | null = null;
    for (let idx = anchorIdx; idx >= 0 && !wrapper; idx = parsed.elements[idx].parent) wrapper = gutenbergWrapper(parsed, parsed.elements[idx]);
    const anchor = parsed.elements[anchorIdx];
    if (wrapper && blockMarkup) {
      const body = text.startsWith("<!-- wp:")
        ? text
        : startsWithBlock(text) && !/^\s*<p[\s>]/i.test(text)
          ? `<!-- wp:html -->\n${text}\n<!-- /wp:html -->`
          : `<!-- wp:paragraph -->\n${/^\s*<p[\s>]/i.test(text) ? text : `<p>${text}</p>`}\n<!-- /wp:paragraph -->`;
      at = where === "after" ? wrapper.end : wrapper.start;
      inserted = where === "after" ? `\n\n${body}` : `${body}\n\n`;
    } else {
      const usesP = parsed.elements.some((el) => el.name === "p");
      const body = startsWithBlock(text) ? text : usesP ? `<p>${text}</p>` : text;
      at = where === "after" ? anchor.closeEnd : anchor.openStart;
      const gap = usesP ? "\n" : "\n\n";
      inserted = where === "after" ? `${gap}${body}` : `${body}${gap}`;
    }
  } else {
    // Classic editor text: paragraphs are separated by blank lines (WordPress adds <p> when showing it).
    const para = classic ?? classicParagraph(parsed, picked.rawStart, picked.rawEnd);
    at = where === "after" ? para.end : para.start;
    inserted = where === "after" ? `\n\n${text}` : `${text}\n\n`;
  }
  return { ok: true, raw: raw.slice(0, at) + inserted + raw.slice(at), at, inserted, summary: `Added a new paragraph ${where} the paragraph with the found text.` };
}

// ─── Reading aids for the chat ───

export type TextBlock = { tag: string; text: string };

/** The post split into its visible paragraphs, headings, list items and table cells. */
export function listBlocks(parsed: ParsedHtml): TextBlock[] {
  const out: TextBlock[] = [];
  let buf = "";
  let bufStart = -1;
  const flush = () => {
    for (const piece of buf.split(/\n[ \t\r]*\n/)) {
      const text = collapse(piece);
      if (!text) continue;
      const chain = bufStart >= 0 ? ancestors(parsed, bufStart, bufStart) : [];
      const el = chain.map((idx) => parsed.elements[idx]).find((e) => BLOCK_TAGS.has(e.name));
      out.push({ tag: el?.name ?? "text", text });
    }
    buf = "";
    bufStart = -1;
  };
  for (const c of parsed.chars) {
    if (c.sep) { flush(); continue; }
    if (bufStart < 0 && c.orig.trim()) bufStart = c.start;
    buf += c.orig;
  }
  flush();
  return out;
}

/** The blocks that share the most words with text the chat could not find. */
export function suggestBlocks(parsed: ParsedHtml, needle: string, limit = 3): string[] {
  const words = [...new Set(normalizeVisible(needle).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3))];
  if (!words.length) return [];
  return listBlocks(parsed)
    .map((b) => {
      const t = normalizePlain(b.text);
      return { b, score: words.filter((w) => t.includes(w)).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => `<${x.b.tag}> ${x.b.text.length > 400 ? `${x.b.text.slice(0, 400)}…` : x.b.text}`);
}
