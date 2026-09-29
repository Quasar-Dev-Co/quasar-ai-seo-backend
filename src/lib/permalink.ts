// Keeps published links clean and tied to the title: builds the URL slug, and
// checks the link WordPress actually created.

const MAX_SLUG_LENGTH = 70;

/** Lowercase ASCII words joined by hyphens; accents are folded (é → e, ß → ss). */
export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .replace(/&/g, " and ")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Cut long slugs at a word boundary rather than mid-word.
function trimSlug(slug: string): string {
  if (slug.length <= MAX_SLUG_LENGTH) return slug;
  const cut = slug.slice(0, MAX_SLUG_LENGTH);
  const lastDash = cut.lastIndexOf("-");
  return (lastDash > 20 ? cut.slice(0, lastDash) : cut).replace(/-+$/, "");
}

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "is", "are", "your", "you", "how", "what",
  "de", "het", "een", "en", "van", "voor", "met", "op", "in", "is", "je", "jij", "hoe", "wat", "te", "bij",
]);

function words(text: string): string[] {
  return slugify(text).split("-").filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
}

/** Share of the slug's meaningful words that also appear in the title (prefix matches count). */
export function slugTitleOverlap(slug: string, title: string): number {
  const slugWords = words(slug);
  if (slugWords.length === 0) return 0;
  const titleWords = words(title);
  const hits = slugWords.filter((sw) => titleWords.some((tw) => tw === sw || tw.startsWith(sw) || sw.startsWith(tw))).length;
  return hits / slugWords.length;
}

export type SlugChoice = { slug: string; source: "given" | "title"; note?: string };

/**
 * The slug to publish with. A slug the AI or the user supplied is kept when it
 * is clean and about the same subject as the title; otherwise the slug is built
 * from the title, so the link always says what the page is about.
 */
export function chooseSlug(title: string, given?: string | null): SlugChoice {
  const fromTitle = trimSlug(slugify(title));
  const cleaned = given ? trimSlug(slugify(given)) : "";
  if (!cleaned) return { slug: fromTitle, source: "title" };
  const placeholder = /^(untitled|new-post|post|page|draft|test)(-\d+)?$/.test(cleaned);
  if (placeholder || cleaned.length < 3) {
    return { slug: fromTitle, source: "title", note: `The link "${given}" was a placeholder, so it was rebuilt from the title.` };
  }
  if (fromTitle && slugTitleOverlap(cleaned, title) < 0.5) {
    return { slug: fromTitle, source: "title", note: `The link "${cleaned}" did not match the title, so it was rebuilt from the title.` };
  }
  return { slug: cleaned, source: "given" };
}

export type PermalinkCheck = {
  ok: boolean;
  /** The slug we asked for. */
  expectedSlug: string;
  /** The slug in the link WordPress returned (empty for plain ?p=ID links). */
  actualSlug: string;
  /** The link to use; for drafts this is the address the post will have once published. */
  url: string;
  isFinal: boolean;
  problems: string[];
  notes: string[];
};

function lastSegment(url: URL): string {
  const parts = url.pathname.split("/").filter(Boolean);
  const last = parts[parts.length - 1] ?? "";
  try { return decodeURIComponent(last).replace(/\.html?$/i, ""); } catch { return last; }
}

/**
 * Compares the link WordPress created with what we asked for.
 * `finalUrl` is the plugin's "address once published" for drafts, when known.
 */
export function inspectPermalink(opts: {
  permalink: string;
  finalUrl?: string | null;
  expectedSlug: string;
  title: string;
  status: string;
}): PermalinkCheck {
  const { expectedSlug, title, status } = opts;
  const problems: string[] = [];
  const notes: string[] = [];
  const isDraft = status === "draft" || status === "pending";
  const candidate = opts.finalUrl || opts.permalink;
  let url: URL | null = null;
  try { url = new URL(candidate); } catch { /* handled below */ }

  if (!url) {
    return { ok: false, expectedSlug, actualSlug: "", url: opts.permalink, isFinal: false, problems: ["WordPress did not return a usable link."], notes };
  }

  const plain = url.searchParams.has("p") || url.searchParams.has("page_id");
  if (plain) {
    if (isDraft && !opts.finalUrl) {
      notes.push("This is a drafts-only preview link. The real link is created when the post is published.");
    } else {
      problems.push("This site uses plain links (?p=123), so the address won't contain the title. In WordPress go to Settings → Permalinks and choose “Post name”.");
    }
    return { ok: problems.length === 0, expectedSlug, actualSlug: "", url: candidate, isFinal: !isDraft, problems, notes };
  }

  const actualSlug = lastSegment(url);
  if (actualSlug !== expectedSlug) {
    const dup = new RegExp(`^${expectedSlug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-\\d+$`).test(actualSlug);
    if (dup) {
      problems.push(`WordPress added a number (“${actualSlug}”) because another page or post already uses “${expectedSlug}”. Change the link or the older page.`);
    } else if (!actualSlug) {
      problems.push("The link has no page name at the end.");
    } else {
      problems.push(`WordPress used “${actualSlug}” instead of “${expectedSlug}”.`);
    }
  }
  if (actualSlug && slugTitleOverlap(actualSlug, title) < 0.5) {
    problems.push(`The link “${actualSlug}” doesn't match the title.`);
  }
  if (isDraft) notes.push("This is a draft. The link goes live when the post is published.");

  return { ok: problems.length === 0, expectedSlug, actualSlug, url: candidate, isFinal: !isDraft, problems, notes };
}

/** For published posts: does the live page actually load? Never throws. */
export async function checkLiveUrl(url: string): Promise<{ ok: boolean; status?: number }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, { method: "GET", redirect: "follow", signal: controller.signal, headers: { "User-Agent": "QuasarAISEO Link Check/1.0" } });
    clearTimeout(timer);
    return { ok: res.status >= 200 && res.status < 400, status: res.status };
  } catch {
    return { ok: false };
  }
}
