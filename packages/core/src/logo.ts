import * as cheerio from "cheerio";
import { fetchBytes, fetchPage } from "./net.ts";

export interface Logo { type: string; data: Buffer }
const MAX_BYTES = 1_000_000;

/** The website's own icons, sharpest first. These are square, so they suit a small tile. */
export function iconLinks(html: string, pageUrl: string): string[] {
  const $ = cheerio.load(html);
  const found = $("link[rel][href]").toArray().flatMap((el) => {
    const rel = ($(el).attr("rel") ?? "").toLowerCase().split(/\s+/), href = $(el).attr("href")!;
    const apple = rel.some((r) => r.startsWith("apple-touch-icon"));
    if (!apple && !rel.includes("icon")) return [];
    const size = parseInt($(el).attr("sizes") ?? "", 10) || (/\.svg(\?|$)/i.test(href) ? 170 : apple ? 180 : 16);
    try { return [{ url: new URL(href, pageUrl).href, size }]; } catch { return []; }
  }).filter((x) => /^https?:/.test(x.url)).sort((a, b) => b.size - a.size);
  return [...new Set([...found.map((x) => x.url), new URL("/apple-touch-icon.png", pageUrl).href, new URL("/favicon.ico", pageUrl).href])].slice(0, 6);
}

const fetchImage = (url: string): Promise<Logo | null> => fetchBytes(url, "image/*", /^image\//, MAX_BYTES);

async function findLogo(domain: string): Promise<Logo | null> {
  let page = await fetchPage(`https://${domain}/`).catch(() => fetchPage(`http://${domain}/`));
  for (let i = 0; page.location && i < 5; i++) page = await fetchPage(page.location);
  for (const url of iconLinks(page.body, page.url)) {
    const logo = await fetchImage(url).catch(() => null);
    if (logo) return logo;
  }
  return null;
}

const cache = new Map<string, { until: number; logo: Promise<Logo | null> }>();
/** Null when the website has no logo or cannot be reached. Kept for a day, or ten minutes when nothing was found. */
export function siteLogo(domain: string): Promise<Logo | null> {
  const hit = cache.get(domain);
  if (hit && hit.until > Date.now()) return hit.logo;
  const entry = { until: Date.now() + 86_400_000, logo: findLogo(domain).catch(() => null) };
  cache.set(domain, entry);
  entry.logo.then((l) => { if (!l) entry.until = Date.now() + 600_000; });
  return entry.logo;
}
