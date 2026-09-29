export declare class ImageGenerationError extends Error {
    readonly status?: number | undefined;
    constructor(message: string, status?: number | undefined);
}
/**
 * The edits endpoint only takes PNG/JPEG/WebP, and brand logos are often SVG or
 * ICO. Rasterise any logo to a modest PNG so it is always accepted.
 */
export declare function logoAsPng(logo: Buffer): Promise<Buffer | null>;
/** Shortens an over-long prompt, keeping its start and the style rules at the end. */
export declare function clampPrompt(prompt: string, max?: number): string;
/**
 * Generates one image. With a logo it uses the edits endpoint (logo as
 * reference); if OpenAI rejects that request it retries once without the logo
 * so a bad logo never blocks the post's images.
 */
export declare function generateOpenAiImage(opts: {
    apiKey: string;
    prompt: string;
    size: string;
    logoPng?: Buffer | null;
}): Promise<Buffer>;
/** Runs `fn` over `items` with at most `limit` in flight, keeping order. */
export declare function mapWithLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]>;
