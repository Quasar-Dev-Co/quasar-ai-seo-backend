import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { fileURLToPath } from "node:url";

import * as cheerio from "cheerio";
import sharp, { type OverlayOptions } from "sharp";

import { env } from "../../config/env.js";
import { IMAGE_STYLE_SUFFIX } from "../../lib/blog-images.js";
import { generateOpenAiImage, logoAsPng } from "../../lib/openai-image.js";
import { prisma } from "../../lib/prisma.js";
import { getObject } from "../../lib/storage.js";
import { hostOf, pathOf } from "./portal.live.js";
import type { Lang, Occasion } from "./portal.occasions.js";

// What a greeting card needs to know about a website, and the card itself: AI makes the background
// without any text, and every letter is set here, so nothing can be misspelled.

// ─── About the website ───

export type SiteFacts = {
  /** Where this came from: a brand profile, the homepage, or only the name (the homepage could not be read). */
  source: "branding" | "website" | "name";
  name: string;
  /** The logo in file storage. */
  logoKey: string | null;
  color: string | null;
  industry: string | null;
  about: string | null;
  readAt: string;
};

type Site = { name: string; url: string };

const clean = (text: string | undefined | null, max: number) => text?.replace(/\s+/g, " ").trim().slice(0, max).trim() || null;
const looksLikeAddress = (name: string) => /^[^\s]+\.[a-z]{2,}(\/.*)?$/i.test(name);
/** "Company | Slogan" is a page title, not a name. */
const presentable = (name: string | null | undefined): name is string => !!name && name.length <= 60 && !looksLikeAddress(name) && !/ [|–—•] /.test(name);
const hex = (value: string | undefined | null) => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value?.trim() ?? "");
  return m ? `#${m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1]}`.toLowerCase() : null;
};

const PRIVATE_V4 = /^(0|10|127)\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^192\.168\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^(22[4-9]|2[3-5]\d)\./;
const isPrivate = (ip: string) => {
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  return v4 ? PRIVATE_V4.test(v4) : /^(::1?$|f[cd]|fe[89ab]|ff)/i.test(ip);
};

/** A page or picture from the internet. A page can point anywhere, so addresses inside our own network are refused. */
async function publicFile(address: string, maxBytes: number, accept: string): Promise<{ body: Buffer; url: string }> {
  let url = new URL(address);
  for (let hop = 0; hop < 5; hop++) {
    if (!/^https?:$/.test(url.protocol)) throw new Error("Not a web address.");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
    if (!ips.length || ips.some(isPrivate)) throw new Error("Not a public address.");
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: { Accept: accept, "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36" },
    });
    const next = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (next) { await response.body?.cancel(); url = new URL(next, url); continue; }
    if (!response.ok || !response.body) throw new Error(`The website answered ${response.status}.`);
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.length;
      if (size > maxBytes) throw new Error("The file is too large.");
      parts.push(Buffer.from(part));
    }
    return { body: Buffer.concat(parts), url: url.href };
  }
  throw new Error("Too many redirects.");
}

const keyOf = (url: string) => hostOf(url) + pathOf(url);

async function brandOf(site: Site) {
  const host = hostOf(site.url);
  const brands = (await prisma.branding.findMany({ where: { website: { contains: host, mode: "insensitive" } }, orderBy: { updatedAt: "desc" } }))
    .filter((b) => hostOf(b.website) === host);
  // The one for exactly this page first, then one with a logo.
  const score = (b: (typeof brands)[number]) => (keyOf(b.website) === keyOf(site.url) ? 2 : 0) + (b.logoUrl ? 1 : 0);
  return brands.sort((a, b) => score(b) - score(a))[0];
}

/** Name, logo, colour and business of a website. `saveLogo` keeps a logo from the website and gives its storage key. */
export async function readSiteFacts(site: Site, saveLogo: (png: Buffer) => Promise<string>): Promise<{ facts: SiteFacts; problem?: string }> {
  const readAt = new Date().toISOString();
  const brand = await brandOf(site);
  if (brand) {
    // Brand profiles are often saved as "companyname"; then the name the client sees in the portal is better.
    const sloppy = !/[A-Z\s]/.test(brand.companyName);
    const file = brand.logoUrl?.split("/").pop();
    return { facts: {
      source: "branding",
      name: sloppy && presentable(site.name) ? site.name : brand.companyName.trim(),
      logoKey: file ? `${env.AWS_S3_LOGOS_PREFIX}${file}` : null,
      color: hex(brand.defaultColor), industry: clean(brand.industry, 100), about: clean(brand.description, 300), readAt,
    } };
  }
  try {
    const page = await publicFile(site.url, 5_000_000, "text/html,application/xhtml+xml");
    const $ = cheerio.load(page.body.toString("utf8"));
    const meta = (key: string) => $(`meta[property="${key}"], meta[name="${key}"]`).first().attr("content");
    const title = clean($("head > title").first().text(), 200);
    const name = [clean(meta("og:site_name"), 60), site.name, title?.split(/ [|–—•-] /)[0]].find(presentable) ?? site.name;
    let logoKey: string | null = null;
    // Largest first; a favicon of 32 pixels would only be a blur on the card.
    const icons = $('link[rel~="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"], link[rel~="icon"]').toArray().map((el) => {
      const rel = $(el).attr("rel") ?? "", href = $(el).attr("href") ?? "";
      return { href, size: Number(/(\d+)x\d+/.exec($(el).attr("sizes") ?? "")?.[1]) || (/apple/.test(rel) ? 180 : /\.svg(\?|$)/.test(href) ? 512 : 0) };
    }).filter((icon) => icon.href && !icon.href.startsWith("data:")).sort((a, b) => b.size - a.size);
    for (const icon of icons.slice(0, 3)) {
      try {
        const png = await logoAsPng((await publicFile(new URL(icon.href, page.url).href, 3_000_000, "image/*")).body);
        if (!png || ((await sharp(png).metadata()).width ?? 0) < 64) continue;
        logoKey = await saveLogo(png);
        break;
      } catch { /* try the next one */ }
    }
    return { facts: {
      source: "website", name, logoKey, color: hex(meta("theme-color")), industry: null,
      about: clean([title, meta("description") ?? meta("og:description")].filter(Boolean).join(". "), 300), readAt,
    } };
  } catch (error) {
    return {
      facts: { source: "name", name: site.name, logoKey: null, color: null, industry: null, about: null, readAt },
      problem: error instanceof Error ? error.message : String(error),
    };
  }
}

// ─── Colours ───

type Rgb = [number, number, number];
const rgb = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as Rgb;
const css = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: Rgb, b: Rgb, part: number) => a.map((v, i) => v + (b[i] - v) * part) as Rgb;
const light = (c: Rgb) => c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const GOLD = "#f2c66d";

/** The same colour, lighter until it is easy to read on the dark background; still a clear colour, not a pale one. */
function brighter(color: Rgb): Rgb {
  const [r, g, b] = color.map((v) => v / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), range = max - min;
  if (!range) return color;
  const hue = 60 * (max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4);
  const at = (l: number) => {
    const a = 0.9 * Math.min(l, 1 - l);
    return [0, 8, 4].map((n) => { const k = (n + hue / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }) as Rgb;
  };
  let l = Math.max(0.5, (max + min) / 2);
  while (light(at(l)) < 0.32) l += 0.02;
  return at(l);
}

/** The brand colour as it is, for shapes; lighter where needed, for letters on the dark background. White, grey and black are no brand colour. */
function colours(color: string | null) {
  const own = color && Math.max(...rgb(color)) - Math.min(...rgb(color)) > 30 ? rgb(color) : null;
  const letters = own ?? rgb(GOLD);
  return { bar: css(letters), letters: css(light(letters) < 0.32 ? brighter(letters) : letters), shade: css(mix(own ?? [24, 32, 58], [5, 7, 16], 0.84)) };
}

// ─── The card ───

export const CARD = { width: 1200, height: 630 };
const LEFT = 64, TEXT_WIDTH = 690;
const FONTS = fileURLToPath(new URL("../../assets/fonts/", import.meta.url));
type Weight = "ExtraBold" | "SemiBold" | "Medium";
type Block = { png: Buffer; width: number; height: number; gap: number };

async function letters(text: string, weight: Weight, size: number, color: string, gap: number, smallest = size * 0.6): Promise<Block> {
  const draw = async (px: number, wrap?: number) => {
    const safe = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const { data, info } = await sharp({ text: {
      text: `<span foreground="${color}">${safe}</span>`, font: `Montserrat ${weight} ${px}`, fontfile: `${FONTS}Montserrat-${weight}.ttf`, dpi: 72, rgba: true, ...(wrap && { width: wrap }),
    } }).png().toBuffer({ resolveWithObject: true });
    return { png: data, width: info.width, height: info.height, gap };
  };
  const block = await draw(size);
  if (block.width <= TEXT_WIDTH) return block;
  const fitting = Math.floor(size * (TEXT_WIDTH / block.width));
  return fitting >= smallest ? draw(fitting) : draw(Math.round(smallest), TEXT_WIDTH);
}

/** The logo on a rounded plate it is readable on: its own background, dark behind a white logo, otherwise white. */
async function logoPlate(logo: Buffer, shade: string, gap: number): Promise<Block | null> {
  const png = await logoAsPng(logo);
  if (!png) return null;
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let seen = 0, white = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128) { seen++; if (light([data[i], data[i + 1], data[i + 2]]) > 0.8) white++; }
  if (!seen) return null;
  const corners = [0, info.width - 1, info.width * (info.height - 1), info.width * info.height - 1].map((p) => data.subarray(p * 4, p * 4 + 4));
  const solid = corners.every((c) => c[3] > 250);
  const plate = solid ? css([corners[0][0], corners[0][1], corners[0][2]]) : white / seen > 0.7 ? shade : "#ffffff";
  const cut = await sharp(png).trim().toBuffer().catch(() => png); // an empty border makes a logo look tiny
  const mark = await sharp(cut).resize({ width: 250, height: 76, fit: "inside" }).png().toBuffer({ resolveWithObject: true });
  const width = mark.info.width + 40, height = mark.info.height + 28;
  return {
    png: await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="16" fill="${plate}"/></svg>`))
      .composite([{ input: mark.data, left: 20, top: 14 }]).png().toBuffer(),
    width, height, gap,
  };
}

/** Puts the text, logo and brand colour on the background. */
export async function composeCard(opts: { scene: Buffer; facts: SiteFacts; logo: Buffer | null; occasion: Occasion; lang: Lang }): Promise<Buffer> {
  const { width, height } = CARD;
  const { headline, wish } = opts.occasion.text[opts.lang];
  const look = colours(opts.facts.color);
  const name = opts.facts.name.length > 80 ? `${opts.facts.name.slice(0, 79).trimEnd()}…` : opts.facts.name;
  const blocks = (await Promise.all([
    opts.logo ? logoPlate(opts.logo, look.shade, 34) : null,
    letters(headline[0], "ExtraBold", 80, "#ffffff", 16),
    letters(headline[1], "ExtraBold", 120, look.letters, 36),
    letters(name, "SemiBold", 38, "#ffffff", 20, 28),
    letters(wish, "Medium", 30, "#e8ecf4", 0),
  ])).filter((b): b is Block => !!b);
  const sign = await letters("— Team QuasarAISEO", "Medium", 24, "#e8ecf4", 0);
  const signTop = height - 46 - sign.height;
  const tall = blocks.reduce((sum, b, i) => sum + b.height + (i < blocks.length - 1 ? b.gap : 0), 0);
  let top = Math.max(36, Math.round((signTop - 20 - tall) / 2) + 12);
  const shade = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs>
    <linearGradient id="g"><stop offset="0" stop-color="${look.shade}" stop-opacity=".94"/><stop offset=".45" stop-color="${look.shade}" stop-opacity=".8"/><stop offset=".85" stop-color="${look.shade}" stop-opacity="0"/></linearGradient></defs>
    <rect width="${width}" height="${height}" fill="url(#g)"/><rect width="14" height="${height}" fill="${look.bar}"/></svg>`);
  const layers: OverlayOptions[] = [{ input: shade, left: 0, top: 0 }];
  for (const block of blocks) {
    layers.push({ input: block.png, left: LEFT, top });
    top += block.height + block.gap;
  }
  layers.push({ input: sign.png, left: LEFT, top: signTop });
  return sharp(opts.scene, { failOn: "none" }).resize({ width, height, fit: "cover", position: "right" }).composite(layers).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}

/** The background: the occasion, in the world of this business. Its name is left out, or AI would try to write it. */
export function scenePrompt(occasion: Occasion, facts: SiteFacts): string {
  const about = facts.about?.split(facts.name).join("the business") ?? null;
  return [
    `Background for a premium greeting card. ${occasion.scene}.`,
    facts.industry && `The business: ${facts.industry}.`,
    about && `About it: ${about}`,
    facts.industry || about ? "Set the scene in a place that suits this business, shown through architecture, landscape or objects." : "Set the scene above an elegant city skyline by the water.",
    facts.color && `Let the colour ${facts.color} return in the lights and fireworks.`,
    "Wide landscape. The left half is dark, calm and empty; everything of interest is on the right half. Clean and uncluttered. No people in close-up and no faces.",
    "No logos, signs, banners, number plates, screens, clocks or packaging, and no fireworks in the shape of letters or numbers.",
    IMAGE_STYLE_SUFFIX.trim(),
  ].filter(Boolean).join(" ");
}

export async function makeCard(opts: { apiKey: string; occasion: Occasion; lang: Lang; facts: SiteFacts }): Promise<Buffer> {
  const { facts, occasion, lang } = opts;
  const [scene, logo] = await Promise.all([
    // The logo is not given to the AI: it is placed on the card as it is.
    generateOpenAiImage({ apiKey: opts.apiKey, prompt: scenePrompt(occasion, facts), size: "1536x1024" }),
    facts.logoKey ? getObject(facts.logoKey) : null,
  ]);
  return composeCard({ scene, facts, logo: logo?.body ?? null, occasion, lang });
}
