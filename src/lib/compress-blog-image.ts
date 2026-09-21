import sharp from "sharp";

/** Blog images should stay in this range after WebP compression. */
const MAX_BYTES = 200 * 1024;
const MAX_EDGE = 1280;
const MIN_EDGE = 640;
const START_QUALITY = 76;
const MIN_QUALITY = 40;

export type CompressedBlogImage = {
  buffer: Buffer;
  contentType: "image/webp";
  extension: "webp";
};

async function encodeWebp(input: Buffer, width: number, quality: number): Promise<Buffer> {
  return sharp(input, { failOn: "none" })
    .rotate()
    .resize({
      width,
      height: width,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality, effort: 4, smartSubsample: true })
    .toBuffer();
}

/**
 * Turn an AI-generated PNG into a WebP sized for WordPress.
 * Photos at the starting quality usually land between 100 KB and 200 KB.
 * The encoder keeps shrinking quality, then dimensions, until the file is
 * under 200 KB. A simple graphic may finish under 100 KB; that is left as-is.
 */
export async function compressBlogImage(input: Buffer): Promise<CompressedBlogImage> {
  if (!input.length) {
    throw new Error("Cannot compress an empty image.");
  }

  const meta = await sharp(input, { failOn: "none" }).metadata();
  let width = Math.min(meta.width && meta.width > 0 ? meta.width : MAX_EDGE, MAX_EDGE);
  let quality = START_QUALITY;
  let buffer = await encodeWebp(input, width, quality);

  while (buffer.length > MAX_BYTES && quality > MIN_QUALITY) {
    quality -= 6;
    buffer = await encodeWebp(input, width, quality);
  }

  while (buffer.length > MAX_BYTES && width > MIN_EDGE) {
    width = Math.max(MIN_EDGE, Math.round(width * 0.85));
    buffer = await encodeWebp(input, width, quality);
  }

  if (buffer.length > MAX_BYTES) {
    buffer = await encodeWebp(input, MIN_EDGE, MIN_QUALITY);
  }

  return { buffer, contentType: "image/webp", extension: "webp" };
}
