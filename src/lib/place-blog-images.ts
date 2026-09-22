export type PlacedImage = {
  placement: string;
  url: string;
  mediaId?: number;
};

export function extractSectionHeadings(html: string): string[] {
  const headings: string[] = [];
  const pattern = /<h2\b[^>]*>([\s\S]*?)<\/h2>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    const text = match[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!text) continue;
    headings.push(text);
  }
  return headings;
}

export function buildSectionImagePrompts(title: string, headings: string[], postType: "post" | "page") {
  const subject = title.trim() || "this topic";
  const pageNote = postType === "page"
    ? " Show the brand logo in the scene. Do not render any words, letters, numbers, headlines, captions, or labels."
    : " Describe a photographic scene only.";
  const prompts = [
    {
      placement: "featured",
      prompt: `Editorial photograph for a ${postType} about "${subject}". One clear subject that matches this title. Natural lighting. Not a collage, screenshot, or user-interface mockup.${pageNote}`,
    },
  ];
  headings.slice(0, 4).forEach((heading, index) => {
    prompts.push({
      placement: `after-section-${index + 1}`,
      prompt: `A different editorial photograph for the section about ${heading}, inside a ${postType} about "${subject}". Use a different subject and setting from the title image and from the other sections. Not a collage, screenshot, or user-interface mockup.${pageNote}`,
    });
  });
  return prompts;
}

function figureTag(image: PlacedImage): string {
  const id = image.mediaId || "generated";
  return `<figure class="wp-block-image"><img src="${image.url}" alt="" class="wp-image-${id}" /></figure>`;
}

function introInsertIndex(body: string): number {
  const h2 = body.search(/<h2\b/i);
  const intro = h2 === -1 ? body : body.slice(0, h2);
  const paragraph = intro.lastIndexOf("</p>");
  if (paragraph !== -1) return paragraph + 4;
  return 0;
}

function sectionInsertIndex(body: string, sectionNumber: number): number {
  const headings = [...body.matchAll(/<h2\b/gi)];
  const next = headings[sectionNumber];
  if (next?.index !== undefined) return next.index;
  const current = headings[sectionNumber - 1];
  if (current?.index !== undefined) {
    const script = body.indexOf("<script", current.index);
    return script === -1 ? body.length : script;
  }
  return body.length;
}

/**
 * Featured image goes at the end of the intro. Each section image goes at the
 * end of that section, before the next heading, so images are not stacked.
 */
export function insertImagesIntoBody(body: string, images: PlacedImage[]): string {
  const intro = images.find((image) => image.placement === "featured")
    || images.find((image) => image.placement === "after-intro");
  const sections = new Map<number, PlacedImage>();
  for (const image of images) {
    const match = image.placement.match(/after-section-(\d+)/);
    if (!match) continue;
    sections.set(parseInt(match[1], 10), image);
  }

  const spots: Array<{ index: number; html: string }> = [];
  if (intro) spots.push({ index: introInsertIndex(body), html: figureTag(intro) });
  for (const [sectionNumber, image] of sections) {
    spots.push({ index: sectionInsertIndex(body, sectionNumber), html: figureTag(image) });
  }
  spots.sort((a, b) => b.index - a.index);

  let updated = body;
  for (const spot of spots) {
    updated = `${updated.slice(0, spot.index)}\n${spot.html}\n${updated.slice(spot.index)}`;
  }
  return updated;
}
