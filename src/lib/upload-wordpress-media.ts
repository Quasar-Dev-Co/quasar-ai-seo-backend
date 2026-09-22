export type WordPressMediaSite = {
  siteUrl: string;
  token: string;
};

export type UploadedWordPressMedia = {
  id: number;
  url: string;
};

export class WordPressMediaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WordPressMediaError";
  }
}

export async function uploadImageToWordPress(
  site: WordPressMediaSite,
  buffer: Buffer,
  filename: string,
  mimeType: string,
): Promise<UploadedWordPressMedia> {
  const response = await fetch(`${site.siteUrl.replace(/\/+$/, "")}/wp-json/quasar-ai-seo/v1/media`, {
    method: "POST",
    headers: {
      "X-Quasar-Token": site.token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      filename,
      mime_type: mimeType,
      data: buffer.toString("base64"),
    }),
  });

  if (response.status === 404) {
    throw new WordPressMediaError("Update the Quasar plugin on the WordPress site so generated images can be saved in its media library.");
  }

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new WordPressMediaError(text.slice(0, 240) || "Failed to save the image in the WordPress media library.");
  }

  const data = await response.json() as { id?: number; url?: string };
  if (!data.id || !data.url) {
    throw new WordPressMediaError("WordPress did not return the saved image.");
  }

  return { id: Number(data.id), url: data.url };
}
