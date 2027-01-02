import { randomUUID } from "node:crypto";
import type { Prisma, Website } from "@prisma/client";
import { auditSite } from "./audit.ts";
import { aiLabel, aisFor, analyzeWebsite, isSetupAdvice, mergeRecommendations, sameAdvice } from "./ai.ts";
import { AnalysisError, type Usage } from "./claude.ts";
import { clickPaths, crawlSite, type CrawlResult } from "./crawler.ts";
import { today } from "./dates.ts";
import { db } from "./db.ts";
import { searchConsoleChanged, syncAdsense, syncAnalytics, syncSearchConsole } from "./google.ts";
import { compare, searchKeys, SOURCES, type Source } from "./metrics.ts";
import { errorText, isOnline } from "./net.ts";
import { changesPaused, prepareChange, publishesItself } from "./changes.ts";
import { illustrateArticle, nextGap, startArticle, writeArticle } from "./articles.ts";
import { checkCompetitors, writeService } from "./competitors.ts";
import { findGaps, pathOf } from "./gaps.ts";
import { checkIndex } from "./indexing.ts";
import { planKeywords } from "./keywords.ts";
import { buildKeywordMap } from "./keyword-map.ts";
import { checkPlacement } from "./placement.ts";
import { checkLive } from "./results.ts";
import { syncBing } from "./bing.ts";
import { checkContent } from "./content.ts";
import { improvePages } from "./improve.ts";
import { planStructure } from "./structure.ts";
import { measureSpeed } from "./pagespeed.ts";
import { detectProfile } from "./profile.ts";
import { enqueueAgent, enqueueChange, enqueuePublish } from "./queue.ts";
import { getSetting } from "./settings.ts";

export const AGENTS = {
  crawler: { name: "Website Crawler", role: "Opens every public page and records what it finds" },
  setup: { name: "Setup Agent", role: "Works out the website's name, topic and country, and finds its Google and GitHub accounts" },
  seo: { name: "Technical SEO Agent", role: "Checks crawled pages for errors and tracks which are fixed" },
  search: { name: "Search Data Agent", role: "Collects Search Console clicks, impressions and positions" },
  analytics: { name: "Analytics Agent", role: "Collects GA4 visits, engagement and key events" },
  revenue: { name: "Revenue Agent", role: "Collects AdSense estimated earnings" },
  index: { name: "Index Checker", role: "Asks Google every day which of your pages it has, and why others are missing" },
  bing: { name: "Bing Agent", role: "Collects clicks, searches and links from Bing Webmaster Tools" },
  speed: { name: "Performance Agent", role: "Tests page speed and Core Web Vitals once a week" },
  developer: { name: "Development Agent", role: "Prepares code fixes. Several AIs can work on different fixes at the same time" },
  growth: { name: "Growth Analyst", role: "Every connected AI reads the data at the same time, and their suggestions are combined" },
  keywords: { name: "Keyword Planner", role: "Finds and chooses your keywords once a week, and tracks the best ones" },
  competitors: { name: "Competitor Watcher", role: "Checks Google's top 10 competitors every day for new pages, and finds services you do not have" },
  content: { name: "Content Checker", role: "Reads 20 pages a day in full, gives each a score and lists what is wrong or missing" },
  architect: { name: "Structure Planner", role: "Sorts all pages into topics, and finds missing pages, missing links and pages that compete with each other" },
  improver: { name: "Page Improver", role: "Every day chooses one page from your search data and one service page, and starts better content for them" },
  gaps: { name: "Content Gap Agent", role: "Compares your pages with the top Google results once a week" },
  writer: { name: "Article Writer", role: "Writes one draft a week from your content gaps. You approve every page" },
  reporter: { name: "Report Agent", role: "Writes the daily report" },
} as const;
export type AgentId = keyof typeof AGENTS;

type Log = (message: string, level?: "info" | "error") => Promise<unknown>;
type StepResult = string | { skipped: string } | { summary: string; usage?: Usage };

/** The crawler, setup and report agents are always on, because the others depend on them. */
export const OPTIONAL_AGENTS: AgentId[] = ["search", "analytics", "revenue", "index", "bing", "speed", "growth", "keywords", "gaps", "competitors", "content", "architect", "improver", "writer", "developer"];
const disabledAgents = async () => ((await getSetting("disabledAgents")) ?? "").split(",");

/** Different agents work at the same time, but one agent never does the same website twice at once. */
const busy = new Map<string, Promise<void>>();
async function step(websiteId: string, cycleId: string, agent: AgentId, work: (log: Log) => Promise<StepResult>, ai: string | null = null): Promise<void> {
  const key = `${websiteId} ${agent} ${ai ?? ""}`;
  const mine = (busy.get(key) ?? Promise.resolve()).then(() => runStep(websiteId, cycleId, agent, work, ai));
  const settled = mine.catch(() => {});
  busy.set(key, settled);
  try { await mine; } finally { if (busy.get(key) === settled) busy.delete(key); }
}

async function runStep(websiteId: string, cycleId: string, agent: AgentId, work: (log: Log) => Promise<StepResult>, ai: string | null) {
  const run = await db.agentRun.create({ data: { websiteId, cycleId, agent, ai, status: "running" } });
  const log: Log = (message, level = "info") => db.agentLog.create({ data: { runId: run.id, message, level } });
  const finish = (data: Prisma.AgentRunUpdateInput) => db.agentRun.update({ where: { id: run.id }, data: { ...data, finishedAt: new Date() } });
  try {
    const r = (await disabledAgents()).includes(agent) ? { skipped: "Turned off in Agent Configuration" } : await work(log);
    if (typeof r === "string") await finish({ status: "completed", summary: r });
    else if ("skipped" in r) await finish({ status: "skipped", summary: r.skipped });
    else await finish({ status: "completed", summary: r.summary, ...r.usage });
  } catch (e) {
    const message = errorText(e);
    await log(message, "error");
    await finish({ status: "failed", summary: message, ...(e instanceof AnalysisError ? e.usage : {}) });
  }
}

/** Saves findings, and closes old issues only when their page was actually checked again. */
export async function recordFindings(websiteId: string, crawl: CrawlResult) {
  const findings = auditSite(crawl);
  const now = new Date();
  const existing = new Map((await db.issue.findMany({ where: { websiteId } })).map((i) => [`${i.type} ${i.url}`, i]));
  const seen = new Set<string>();
  let created = 0;
  for (const f of findings) {
    const key = `${f.type} ${f.url}`;
    seen.add(key);
    const old = existing.get(key);
    if (!old) { created++; await db.issue.create({ data: { websiteId, ...f } }); }
    else {
      if (old.status === "resolved") created++;
      await db.issue.update({ where: { id: old.id }, data: { ...f, lastSeen: now, ...(old.status === "resolved" ? { status: "open", resolvedAt: null } : {}) } });
    }
  }
  const checked = new Set(crawl.pages.map((p) => p.url));
  const fixed = [...existing.values()].filter((i) => i.status === "open" && !seen.has(`${i.type} ${i.url}`) && (checked.has(i.url) || !crawl.truncated));
  await db.issue.updateMany({ where: { id: { in: fixed.map((i) => i.id) } }, data: { status: "resolved", resolvedAt: now } });
  return { found: findings.length, created, resolved: fixed.length };
}

async function crawlStep(w: Website, log: Log): Promise<{ crawl: CrawlResult; summary: string }> {
  try {
    const crawl = await crawlSite(w.domain, w.maxPages, log);
    const inlinks = new Map<string, number>();
    for (const p of crawl.pages) for (const l of p.links) if (l !== p.url) inlinks.set(l, (inlinks.get(l) ?? 0) + 1);
    const mine = new Set(crawl.pages.map((p) => p.url)), ways = clickPaths(crawl.startUrl, crawl.pages);
    await db.crawlRun.create({
      data: {
        websiteId: w.id, status: "completed", truncated: crawl.truncated,
        info: { startUrl: crawl.startUrl, sitemapFound: crawl.sitemapFound, sitemapUrls: crawl.sitemapUrls.length, notInSitemap: crawl.sitemapFound ? crawl.pages.filter((p) => p.status === 200 && p.isHtml && !p.noindex && !crawl.sitemapUrls.includes(p.url)).slice(0, 200).map((p) => p.url) : [], robotsTxt: crawl.robotsTxt, robotsSkipped: crawl.robotsSkipped },
        pages: { create: crawl.pages.map((p) => ({ url: p.url, status: p.status, title: p.title, description: p.description, words: p.words, responseMs: p.responseMs, data: { h1: p.h1, canonical: p.canonical, noindex: p.noindex, schemaTypes: p.schemaTypes, redirectTo: p.redirectTo ?? null, links: p.links.length, inlinks: inlinks.get(p.url) ?? 0, imagesMissingAlt: p.imagesMissingAlt, inBrowser: p.inBrowser, out: [...new Set(p.mainLinks.filter((l) => l !== p.url && mine.has(l)).map(pathOf))].slice(0, 200), clicks: ways.get(p.url)?.clicks ?? null, from: ways.get(p.url)?.from ? pathOf(ways.get(p.url)!.from!) : null } })) },
      },
    });
    // Page details are only needed for recent crawls.
    const old = await db.crawlRun.findMany({ where: { websiteId: w.id }, orderBy: { createdAt: "desc" }, skip: 7, select: { id: true } });
    await db.crawlPage.deleteMany({ where: { crawlId: { in: old.map((c) => c.id) } } });
    const summary = `${crawl.pages.length} pages crawled` + (crawl.truncated ? ` (stopped at the ${w.maxPages}-page limit, so the site was only partly checked)` : "") + (crawl.robotsSkipped ? `; ${crawl.robotsSkipped} skipped because of robots.txt` : "");
    return { crawl, summary };
  } catch (e) {
    await db.crawlRun.create({ data: { websiteId: w.id, status: "failed", error: errorText(e) } });
    throw e;
  }
}

const SYNCS: [Source, AgentId, string, (w: Website) => Promise<string>][] = [
  ["gsc", "search", "Search Console", syncSearchConsole],
  ["ga4", "analytics", "Google Analytics", syncAnalytics],
  ["adsense", "revenue", "AdSense", syncAdsense],
];

async function analysisInput(w: Website) {
  const [gsc, ga4, adsense, queries, pages, issues, lastCrawl, previous] = await Promise.all([
    compare(w.id, "gsc"), compare(w.id, "ga4"), compare(w.id, "adsense"),
    searchKeys(w.id, "query", 60), searchKeys(w.id, "page", 40),
    db.issue.findMany({ where: { websiteId: w.id, status: "open" }, orderBy: { firstSeen: "desc" } }),
    db.crawlRun.findFirst({ where: { websiteId: w.id }, orderBy: { createdAt: "desc" }, include: { pages: { take: 60, orderBy: { url: "asc" }, select: { url: true, status: true, title: true, description: true, words: true } } } }),
    db.recommendation.findMany({ where: { websiteId: w.id }, orderBy: { createdAt: "desc" }, take: 60, select: { title: true, url: true, status: true } }),
  ]);
  const byType = new Map<string, { problem: string; severity: string; count: number; examples: { url: string; evidence: string }[] }>();
  for (const i of issues) {
    const g = byType.get(i.type) ?? { problem: i.title, severity: i.severity, count: 0, examples: [] };
    g.count++;
    if (g.examples.length < 5) g.examples.push({ url: i.url, evidence: i.evidence.slice(0, 300) });
    byType.set(i.type, g);
  }
  const trim = (rows: typeof queries) => rows.map(({ websiteId: _, ...r }) => ({ ...r, position: +r.position.toFixed(1), prevPosition: r.prevPosition === null ? null : +r.prevPosition.toFixed(1) }));
  return {
    website: { name: w.name, domain: w.domain, niche: w.niche, country: w.country, language: w.language, objective: w.objective, framework: w.framework },
    date: today(),
    note: "Metrics compare the last 28 complete days with the 28 before. The page list and query list are samples.",
    searchConsole: gsc, analytics: ga4, adsense,
    topQueries: trim(queries), topPages: trim(pages),
    crawl: lastCrawl && { status: lastCrawl.status, error: lastCrawl.error, partial: lastCrawl.truncated, pages: lastCrawl.pages },
    openIssues: [...byType.values()],
    previousRecommendations: previous,
  };
}

const sameSite = (url: string, domain: string) => { try { return new URL(url).host.replace(/^www\./, "") === domain.replace(/^www\./, ""); } catch { return false; } };

/** Opens the website, then updates its details and its issues at the same time. */
async function checkSite(w: Website, cycleId: string): Promise<{ site: Website | null; crawl: CrawlResult | null }> {
  let crawl = null as CrawlResult | null;
  await step(w.id, cycleId, "crawler", async (log) => { const r = await crawlStep(w, log); crawl = r.crawl; return r.summary; });
  await Promise.all([
    step(w.id, cycleId, "setup", (log) => detectProfile(w, crawl, log)),
    step(w.id, cycleId, "seo", async () => {
      if (!crawl) return { skipped: "The crawl failed, so existing issues were left unchanged" };
      const r = await recordFindings(w.id, crawl);
      await checkLive(w.id).catch((e) => console.error("Approved changes were not looked for on the website:", errorText(e)));
      return `${r.found} issues present: ${r.created} new, ${r.resolved} fixed since the last crawl`;
    }),
  ]);
  // Later steps use what was just detected.
  return { site: await db.website.findUnique({ where: { id: w.id } }), crawl };
}

async function syncStep(site: Website, cycleId: string, source: Source) {
  const [, agent, label, sync] = SYNCS.find((x) => x[0] === source)!;
  await step(site.id, cycleId, agent, async (log) => {
    if (!site.googleConnectionId || !site[SOURCES[source]]) return { skipped: `${label} is not connected for this website` };
    try {
      const done = await sync(site), c = await compare(site.id, source), words = ({ weightedPosition, ...x }: Record<string, number>) => Object.entries({ ...x, ...(weightedPosition && x.impressions ? { position: weightedPosition / x.impressions } : {}) }).filter(([, v]) => Number.isFinite(v)).map(([k, v]) => `${k} ${v.toLocaleString("en-US", { maximumFractionDigits: 1 })}`).join(", ");
      if (c.current) await log(`Last 28 days: ${words(c.current)}`);
      if (c.previous) await log(`The 28 days before: ${words(c.previous)}`);
      return done;
    }
    catch (e) {
      const data = { status: "error", error: errorText(e) };
      await db.syncState.upsert({ where: { websiteId_source: { websiteId: site.id, source } }, create: { websiteId: site.id, source, ...data }, update: data });
      throw e;
    }
  });
}

async function speedStep(site: Website, cycleId: string, force = false) {
  const last = await db.crawlRun.findFirst({ where: { websiteId: site.id }, orderBy: { createdAt: "desc" } });
  await step(site.id, cycleId, "speed", (log) => measureSpeed(site, last?.status === "completed" ? (last.info as { startUrl?: string } | null)?.startUrl ?? `https://${site.domain}/` : null, log, force));
}

async function growthStep(site: Website, cycleId: string) {
  const ais = await aisFor("growth");
  if (!ais.length) { await step(site.id, cycleId, "growth", async () => ({ skipped: "No AI is connected for this job in AI Model Settings" })); return null; }
  const input = await analysisInput(site);
  if (input.crawl?.status !== "completed" && ![input.searchConsole, input.analytics, input.adsense].some((m) => m.current)) { await step(site.id, cycleId, "growth", async () => ({ skipped: "The website has not been opened successfully and there is no Google data, so there is nothing to analyze" })); return null; }
  const answers = new Map<string, { summary: string; recs: Parameters<typeof mergeRecommendations>[0][number]["recs"] }>();
  await Promise.all(ais.map(({ id }) => step(site.id, cycleId, "growth", async (log) => {
    const r = await analyzeWebsite(id, input);
    if ("skipped" in r) return r;
    const recs = r.value.recommendations.slice(0, 6).map((x) => ({ ...x, url: x.url && sameSite(x.url, site.domain) ? x.url : null }));
    answers.set(id, { summary: r.value.summary, recs });
    await log(r.value.summary);
    for (const x of recs) await log(`Suggested: ${x.title}`);
    return { summary: `${recs.length} suggestion(s)`, usage: r.usage };
  }, id)));
  // Kept in a fixed order, so the result does not depend on which AI was fastest.
  const list = ais.filter((x) => answers.has(x.id)).map((x) => ({ ai: x.id, ...answers.get(x.id)! }));
  // An AI sometimes repeats earlier advice in other words. Finished advice may come back after a month, rejected advice after six.
  const ago = (days: number) => new Date(Date.now() - days * 864e5);
  const known = await db.recommendation.findMany({ where: { websiteId: site.id, OR: [{ status: { in: ["proposed", "accepted"] } }, { status: "done", createdAt: { gte: ago(30) } }, { status: "rejected", createdAt: { gte: ago(180) } }] }, select: { title: true } });
  const fresh = mergeRecommendations(list).filter((x) => !isSetupAdvice(x.title) && !known.some((k) => sameAdvice(k.title, x.title)));
  await db.recommendation.createMany({ data: fresh.map((x) => ({ websiteId: site.id, ...x })) });
  return list.map((x) => (list.length > 1 ? `${aiLabel(x.ai)}: ${x.summary}` : x.summary)).join("\n\n") || null;
}

const gapStep = (site: Website, cycleId: string, options?: { topic?: string; force?: boolean }) => step(site.id, cycleId, "gaps", (log) => findGaps(site, log, options));

const keywordStep = (site: Website, cycleId: string, force = false) => step(site.id, cycleId, "keywords", async (log) => {
  let plan: Awaited<ReturnType<typeof planKeywords>> | null = null, problem: unknown = null;
  // The list for each page needs no AI, so it is made every day, also when the AI is busy.
  try { plan = await planKeywords(site, log, force); } catch (e) { problem = e; }
  const map = await buildKeywordMap(site, log);
  await log(map);
  const place = await checkPlacement(site, log).catch(async (e) => { await log(`The check for the right page stopped: ${errorText(e)}`); return null; });
  if (problem) throw problem;
  const chosen = plan && "summary" in plan ? plan : null, a = chosen?.usage, b = place?.usage;
  const usage = a && b ? { ...b, inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens, costUsd: a.costUsd + b.costUsd } : a ?? b;
  return { summary: [chosen?.summary, map, place?.summary].filter(Boolean).join(". "), usage };
});
const competitorStep = (site: Website, cycleId: string, force = false) => step(site.id, cycleId, "competitors", (log) => checkCompetitors(site, log, force));
const indexStep = (site: Website, cycleId: string) => step(site.id, cycleId, "index", (log) => checkIndex(site, log));
const bingStep = (site: Website, cycleId: string) => step(site.id, cycleId, "bing", (log) => syncBing(site, log));
const contentStep = (site: Website, cycleId: string) => step(site.id, cycleId, "content", (log) => checkContent(site, log));
const architectStep = (site: Website, cycleId: string, force = false) => step(site.id, cycleId, "architect", (log) => planStructure(site, log, force));
const improveStep = (site: Website, cycleId: string) => step(site.id, cycleId, "improver", (log) => improvePages(site, log));

async function reportStep(site: Website, cycleId: string, since: Date, newSummary: string | null) {
  await step(site.id, cycleId, "reporter", async () => {
    const date = today();
    const old = await db.report.findUnique({ where: { websiteId_date: { websiteId: site.id, date } } });
    const aiSummary = newSummary ?? (old?.content as { aiSummary?: string | null } | null)?.aiSummary ?? null;
    const [gsc, ga4, adsense, open, fresh, fixed, recs, runs] = await Promise.all([
      compare(site.id, "gsc", 7), compare(site.id, "ga4", 7), compare(site.id, "adsense", 7),
      db.issue.groupBy({ by: ["severity"], where: { websiteId: site.id, status: "open" }, _count: true }),
      db.issue.findMany({ where: { websiteId: site.id, status: "open", firstSeen: { gte: since } }, take: 50, select: { title: true, url: true, severity: true } }),
      db.issue.findMany({ where: { websiteId: site.id, resolvedAt: { gte: since } }, take: 50, select: { title: true, url: true } }),
      db.recommendation.findMany({ where: { websiteId: site.id, createdAt: { gte: since } }, select: { title: true, impact: true, action: true } }),
      db.agentRun.findMany({ where: { websiteId: site.id, startedAt: { gte: since }, status: { not: "running" }, agent: { not: "reporter" } }, orderBy: { startedAt: "desc" }, distinct: ["agent"], select: { agent: true, status: true, summary: true } }),
    ]);
    const content = { aiSummary, metrics: { gsc, ga4, adsense }, openIssues: Object.fromEntries(open.map((o) => [o.severity, o._count])), newIssues: fresh, fixedIssues: fixed, recommendations: recs, steps: runs };
    const json = JSON.parse(JSON.stringify(content));
    await db.report.upsert({ where: { websiteId_date: { websiteId: site.id, date } }, create: { websiteId: site.id, date, content: json }, update: { content: json, createdAt: new Date() } });
    return `Report for ${date} saved`;
  });
}

/** Everything for one website. Agents that do not need each other work at the same time. A failed one never stops the rest. */
export async function runCycle(websiteId: string): Promise<void> {
  const w = await db.website.findUnique({ where: { id: websiteId } });
  if (!w) return;
  const cycleId = randomUUID(), started = new Date();
  const { site } = await checkSite(w, cycleId);
  if (!site) return;
  await Promise.all([
    // The speed test picks the busiest pages, so it waits for the search data.
    syncStep(site, cycleId, "gsc").then(() => speedStep(site, cycleId)),
    syncStep(site, cycleId, "ga4"),
    syncStep(site, cycleId, "adsense"),
    bingStep(site, cycleId),
    indexStep(site, cycleId),
  ]);
  // The gap agent checks the chosen keywords first, so they are chosen before it starts.
  await keywordStep(site, cycleId);
  const [summary] = await Promise.all([growthStep(site, cycleId), gapStep(site, cycleId), competitorStep(site, cycleId)]);
  // One after the other, because the plan uses what the content check found, and free AIs allow only a few questions at once.
  await contentStep(site, cycleId);
  await architectStep(site, cycleId);
  await reportStep(site, cycleId, started, summary);
  await autoPrepare(site);
  await autoWrite(site, cycleId);
  await improveStep(site, cycleId);
}

/** Starts one agent on its own. The crawler, setup and SEO agents work as a team, because the other two read what the crawler finds. */
/** Downloads new Search Console data soon after Google publishes it. */
export async function watchGoogle(): Promise<void> {
  if (!(await isOnline()) || (await disabledAgents()).includes("search")) return;
  for (const w of await db.website.findMany({ where: { status: "active", gscProperty: { not: null }, googleConnectionId: { not: null } } })) {
    // A problem with one website must not stop the others. The nightly run reports problems that stay.
    try { if (await searchConsoleChanged(w)) await enqueueAgent(w.id, "search"); } catch (e) { console.error(`Search Console was not checked for ${w.domain}:`, errorText(e)); }
  }
}

export async function runAgent(websiteId: string, agent: AgentId, topic?: string): Promise<void> {
  const w = await db.website.findUnique({ where: { id: websiteId } });
  if (!w) return;
  const cycleId = randomUUID();
  switch (agent) {
    case "crawler": case "setup": case "seo": await checkSite(w, cycleId); return;
    case "search": return syncStep(w, cycleId, "gsc");
    case "analytics": return syncStep(w, cycleId, "ga4");
    case "revenue": return syncStep(w, cycleId, "adsense");
    case "speed": return speedStep(w, cycleId, true);
    case "gaps": return gapStep(w, cycleId, { topic, force: true });
    case "keywords": return keywordStep(w, cycleId, true);
    case "competitors": return competitorStep(w, cycleId, true);
    case "index": return indexStep(w, cycleId);
    case "bing": return bingStep(w, cycleId);
    case "content": return contentStep(w, cycleId);
    case "architect": return architectStep(w, cycleId, true);
    case "improver": return improveStep(w, cycleId);
    case "writer": {
      const gap = await nextGap(w.id, true);
      if ("skipped" in gap) return step(w.id, cycleId, "writer", async () => gap);
      await startArticle(w.id, gap);
      return;
    }
    case "growth": await growthStep(w, cycleId); return;
    case "reporter": return reportStep(w, cycleId, new Date(Date.now() - 24 * 3600_000), null);
    case "developer": {
      const next = await nextFixes(w);
      if ("skipped" in next) return step(w.id, cycleId, "developer", async () => next);
      await Promise.all(next.types.map((t) => issueChange(w.id, t).catch(() => {})));
    }
  }
}

/** Issue types with a clear fix in code that does not depend on facts only the owner knows. */
export const FIXABLE = ["broken_link", "link_to_redirect", "missing_title", "long_title", "missing_description", "missing_h1", "missing_viewport", "missing_alt", "invalid_schema", "missing_sitemap", "bad_canonical", "duplicate_title", "duplicate_description", "multiple_h1", "heading_order", "empty_heading", "orphan_page", "slow_response"];

export async function issueChange(websiteId: string, type: string) {
  const issues = await db.issue.findMany({ where: { websiteId, type, status: "open" }, orderBy: { firstSeen: "asc" }, take: 20 });
  if (!issues.length) throw new Error("This issue is no longer open");
  if (await db.codeChange.count({ where: { websiteId, issueType: type, status: { in: ["preparing", "pending"] } } })) throw new Error("A fix for this is already being prepared or waiting for approval");
  const c = await db.codeChange.create({ data: { websiteId, issueType: type, title: issues[0].title.replace(/ on \d+ pages$/, " more than once"), url: issues[0].url, reason: `${issues.map((i) => `${i.url}: ${i.evidence}`).join("\n").slice(0, 6000)}\nSuggested fix: ${issues[0].fix}` } });
  await enqueueChange(c.id);
  return c;
}

const FIXES_A_NIGHT = 3;
/** The most serious problems that code can fix and that were not tried in the last 14 days. The coding AIs share them. */
async function nextFixes(w: Website): Promise<{ types: string[] } | { skipped: string }> {
  if (!w.repo) return { skipped: "No GitHub repository is connected to this website" };
  if (await changesPaused()) return { skipped: "Code changes are paused in Autonomy & Approval Policies" };
  if (!(await aisFor("developer")).length) return { skipped: "No AI is connected for this job in AI Model Settings" };
  // A failed try may be repeated after two days, because an AI is often only busy.
  // A fix that was rejected because the website moved to another branch may be prepared again right away.
  const tried = await db.codeChange.findMany({ where: { websiteId: w.id, issueType: { not: null }, createdAt: { gte: new Date(Date.now() - 14 * 864e5) }, NOT: [{ status: "failed", createdAt: { lt: new Date(Date.now() - 2 * 864e5) } }, ...(w.branch ? [{ status: "rejected", baseBranch: { not: w.branch } }] : [])] }, select: { issueType: true } });
  // One slow answer can be chance. It has to be slow on another day too.
  const slow = (await db.issue.findMany({ where: { websiteId: w.id, status: "open", type: "slow_response" }, select: { firstSeen: true, lastSeen: true } })).some((i) => +i.lastSeen - +i.firstSeen > 20 * 3600_000);
  const open = await db.issue.groupBy({ by: ["type", "severity"], where: { websiteId: w.id, status: "open", ...(slow ? {} : { NOT: { type: "slow_response" } }), type: { in: FIXABLE.filter((t) => !tried.some((x) => x.issueType === t)) } }, _count: true });
  const order = ["critical", "high", "medium", "low"];
  const types = [...new Set(open.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity) || b._count - a._count).map((o) => o.type))].slice(0, FIXES_A_NIGHT);
  return types.length ? { types } : { skipped: "Nothing left to fix in code, or it was already tried in the last 14 days" };
}

/** Optional: prepares new fixes every night. */
async function autoPrepare(w: Website) {
  if ((await getSetting("autoPrepare")) !== "true") return;
  const next = await nextFixes(w);
  if ("types" in next) await Promise.all(next.types.map((t) => issueChange(w.id, t).catch(() => {})));
}

/** One draft a week, from the best content gap. Nothing is written while an earlier draft still waits for the owner. */
async function autoWrite(w: Website, cycleId: string) {
  if ((await disabledAgents()).includes("writer")) return;
  // A service the owner confirmed comes before everything else.
  const service = await db.serviceIdea.findFirst({ where: { websiteId: w.id, status: "yes" }, orderBy: { decidedAt: "asc" } });
  if (service && (await writeService(service.id).then(() => true, () => false))) return;
  const gap = await nextGap(w.id);
  if ("skipped" in gap) return step(w.id, cycleId, "writer", async () => gap);
  await startArticle(w.id, gap).catch(() => {});
}

export async function runArticle(articleId: string, imagesOnly?: "photos" | "all") {
  const a = await db.article.findUnique({ where: { id: articleId }, include: { website: true } });
  if (!a || a.status !== "writing") return;
  await step(a.websiteId, articleId, "writer", (log) => (imagesOnly && a.draft ? illustrateArticle(a, imagesOnly === "all", log) : writeArticle(a, log)));
  await db.article.updateMany({ where: { id: articleId, status: "writing" }, data: { status: "failed", error: "The Article Writer is turned off in Agent Configuration" } });
}

/** Coding AIs take turns. The one with the least work goes first, and the others are its backup. */
let turn = 0;
const coding = new Map<string, number>();
async function coders(): Promise<string[]> {
  const ids = (await aisFor("developer")).map((x) => x.id);
  if (!ids.length) return [];
  const rotated = ids.map((_, i) => ids[(turn + i) % ids.length]);
  turn++;
  return rotated.sort((a, b) => (coding.get(a) ?? 0) - (coding.get(b) ?? 0)).slice(0, 3);
}

export async function runChange(changeId: string) {
  const c = await db.codeChange.findUnique({ where: { id: changeId } });
  if (!c || c.status !== "preparing") return;
  const team: (string | null)[] = c.kind === "rollback" ? [null] : await coders();
  if (!team.length) await db.codeChange.update({ where: { id: changeId }, data: { status: "failed", error: "No AI is connected for this job in AI Model Settings" } });
  for (const [i, ai] of team.entries()) {
    const k = ai ?? "";
    coding.set(k, (coding.get(k) ?? 0) + 1);
    try { await step(c.websiteId, changeId, "developer", (log) => prepareChange(changeId, log, ai, i === team.length - 1), ai); }
    finally { coding.set(k, coding.get(k)! - 1); }
    if ((await db.codeChange.findUnique({ where: { id: changeId } }))?.status !== "preparing") break;
  }
  const done = await db.codeChange.findUnique({ where: { id: changeId } });
  if (done && (await publishesItself(done))) await enqueuePublish(changeId);
  // Covers the agent being turned off, where prepareChange never ran.
  await db.codeChange.updateMany({ where: { id: changeId, status: "preparing" }, data: { status: "failed", error: "The Development Agent is turned off in Agent Configuration" } });
}
