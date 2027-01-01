import type { CrawlResult, Page } from "./crawler.ts";

export type Severity = "critical" | "high" | "medium" | "low";
export interface Finding { type: string; url: string; severity: Severity; title: string; evidence: string; fix: string }

const list = (urls: string[], n = 3) => urls.slice(0, n).join(", ") + (urls.length > n ? ` and ${urls.length - n} more` : "");

/** Problems in the order of the headings. Google uses them to understand a page, and screen readers use them to move around. */
export function headingProblems(all: { level: number; text: string }[]): Pick<Finding, "type" | "title" | "evidence" | "fix">[] {
  const out: Pick<Finding, "type" | "title" | "evidence" | "fix">[] = [], h1 = all.filter((h) => h.level === 1 && h.text), full = all.filter((h) => h.text), empty = all.length - full.length;
  if (h1.length > 1) out.push({ type: "multiple_h1", title: "More than one main heading (H1)", evidence: `${h1.length} H1 headings: ${list(h1.map((h) => `"${h.text}"`))}`, fix: "Keep the H1 that says what the page is about, and make the others H2. Keep how they look." });
  const jumps = full.flatMap((h, i) => (i && h.level > full[i - 1].level + 1 ? [`"${h.text}" is H${h.level} right after an H${full[i - 1].level}`] : []));
  if (jumps.length) out.push({ type: "heading_order", title: "Headings skip a level", evidence: list(jumps), fix: "Use the next level down, such as H2 and then H3. Change only the heading tags and keep how they look." });
  if (empty) out.push({ type: "empty_heading", title: "Empty heading", evidence: `${empty} heading(s) without text`, fix: "Remove the empty heading, or use a normal element when it is only for spacing." });
  return out;
}

/** Rule-based checks. Every finding comes from something the crawler actually saw. */
export function auditSite(c: CrawlResult): Finding[] {
  const out: Finding[] = [];
  const add = (type: string, url: string, severity: Severity, title: string, evidence: string, fix: string) => out.push({ type, url, severity, title, evidence, fix });
  const byUrl = new Map(c.pages.map((p) => [p.url, p]));
  const linkedFrom = new Map<string, string[]>();
  for (const p of c.pages) for (const l of p.links) if (l !== p.url) linkedFrom.set(l, [...(linkedFrom.get(l) ?? []), p.url]);
  const inSitemap = new Set(c.sitemapUrls);

  if (c.robotsBlocksSite) add("robots_blocks_site", c.startUrl, "critical", "robots.txt blocks Google from the home page", "robots.txt disallows Googlebot for the home page", "Remove the Disallow rule that covers public pages.");
  if (!c.startUrl.startsWith("https://")) add("no_https", c.startUrl, "high", "Website does not use HTTPS", `The home page opened at ${c.startUrl}`, "Install a TLS certificate and redirect HTTP to HTTPS.");
  if (!c.sitemapFound) add("missing_sitemap", c.startUrl, "medium", "No XML sitemap found", "Checked robots.txt and /sitemap.xml", "Publish a sitemap.xml and list it in robots.txt.");

  for (const p of c.pages) {
    const from = linkedFrom.get(p.url) ?? [];
    const source = from.length ? `Linked from ${list(from)}` : inSitemap.has(p.url) ? "Listed in the sitemap" : "Found during the crawl";
    const home = p.url === c.startUrl;
    if (p.status === 0) { add("unreachable", p.url, home ? "critical" : "high", "Page could not be opened", `${p.error}. ${source}`, "Check the server and the URL."); continue; }
    if (p.status >= 500) { add("server_error", p.url, "critical", `Server error ${p.status}`, source, "Check the server logs for this URL and fix the error."); continue; }
    if (p.status === 404 || p.status === 410) { add("broken_link", p.url, home ? "critical" : "high", `Broken page (${p.status})`, source, "Update or remove the links to it, or restore the page."); continue; }
    if (p.redirectTo) {
      if (from.length) add("link_to_redirect", p.url, "low", "Internal links point to a redirect", `Redirects to ${p.redirectTo}. ${source}`, `Link directly to ${p.redirectTo}.`);
      continue;
    }
    if (p.status !== 200 || !p.isHtml) continue;
    if (p.noindex) {
      if (inSitemap.has(p.url) || home) add("noindex", p.url, home ? "critical" : "high", "Page is hidden from Google (noindex)", home ? "The home page has a noindex tag" : "Has a noindex tag but is listed in the sitemap", "Remove noindex if the page should rank, or remove it from the sitemap.");
      continue; // other on-page checks do not matter for a page kept out of search
    }
    if (p.responseMs > 2000) add("slow_response", p.url, "medium", "Slow server response", `Took ${(p.responseMs / 1000).toFixed(1)} s to respond (one measurement)`, "Add caching or speed up the server code and database queries.");
    if (p.canonical) {
      const target = byUrl.get(p.canonical);
      if (target && (target.status !== 200)) add("bad_canonical", p.url, "high", "Canonical points to a page that does not load normally", `${p.canonical} returns ${target.status || "no response"}`, "Point the canonical at the final, working URL.");
    }
    if (p.canonical && p.canonical !== p.url) continue; // a declared duplicate; checked at its canonical URL
    if (!p.title) add("missing_title", p.url, "high", "Missing page title", "No <title> in the HTML", "Add a unique title that describes the page.");
    else if (p.title.length > 65) add("long_title", p.url, "low", "Title may be cut off in search results", `${p.title.length} characters: "${p.title}"`, "Shorten the title to about 60 characters.");
    if (!p.description) add("missing_description", p.url, "medium", "Missing meta description", "No description meta tag", "Add a unique summary of the page.");
    if (!p.h1.length && !p.inBrowser) add("missing_h1", p.url, "medium", "Missing main heading (H1)", "No H1 in the HTML", "Add one clear H1.");
    for (const h of headingProblems(p.headings)) add(h.type, p.url, "low", h.title, h.evidence, h.fix);
    if (!p.viewport) add("missing_viewport", p.url, "medium", "No mobile viewport tag", "The viewport meta tag is missing", 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.');
    if (p.words < 50 && p.scripts > 0) add("js_rendered", p.url, "medium", "Almost no text in the HTML", `${p.words} words before JavaScript runs`, "Use server-side rendering so search engines get the content immediately. Other content checks may be inaccurate for this page.");
    else if (p.words < 150) add("thin_content", p.url, "low", "Very little text", `${p.words} words, including menus and footer`, "Add useful information if this page is meant to rank.");
    if (p.imagesMissingAlt) add("missing_alt", p.url, "low", "Images without alt text", `${p.imagesMissingAlt} image(s) have no alt attribute`, 'Describe meaningful images; use alt="" for decorative ones.');
    if (p.schemaErrors) add("invalid_schema", p.url, "medium", "Structured data has invalid JSON", `${p.schemaErrors} JSON-LD block(s) could not be read`, "Fix the JSON syntax and test it with Google's Rich Results Test.");
    if (!home && !c.truncated && inSitemap.has(p.url) && !from.length) add("orphan_page", p.url, "medium", "No internal links to this page", "It is in the sitemap, but no crawled page links to it", "Link to it from a related page or menu.");
  }

  const live = c.pages.filter((p) => p.status === 200 && p.isHtml && !p.noindex && (!p.canonical || p.canonical === p.url));
  for (const [field, severity, label] of [["title", "medium", "Title"], ["description", "low", "Meta description"]] as const) {
    const groups = new Map<string, Page[]>();
    for (const p of live) if (p[field]) groups.set(p[field]!, [...(groups.get(p[field]!) ?? []), p]);
    for (const [value, g] of groups) if (g.length > 1) for (const p of g) add(`duplicate_${field}`, p.url, severity, `${label} is used on ${g.length} pages`, `"${value}" is also on ${list(g.filter((x) => x !== p).map((x) => x.url))}`, `Write a unique ${label.toLowerCase()} for each page.`);
  }
  return out;
}
