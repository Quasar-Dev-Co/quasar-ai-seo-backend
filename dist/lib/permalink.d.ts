/** Lowercase ASCII words joined by hyphens; accents are folded (é → e, ß → ss). */
export declare function slugify(text: string): string;
/** Share of the slug's meaningful words that also appear in the title (prefix matches count). */
export declare function slugTitleOverlap(slug: string, title: string): number;
export type SlugChoice = {
    slug: string;
    source: "given" | "title";
    note?: string;
};
/**
 * The slug to publish with. A slug the AI or the user supplied is kept when it
 * is clean and about the same subject as the title; otherwise the slug is built
 * from the title, so the link always says what the page is about.
 */
export declare function chooseSlug(title: string, given?: string | null): SlugChoice;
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
/**
 * Compares the link WordPress created with what we asked for.
 * `finalUrl` is the plugin's "address once published" for drafts, when known.
 */
export declare function inspectPermalink(opts: {
    permalink: string;
    finalUrl?: string | null;
    expectedSlug: string;
    title: string;
    status: string;
}): PermalinkCheck;
/** For published posts: does the live page actually load? Never throws. */
export declare function checkLiveUrl(url: string): Promise<{
    ok: boolean;
    status?: number;
}>;
/**
 * Sets the link of a post that was just created. Works with every plugin
 * version: older plugins ignore the slug on create, so it is set afterwards
 * through the existing "meta" route. Nothing is sent when the create response
 * already carries the right slug. Never throws.
 */
export declare function applySlugAfterCreate(opts: {
    siteUrl: string;
    token: string;
    postId: number;
    slug: string;
    created: {
        slug?: string;
        permalink?: string;
        final_permalink?: string;
    };
}): Promise<{
    permalink: string;
    finalPermalink?: string;
    applied: boolean;
    error?: string;
}>;
