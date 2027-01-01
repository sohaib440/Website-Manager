import type { Prisma, Website } from "@prisma/client";
import { today } from "./dates.ts";
import { db } from "./db.ts";
import { googleCall } from "./google.ts";
import { errorText } from "./net.ts";

export const INDEX = "google-index";
/** Google answers 2,000 of these questions a day for each website. The rest of the pages follow the next day. */
const PAGES_A_DAY = 600, AT_ONCE = 6;

export interface IndexedPage { url: string; state: "in" | "out" | "error"; reason: string; /** What Google last did with the page. */ crawledAt: string | null; canonical: string | null; rich: string[]; checkedAt: string }
export interface SitemapState { url: string; readAt: string | null; submittedAt: string | null; pending: boolean; errors: number; warnings: number; pages: number }
export interface IndexReport { pages: IndexedPage[]; sitemaps: SitemapState[]; history: { date: string; in: number; checked: number }[]; total: number; problem: string | null }

interface Inspection { inspectionResult?: { indexStatusResult?: { verdict?: string; coverageState?: string; lastCrawlTime?: string; googleCanonical?: string; userCanonical?: string }; richResultsResult?: { detectedItems?: { richResultType?: string }[] } } }
export function readInspection(url: string, r: Inspection, now: string): IndexedPage {
  const s = r.inspectionResult?.indexStatusResult ?? {}, same = (a: string) => a.replace(/\/$/, "");
  return {
    url, state: s.verdict === "PASS" ? "in" : s.verdict === "FAIL" ? "error" : "out", reason: s.coverageState || "Google gave no reason", crawledAt: s.lastCrawlTime ?? null,
    canonical: s.googleCanonical && same(s.googleCanonical) !== same(url) ? s.googleCanonical : null,
    rich: [...new Set((r.inspectionResult?.richResultsResult?.detectedItems ?? []).flatMap((i) => (i.richResultType ? [i.richResultType] : [])))], checkedAt: now,
  };
}

interface RawSitemap { path: string; lastSubmitted?: string; lastDownloaded?: string; isPending?: boolean; errors?: string; warnings?: string; contents?: { submitted?: string }[] }
/** Google also sends an "indexed" number here, but it is always 0, so it is not used. */
export const readSitemap = (s: RawSitemap): SitemapState => ({ url: s.path, readAt: s.lastDownloaded ?? null, submittedAt: s.lastSubmitted ?? null, pending: !!s.isPending, errors: Number(s.errors ?? 0), warnings: Number(s.warnings ?? 0), pages: (s.contents ?? []).reduce((a, c) => a + Number(c.submitted ?? 0), 0) });

/** Pages that were never checked come first, then those checked longest ago. */
export function oldestFirst(urls: string[], old: IndexedPage[], max = PAGES_A_DAY): string[] {
  const at = new Map(old.map((p) => [p.url, p.checkedAt]));
  return [...urls].sort((a, b) => (at.get(a) ?? "").localeCompare(at.get(b) ?? "")).slice(0, max);
}

/** Asks Google about every page: is it in the index, and why not. */
export async function checkIndex(w: Website, log: (m: string) => unknown): Promise<string | { skipped: string }> {
  if (!w.gscProperty || !w.googleConnectionId) return { skipped: "Search Console is not connected for this website" };
  const [crawl, saved] = await Promise.all([
    db.crawlRun.findFirst({ where: { websiteId: w.id, status: "completed" }, orderBy: { createdAt: "desc" }, include: { pages: { where: { status: 200 }, select: { url: true, data: true } } } }),
    db.research.findFirst({ where: { websiteId: w.id, kind: INDEX }, orderBy: { createdAt: "desc" } }),
  ]);
  // Google only answers for addresses inside the connected property.
  const inside = (u: string) => (w.gscProperty!.startsWith("sc-domain:") || u.startsWith(w.gscProperty!));
  const urls = [...new Set((crawl?.pages ?? []).filter((p) => !(p.data as { redirectTo?: string | null }).redirectTo).map((p) => p.url))].filter(inside);
  if (!urls.length) return { skipped: "The website has not been read yet" };
  const old = saved?.data as unknown as IndexReport | undefined, known = new Map((old?.pages ?? []).filter((p) => urls.includes(p.url)).map((p) => [p.url, p]));
  const sitemaps = (await googleCall<{ sitemap?: RawSitemap[] }>(w.googleConnectionId, "Search Console", `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(w.gscProperty)}/sitemaps`)).sitemap?.map(readSitemap) ?? [];
  const queue = oldestFirst(urls, [...known.values()]);
  let done = 0, problem: string | null = null;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let url = queue.shift(); url && !problem; url = queue.shift()) {
      try { known.set(url, readInspection(url, await googleCall<Inspection>(w.googleConnectionId!, "Search Console", "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", { inspectionUrl: url, siteUrl: w.gscProperty }), new Date().toISOString())); done++; }
      catch (e) { problem = errorText(e); }
    }
  }));
  if (!done) throw new Error(problem ?? "Google answered for no page");
  await log(`Google answered for ${done} pages`);
  if (problem) await log(`Stopped early: ${problem}`);
  const pages = [...known.values()].sort((a, b) => a.url.localeCompare(b.url)), inGoogle = pages.filter((p) => p.state === "in").length;
  const reasons = new Map<string, number>();
  for (const p of pages) if (p.state !== "in") reasons.set(p.reason, (reasons.get(p.reason) ?? 0) + 1);
  for (const [reason, count] of [...reasons].sort((a, b) => b[1] - a[1])) await log(`Not in Google, ${count} pages: ${reason}`);
  const was = new Map((old?.pages ?? []).map((p) => [p.url, p.state])), lost = pages.filter((p) => p.state !== "in" && was.get(p.url) === "in"), won = pages.filter((p) => p.state === "in" && was.has(p.url) && was.get(p.url) !== "in");
  if (won.length) await log(`New in Google: ${won.slice(0, 10).map((p) => p.url).join(", ")}`);
  if (lost.length) await log(`No longer in Google: ${lost.slice(0, 10).map((p) => p.url).join(", ")}`);
  // Days on which only a part was checked would look like a fall, so they are not added to the chart.
  const history = [...(old?.history ?? []).filter((h) => h.date !== today()), ...(pages.length === urls.length ? [{ date: today(), in: inGoogle, checked: pages.length }] : [])].slice(-480);
  const data = { pages, sitemaps, history, total: urls.length, problem } satisfies IndexReport as unknown as Prisma.InputJsonValue;
  if (saved) await db.research.update({ where: { id: saved.id }, data: { data, createdAt: new Date() } });
  else await db.research.create({ data: { websiteId: w.id, kind: INDEX, input: "", data } });
  return `${inGoogle} of ${pages.length} checked pages are in Google${pages.length < urls.length ? `. ${urls.length - pages.length} pages follow next time` : ""}`;
}
