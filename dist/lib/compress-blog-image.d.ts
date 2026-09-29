export type CompressedBlogImage = {
    buffer: Buffer;
    contentType: "image/webp";
    extension: "webp";
};
/**
 * Turn an AI-generated PNG into a WebP sized for WordPress.
 * Photos at the starting quality usually land between 100 KB and 200 KB.
 * The encoder keeps shrinking quality, then dimensions, until the file is
 * under 200 KB. A simple graphic may finish under 100 KB; that is left as-is.
 */
export declare function compressBlogImage(input: Buffer): Promise<CompressedBlogImage>;
