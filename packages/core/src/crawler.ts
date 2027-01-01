import * as cheerio from "cheerio";
import robotsParserImport from "robots-parser";
import { errorText, fetchPage, USER_AGENT, type PageResponse } from "./net.ts";

const robotsParser = robotsParserImport as unknown as (url: string, txt: string) => { isAllowed(u: string, ua?: string): boolean | undefined; getSitemaps(): string[] };

export interface Page {
  url: string;
  status: number; // 0 = could not be reached
  error?: string;
  redirectTo?: string;
  isHtml: boolean;
  title: string | null;
  description: string | null;
  h1: string[];
  /** A part of the page is made in the browser, so its headings are not in this HTML. */
  inBrowser: boolean;
  /** Headings of the main content in order, without menus and footer. Empty text means an empty heading. */
  headings: { level: number; text: string }[];
  canonical: string | null;
  noindex: boolean;
  viewport: boolean;
  words: number;
  imagesMissingAlt: number;
  links: string[];
  /** Links in the main text, without menus and footer. */
  mainLinks: string[];
  schemaErrors: number;
  schemaTypes: string[];
  scripts: number;
  responseMs: number;
  lang: string | null;
  siteName: string | null;
  platform: string | null;
  excerpt: string;
}

const PLATFORMS: [RegExp, string][] = [[/\/wp-(content|includes)\//, "WordPress"], [/\/_next\/static\//, "Next.js"], [/\/_nuxt\//, "Nuxt"], [/cdn\.shopify\.com/, "Shopify"], [/static\.wixstatic\.com/, "Wix"], [/data-astro-|\/_astro\//, "Astro"], [/\/_app\/immutable\//, "SvelteKit"], [/<app-root|ng-version=/, "Angular"], [/csrfmiddlewaretoken/, "Django"]];

export interface CrawlResult {
  startUrl: string;
  pages: Page[];
  sitemapUrls: string[];
  sitemapFound: boolean;
  robotsBlocksSite: boolean;
  robotsTxt: string;
  robotsSkipped: number;
  truncated: boolean;
}

const bareHost = (h: string) => h.replace(/^www\./, "");
const SKIP = /\.(jpe?g|png|gif|webp|avif|svg|ico|css|js|mjs|json|pdf|zip|rar|mp4|mp3|webm|woff2?|ttf|xml|txt|docx?|xlsx?)$/i;

export function normalizeUrl(href: string, base: string): string | null {
  try {
    const u = new URL(href, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid)/i.test(k)) u.searchParams.delete(k);
    return u.href;
  } catch { return null; }
}

export function parsePage(r: PageResponse): Page {
  const isHtml = /html/.test(r.contentType);
  const base: Page = { url: r.url, status: r.status, redirectTo: r.location, isHtml, title: null, description: null, h1: [], headings: [], inBrowser: false, canonical: null, noindex: false, viewport: false, words: 0, imagesMissingAlt: 0, links: [], mainLinks: [], schemaErrors: 0, schemaTypes: [], scripts: 0, responseMs: r.ms, lang: null, siteName: null, platform: null, excerpt: "" };
  if (!isHtml || !r.body) return base;
  const $ = cheerio.load(r.body);
  const text = (s: string | undefined) => s?.replace(/\s+/g, " ").trim() || null;
  base.lang = text($("html").attr("lang"));
  base.siteName = text($('meta[property="og:site_name"]').attr("content"));
  base.platform = PLATFORMS.find(([re]) => re.test(r.body))?.[1] ?? null;
  base.inBrowser = r.body.includes("BAILOUT_TO_CLIENT_SIDE_RENDERING");
  base.title = text($("head > title").first().text());
  base.description = text($('meta[name="description" i]').attr("content"));
  base.h1 = $("h1").map((_, e) => text($(e).text()) ?? "").get().filter(Boolean);
  const canonical = $('link[rel="canonical" i]').attr("href");
  base.canonical = canonical ? normalizeUrl(canonical, r.url) : null;
  base.noindex = /noindex|none/i.test($('meta[name="robots" i], meta[name="googlebot" i]').map((_, e) => $(e).attr("content") ?? "").get().join(","));
  base.viewport = $('meta[name="viewport" i]').length > 0;
  base.imagesMissingAlt = $("img:not([alt])").length;
  const docBase = normalizeUrl($("base[href]").attr("href") ?? r.url, r.url) ?? r.url;
  base.links = [...new Set($("a[href]").map((_, e) => normalizeUrl($(e).attr("href")!, docBase)).get())];
  base.mainLinks = [...new Set($("a[href]").filter((_, e) => !$(e).closest("nav, header, footer, aside").length).map((_, e) => normalizeUrl($(e).attr("href")!, docBase)).get())];
  $('script[type="application/ld+json"]').each((_, e) => {
    try {
      const json = JSON.parse($(e).text());
      for (const item of [json].flat()) for (const n of item?.["@graph"] ?? [item]) if (n?.["@type"]) base.schemaTypes.push([n["@type"]].flat().join("/"));
    } catch { base.schemaErrors++; }
  });
  base.scripts = $("script[src]").length;
  $("script, style, noscript, template").remove();
  base.headings = $("h1, h2, h3, h4, h5, h6").filter((_, e) => !$(e).closest("nav, header, footer, aside, [hidden], [aria-hidden='true']").length || (e as { tagName: string }).tagName === "h1").map((_, e) => ({ level: Number((e as { tagName: string }).tagName[1]), text: (text($(e).text()) ?? text($(e).find("img[alt]").attr("alt")) ?? text($(e).attr("aria-label")) ?? "").slice(0, 120) })).get();
  base.excerpt = (text($("body").text()) ?? "").slice(0, 3000);
  base.words = ($("body").text().match(/[\p{L}\p{N}]+/gu) ?? []).length;
  return base;
}

/** Finds the live start URL, preferring https and following redirects such as example.com -> www.example.com. */
export async function findStart(domain: string): Promise<PageResponse> {
  let firstError: unknown;
  for (const scheme of ["https", "http"]) {
    try {
      let r = await fetchPage(`${scheme}://${domain}/`);
      for (let i = 0; r.location && i < 5; i++) r = await fetchPage(r.location);
      if (r.location) throw new Error("The home page redirects too many times");
      return r;
    } catch (e) { firstError ??= e; }
  }
  throw new Error(`Could not open ${domain}: ${errorText(firstError)}`);
}

export async function readSitemaps(urls: string[], sameSite: (u: string) => boolean): Promise<{ found: boolean; urls: string[]; /** Too large to read completely. */ capped: boolean }> {
  const queue = [...urls];
  const seen = new Set<string>();
  const pages = new Set<string>();
  let found = false;
  while (queue.length && seen.size < 20 && pages.size < 5000) {
    const url = queue.shift()!;
    if (seen.has(url) || !sameSite(url)) continue;
    seen.add(url);
    try {
      let r = await fetchPage(url);
      if (r.location && sameSite(r.location)) r = await fetchPage(r.location);
      if (r.status !== 200 || !/<(urlset|sitemapindex)/i.test(r.body)) continue;
      found = true;
      const $ = cheerio.load(r.body, { xml: true });
      $("sitemapindex > sitemap > loc").each((_, e) => { queue.push($(e).text().trim()); });
      $("urlset > url > loc").each((_, e) => { const u = normalizeUrl($(e).text().trim(), url); if (u && sameSite(u)) pages.add(u); });
    } catch { /* an unreadable sitemap counts as not found */ }
  }
  return { found, urls: [...pages], capped: queue.some((u) => !seen.has(u)) || pages.size >= 5000 };
}

/** The shortest way from the home page to every page, and the page that has the link. Pages no link leads to are left out. */
export function clickPaths(start: string, pages: Pick<Page, "url" | "links" | "redirectTo">[]): Map<string, { clicks: number; from: string | null }> {
  const at = new Map(pages.map((p) => [p.url, p])), out = new Map<string, { clicks: number; from: string | null }>([[start, { clicks: 0, from: null }]]), queue = [start];
  for (let url = queue.shift(); url !== undefined; url = queue.shift()) for (const l of at.get(url)?.links ?? []) {
    // A link to an old address leads to the page behind it.
    let to = l; for (let i = 0; i < 5 && at.get(to)?.redirectTo; i++) to = at.get(to)!.redirectTo!;
    if (!at.has(to) || out.has(to)) continue;
    out.set(to, { clicks: out.get(url)!.clicks + 1, from: url }); queue.push(to);
  }
  return out;
}

export async function crawlSite(domain: string, maxPages: number, log: (m: string) => unknown = () => {}): Promise<CrawlResult> {
  const start = await findStart(domain);
  if ([401, 403, 429].includes(start.status)) throw new Error(`The website refused the crawler (status ${start.status}). Allow "RankPilotBot" in the firewall or CDN.`);
  const origin = new URL(start.url).origin;
  const host = bareHost(new URL(start.url).host);
  const sameSite = (u: string) => { try { return bareHost(new URL(u).host) === host; } catch { return false; } };

  let robotsTxt = "";
  try {
    const r = await fetchPage(`${origin}/robots.txt`);
    if (r.status === 200 && !/html/.test(r.contentType)) robotsTxt = r.body;
  } catch { /* no robots.txt means everything is allowed */ }
  const robots = robotsParser(`${origin}/robots.txt`, robotsTxt);
  const allowed = (u: string) => robots.isAllowed(u, USER_AGENT) !== false;

  const sitemap = await readSitemaps([...robots.getSitemaps(), `${origin}/sitemap.xml`], sameSite);
  log(`Start page ${start.url}; ${sitemap.urls.length} URLs in sitemap`);

  const pages: Page[] = [];
  const queued = new Set<string>();
  const queue: string[] = [];
  let robotsSkipped = 0;
  const enqueue = (u: string | null | undefined) => {
    if (!u || queued.has(u) || !sameSite(u) || SKIP.test(new URL(u).pathname)) return;
    queued.add(u);
    if (allowed(u)) queue.push(u); else robotsSkipped++;
  };
  const startUrl = normalizeUrl(start.url, start.url)!;
  enqueue(startUrl);

  const visit = async (url: string) => {
    let page: Page;
    try { page = parsePage(await fetchPage(url)); }
    catch (e) { page = { ...parsePage({ url, status: 0, contentType: "", body: "", ms: 0 }), error: errorText(e) }; }
    pages.push(page);
    enqueue(page.redirectTo && normalizeUrl(page.redirectTo, url));
    page.links.forEach(enqueue);
    if (pages.length % 25 === 0) log(`${pages.length} pages crawled`);
  };

  // Links are followed first, then sitemap URLs that no page links to.
  for (const source of ["links", "sitemap"]) {
    if (source === "sitemap") sitemap.urls.forEach(enqueue);
    while (queue.length && pages.length < maxPages) {
      const batch = queue.splice(0, Math.min(4, maxPages - pages.length));
      await Promise.all(batch.map(visit));
    }
  }
  return { startUrl, pages, sitemapUrls: sitemap.urls, sitemapFound: sitemap.found, robotsTxt: robotsTxt.slice(0, 20_000), robotsBlocksSite: robotsParser(`${origin}/robots.txt`, robotsTxt).isAllowed(startUrl, "Googlebot") === false, robotsSkipped, truncated: queue.length > 0 };
}
