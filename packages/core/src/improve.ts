import type { Website } from "@prisma/client";
import { listArticles, startArticle } from "./articles.ts";
import { changesPaused } from "./changes.ts";
import { WEAK } from "./content.ts";
import { db } from "./db.ts";
import { GAPS, pathOf, type GapReport } from "./gaps.ts";
import { enqueueChange } from "./queue.ts";

/** A page is left alone for two months after an improvement, so Google and the owner can see what it did. */
const REST_DAYS = 60, MAX_WAITING = 3, MIN_IMPRESSIONS = 5, TITLE_IMPRESSIONS = 50;
export const TITLE_FIX = "search_title";

const NOT_SERVICE = /(^|\/)(blog|news|articles?|posts?|category|categories|tag|tags|author|page|privacy[^/]*|terms[^/]*|cookie[^/]*|disclaimer|legal|about[^/]*|contact[^/]*|search|login|register|account|faq|help|support|editorial[^/]*|whats-new|changelog|my-[^/]*|user-guide|sitemap|cart|checkout|thank-you)(\/|$)/i;
/** A page that offers something, such as a tool, a service or a product. Not an article, and not a legal or contact page. */
export const isServicePage = (url: string) => pathOf(url) !== "" && !NOT_SERVICE.test(new URL(url).pathname);

export interface QueryRow { query: string; page: string; clicks: number; impressions: number; position: number }
export interface Chance extends QueryRow { kind: "title" | "content"; reason: string }
/** Clicks a result at this place usually gets, on the low side. */
const usualRate = (position: number) => (position <= 3 ? 0.05 : position <= 6 ? 0.02 : 0.008);

/** Searches where a better page can bring visitors soon: seen but rarely clicked, or just below the top. One for each page. */
export function findChances(rows: QueryRow[], live: Set<string>): Chance[] {
  const out: Chance[] = [];
  for (const r of rows) {
    if (!live.has(pathOf(r.page)) || r.impressions < MIN_IMPRESSIONS || r.position < 1) continue;
    const at = r.position.toFixed(1);
    if (r.position <= 10 && r.impressions >= TITLE_IMPRESSIONS && r.clicks / r.impressions < usualRate(r.position)) out.push({ ...r, kind: "title", reason: `Google showed this page ${r.impressions} times for "${r.query}" at position ${at}, but it got only ${r.clicks} click(s). A clearer title and description can bring more` });
    else if (r.position >= 5 && r.position <= 20) out.push({ ...r, kind: "content", reason: `This page is at position ${at} for "${r.query}" (${r.impressions} impressions). Better content can move it up` });
  }
  return out.sort((a, b) => b.impressions - a.impressions || a.position - b.position).filter((c, i, all) => all.findIndex((x) => pathOf(x.page) === pathOf(c.page)) === i);
}

/** The next service page to look at: very short pages first, then the ones Google already shows. */
export function nextServicePage(pages: { url: string; title: string | null; words: number }[], rows: QueryRow[], done: Set<string>) {
  const seen = (p: string) => rows.filter((r) => pathOf(r.page) === p).reduce((a, r) => a + r.impressions, 0);
  return pages.filter((p, i, all) => isServicePage(p.url) && !done.has(pathOf(p.url)) && all.findIndex((x) => pathOf(x.url) === pathOf(p.url)) === i)
    .map((p) => ({ ...p, thin: p.words < 300, seen: seen(pathOf(p.url)) }))
    .sort((a, b) => Number(b.thin) - Number(a.thin) || b.seen - a.seen || a.words - b.words)[0] ?? null;
}

/** Checked pages with something to solve: weak ones first, then those with mistakes, then those where something is missing. */
export function fixable<T extends { score: number; problems: unknown; missing: unknown }>(checks: T[]): T[] {
  const n = (x: unknown) => (Array.isArray(x) ? x.length : 0), turn = (c: T) => (c.score < WEAK ? 0 : n(c.problems) ? 1 : 2);
  return checks.filter((c) => c.score < WEAK || n(c.problems) || n(c.missing)).sort((a, b) => turn(a) - turn(b) || a.score - b.score);
}

async function pagesOf(websiteId: string) {
  const crawl = await db.crawlRun.findFirst({ where: { websiteId, status: "completed" }, orderBy: { createdAt: "desc" }, include: { pages: { where: { status: 200 }, orderBy: { url: "asc" }, take: 2000, select: { url: true, title: true, words: true, data: true } } } });
  return (crawl?.pages ?? []).filter((p) => !(p.data as { noindex?: boolean } | null)?.noindex);
}
export async function chancesFor(websiteId: string): Promise<Chance[]> {
  const [pages, rows] = await Promise.all([pagesOf(websiteId), db.queryPage.findMany({ where: { websiteId, impressions: { gte: MIN_IMPRESSIONS } }, orderBy: { impressions: "desc" }, take: 2000 })]);
  return findChances(rows, new Set(pages.map((p) => pathOf(p.url))));
}

/** Every day: one page chosen from the search data and one service page. Nothing is added while three improvements still wait for the owner. */
export async function improvePages(w: Website, log: (m: string) => unknown): Promise<{ skipped: string } | string> {
  if (!w.repo) return { skipped: "No GitHub repository is connected to this website" };
  if (await changesPaused()) return { skipped: "Code changes are paused in Autonomy & Approval Policies" };
  const since = new Date(Date.now() - REST_DAYS * 864e5);
  const [pages, rows, articles, titles, gapRun] = await Promise.all([
    pagesOf(w.id), db.queryPage.findMany({ where: { websiteId: w.id }, orderBy: { impressions: "desc" }, take: 2000 }), listArticles(w.id),
    db.codeChange.findMany({ where: { websiteId: w.id, issueType: TITLE_FIX, createdAt: { gte: since }, status: { not: "failed" } }, select: { url: true, status: true } }),
    db.research.findFirst({ where: { websiteId: w.id, kind: GAPS, input: "" }, orderBy: { createdAt: "desc" } }),
  ]);
  if (!pages.length) return { skipped: "The website has not been read yet" };
  const live = new Set(pages.map((p) => pathOf(p.url))), improved = articles.filter((a) => a.kind === "improve" && a.page);
  const waiting = improved.filter((a) => ["writing", "preparing", "waiting", "ready"].includes(a.state)).length;
  // A page whose draft failed today is tried again another day, so one difficult page cannot use up every night.
  const done = new Set([...improved.filter((a) => a.createdAt >= (a.state === "failed" ? new Date(Date.now() - 7 * 864e5) : since)).map((a) => pathOf(a.page!)), ...titles.map((t) => pathOf(t.url ?? ""))]);
  const did: string[] = [];

  const chances = findChances(rows, live).filter((c) => !done.has(pathOf(c.page)));
  const title = titles.some((t) => t.status === "pending" || t.status === "preparing") ? undefined : chances.find((c) => c.kind === "title");
  if (title) {
    done.add(pathOf(title.page));
    const now = pages.find((p) => pathOf(p.url) === pathOf(title.page));
    const c = await db.codeChange.create({ data: { websiteId: w.id, issueType: TITLE_FIX, title: `Clearer Google title for ${pathOf(title.page) || "the home page"}`, url: title.page, reason: `${title.reason}.\nPresent title: ${now?.title ?? "unknown"}\nSuggested fix: change only the title and meta description of this one page, so they answer the search "${title.query}" at once. Keep the title under 60 characters and the description between 120 and 155. Promise only what the page really has.` } });
    await enqueueChange(c.id);
    did.push(`a clearer title for ${pathOf(title.page) || "/"}`);
  }

  let room = Math.min(2, MAX_WAITING - waiting) - articles.filter((a) => a.state === "writing").length;
  const start = async (page: string, topic: string, keyword: string, points: string[], reason: string) => {
    done.add(pathOf(page)); room--;
    try { await startArticle(w.id, { kind: "improve", page, topic, keyword, points, reason }); did.push(`better content for ${pathOf(page) || "/"}`); await log(`${pathOf(page) || "/"}: ${reason}`); } catch (e) { await log(`${pathOf(page) || "/"}: ${(e as Error).message}`); }
  };
  if (room > 0) {
    const chance = chances.find((c) => c.kind === "content" && !done.has(pathOf(c.page)));
    const gap = ((gapRun?.data as unknown as GapReport | undefined)?.gaps ?? []).find((g) => g.kind === "improve-page" && g.page && live.has(pathOf(g.page)) && !done.has(pathOf(g.page)));
    if (chance) await start(chance.page, `Better answer for "${chance.query}"`, chance.query, [], chance.reason);
    else if (gap) await start(gap.page!, gap.topic, gap.keyword, gap.missing, `The top Google results for "${gap.keyword}" cover points that this page leaves out`);
  }
  // Then what the content check found is solved, the weakest page first. After that the service pages take turns.
  const checked = room > 0 ? fixable(await db.pageCheck.findMany({ where: { websiteId: w.id } })).filter((c) => live.has(c.path)) : [];
  for (const c of checked) {
    if (room <= 0) break;
    if (!done.has(c.path)) await start(c.url, `Solve what the content check found on ${c.path || "the home page"}`, c.keyword, c.missing as string[], `The content check gave this page ${c.score} of 100: ${c.verdict.replace(/\.$/, "")}`);
  }
  if (room > 0) {
    const p = nextServicePage(pages, rows, done);
    if (p) {
      const best = rows.find((r) => pathOf(r.page) === pathOf(p.url))?.query ?? (p.title ?? "").split(/\s[|–—-]\s/)[0].trim().slice(0, 100);
      if (best) await start(p.url, `More useful information on ${pathOf(p.url)}`, best, [], p.thin ? `This service page has only ${p.words} words, so visitors and Google learn little from it` : "The turn of this service page in the daily check");
    }
  }
  if (did.length) return `Working on ${did.join(" and ")}`;
  return { skipped: waiting >= MAX_WAITING ? `${waiting} improved pages are waiting for your approval, so no new one was started` : "Every page was improved in the last two months" };
}
