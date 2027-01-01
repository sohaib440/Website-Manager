import { Controller, Get, NotFoundException, Param, Query } from "@nestjs/common";
import { AGENTS, addDays, checksFor, db, gh, searchKeys, type AgentId, type KeyRow } from "@rankpilot/core";

type Type = "url" | "num" | "pos" | "pct" | "date" | "ms" | "bytes" | "status" | "list";
type Col = [key: string, label: string, type?: Type];
type Row = Record<string, unknown>;
export interface View { stats?: [string, string | number | null][]; notes?: string[]; tables?: { title?: string; cols: Col[]; rows: object[]; empty: string }[]; pre?: { title: string; text: string }[] }
interface Ctx { ids: string[]; where: { websiteId: { in: string[] } }; name: (id: string) => string; sites: { id: string; name: string; domain: string; repo: string | null; branch: string | null }[] }

const LIMIT = 500;
const table = (cols: Col[], rows: object[], empty: string, title?: string) => ({ title, cols, rows: rows.slice(0, LIMIT), empty });
const GSC = "No Search Console data yet. Connect it in Settings > SEO Tools, then run the agents.";
const CRAWL = "No website has been crawled yet.";

const keys = async (c: Ctx, kind: "query" | "page"): Promise<(KeyRow & { site: string })[]> => (await Promise.all(c.ids.map((id) => searchKeys(id, kind, 1000)))).flat().map((r) => ({ ...r, site: c.name(r.websiteId) })).sort((a, b) => b.impressions - a.impressions);
const ctr = (r: { clicks: number; impressions: number }) => (r.impressions ? (r.clicks / r.impressions) * 100 : 0);

interface PageData { h1?: string[]; canonical?: string | null; noindex?: boolean; schemaTypes?: string[]; redirectTo?: string | null; links?: number; inlinks?: number; imagesMissingAlt?: number }
async function crawled(c: Ctx) {
  const runs = await Promise.all(c.ids.map((websiteId) => db.crawlRun.findFirst({ where: { websiteId, status: "completed" }, orderBy: { createdAt: "desc" }, include: { pages: { orderBy: { url: "asc" } } } })));
  return runs.filter((r) => r !== null).map((r) => ({ site: c.name(r.websiteId), at: r.createdAt, truncated: r.truncated, info: r.info as { sitemapFound?: boolean; sitemapUrls?: number; notInSitemap?: string[]; robotsTxt?: string; robotsSkipped?: number } | null, pages: r.pages.map((p) => ({ site: c.name(r.websiteId), url: p.url, code: p.status, title: p.title, description: p.description, words: p.words, ms: p.responseMs, ...(p.data as PageData) })) }));
}
const pagesOf = async (c: Ctx) => (await crawled(c)).flatMap((r) => r.pages);
const okPage = (p: { code: number; redirectTo?: string | null }) => p.code === 200 && !p.redirectTo;

interface Pair { websiteId: string; query: string; page: string; clicks: number; impressions: number; position: number }
async function byQuery(c: Ctx) {
  const m = new Map<string, Pair[]>();
  for (const r of await db.queryPage.findMany({ where: { ...c.where, impressions: { gte: 5 } }, orderBy: { impressions: "desc" }, take: 50_000 })) { const k = `${r.websiteId} ${r.query}`; m.set(k, [...(m.get(k) ?? []), r]); }
  return [...m.values()];
}

async function speeds(c: Ctx) {
  const latest = new Map<string, Awaited<ReturnType<typeof db.pageSpeed.findMany>>[number]>();
  for (const r of await db.pageSpeed.findMany({ where: c.where, orderBy: { createdAt: "desc" }, take: 500 })) if ((r.lab as { device?: string }).device !== "desktop" && !latest.has(r.websiteId + r.url)) latest.set(r.websiteId + r.url, r);
  return [...latest.values()].map((r) => ({ site: c.name(r.websiteId), url: r.url, score: r.score, at: r.createdAt, lab: r.lab as Record<"lcp" | "tbt" | "cls", number | null>, field: r.field as ({ site: boolean } & Record<"lcp" | "inp" | "cls", { percentile: number; category: string } | null>) | null, audits: r.audits as { id: string; title: string; value: string | null; ms: number; bytes: number }[] }));
}

const tasks = async (c: Ctx, status?: string, take = LIMIT): Promise<View> => ({ tables: [table([["agent", "Task"], ["status", "Status", "status"], ["summary", "Result"], ["at", "Started", "date"], ["seconds", "Seconds", "num"]], (await db.agentRun.findMany({ where: { ...c.where, ...(status ? { status } : {}) }, orderBy: { startedAt: "desc" }, take })).map((r) => ({ site: c.name(r.websiteId), agent: AGENTS[r.agent as AgentId]?.name ?? r.agent, status: r.status, summary: r.summary, at: r.startedAt, seconds: r.finishedAt ? Math.round((+r.finishedAt - +r.startedAt) / 1000) : null })), "No tasks here.")] });

/** Asks GitHub about every connected repository. One that fails is reported without hiding the others. */
async function repos(c: Ctx, read: (s: Ctx["sites"][number] & { repo: string }) => Promise<Row[]>) {
  const notes: string[] = [];
  const linked = c.sites.filter((s): s is typeof s & { repo: string } => !!s.repo);
  const rows = (await Promise.all(linked.map(async (s) => { try { return (await read(s)).map((r) => ({ site: s.name, ...r })); } catch (e) { notes.push(`${s.repo}: ${(e as Error).message}`); return []; } }))).flat();
  return { rows, notes, empty: linked.length ? "Nothing here." : "No website has a GitHub repository connected yet." };
}
interface Deploy { id: number; environment: string; created_at: string; ref: string }
const deployments = (c: Ctx) => repos(c, async (s) => Promise.all((await gh<Deploy[]>(`/repos/${s.repo}/deployments?per_page=10`)).map(async (d) => {
  const st = (await gh<{ state: string; environment_url?: string }[]>(`/repos/${s.repo}/deployments/${d.id}/statuses?per_page=1`))[0];
  return { env: d.environment, ref: d.ref.slice(0, 40), status: st?.state ?? "pending", at: d.created_at, url: st?.environment_url || null };
})));
const DEPLOY: Col[] = [["env", "Environment"], ["ref", "Version"], ["status", "Status", "status"], ["at", "Started", "date"], ["url", "Address", "url"]];
const DEPLOY_NOTE = "These come from your hosting service through GitHub (Vercel, Netlify and others report there). A website uploaded by hand will not appear.";
const merged = async (c: Ctx, where = {}) => (await db.codeChange.findMany({ where: { ...c.where, status: "merged", ...where }, orderBy: { decidedAt: "desc" }, take: LIMIT })).map((x) => ({ site: c.name(x.websiteId), title: x.title, at: x.decidedAt, by: x.decidedBy, health: x.health ?? "checking", detail: x.healthDetail, url: x.prUrl }));
const MERGED: Col[] = [["title", "Change"], ["at", "Went live", "date"], ["by", "Approved by"], ["health", "Website check", "status"], ["detail", "Details"], ["url", "Pull request", "url"]];

/** Clicks and position per day for one page before and after a change. */
async function effect(websiteId: string, url: string | null, on: Date) {
  const s = await db.syncState.findUnique({ where: { websiteId_source: { websiteId, source: "gsc" } } });
  const day = on.toISOString().slice(0, 10);
  if (!s?.dataThrough) return { result: "No Search Console data" };
  const to = [addDays(day, 28), s.dataThrough].sort()[0];
  const days = Math.round((Date.parse(to) - Date.parse(day)) / 864e5);
  if (days < 7) return { result: "Measuring (needs 7 days of data)" };
  const period = async (from: string, end: string) => {
    const date = { gte: from, lte: end };
    const rows = url ? await db.searchDimDaily.findMany({ where: { websiteId, kind: "page", key: url, date } }) : await db.searchDaily.findMany({ where: { websiteId, date } });
    const imp = rows.reduce((a, r) => a + r.impressions, 0);
    return { clicks: rows.reduce((a, r) => a + r.clicks, 0) / days, position: imp ? rows.reduce((a, r) => a + r.position * r.impressions, 0) / imp : null };
  };
  if (s.dataFrom && addDays(day, -days) < s.dataFrom) return { result: "Not enough history before the change" };
  const [a, b] = await Promise.all([period(addDays(day, -days), addDays(day, -1)), period(addDays(day, 1), to)]);
  return { before: a.clicks, after: b.clicks, posBefore: a.position, posAfter: b.position, result: `${days} days compared` };
}

const VIEWS: Record<string, (c: Ctx) => Promise<View>> = {
  "websites/health": async (c) => {
    const [runs, issues, speed] = await Promise.all([crawled(c), db.issue.groupBy({ by: ["websiteId", "severity"], where: { ...c.where, status: "open" }, _count: true }), speeds(c)]);
    const n = (id: string, s: string) => issues.find((i) => i.websiteId === id && i.severity === s)?._count ?? 0;
    return { tables: [table([["pages", "Pages", "num"], ["broken", "Pages with errors", "num"], ["critical", "Critical issues", "num"], ["high", "High issues", "num"], ["ms", "Average response", "ms"], ["speed", "Home page speed (0-100)", "num"], ["at", "Checked", "date"]], c.sites.map((s) => { const r = runs.find((x) => x.site === s.name && x.pages.length); return { id: s.id, site: s.name, pages: r?.pages.length ?? null, broken: r ? r.pages.filter((p) => p.code === 0 || p.code >= 400).length : null, critical: n(s.id, "critical"), high: n(s.id, "high"), ms: r ? r.pages.reduce((a, p) => a + p.ms, 0) / r.pages.length : null, speed: speed.filter((x) => x.site === s.name).sort((a, b) => a.url.length - b.url.length)[0]?.score ?? null, at: r?.at ?? null }; }), "No websites yet.")] };
  },
  "keywords/opportunities": async (c) => ({ notes: ["Keywords at positions 8 to 20 that people already see. A better page or a few internal links can move these to page one."], tables: [table([["key", "Keyword"], ["position", "Position", "pos"], ["impressions", "Impressions", "num"], ["clicks", "Clicks", "num"]], (await keys(c, "query")).filter((r) => r.impressions >= 20 && r.position > 7.5 && r.position <= 20), "None yet. This list needs Search Console data.")] }),
  "technical/crawling": async (c) => ({ tables: [table([["at", "Date", "date"], ["status", "Result", "status"], ["pages", "Pages", "num"], ["note", "Notes"]], (await db.crawlRun.findMany({ where: c.where, include: { _count: { select: { pages: true } } }, orderBy: { createdAt: "desc" }, take: 100 })).map((r) => ({ site: c.name(r.websiteId), at: r.createdAt, status: r.status, pages: r._count.pages || null, note: r.error ?? (r.truncated ? "Stopped at the page limit" : r._count.pages ? "" : "Page details of older crawls are removed") })), CRAWL)] }),
  "technical/indexing": async (c) => { const p = await pagesOf(c); return { notes: ["Whether each page allows Google to index it, based on the crawl. Google decides what it actually indexes, and Search Console shows that."], tables: [table([["url", "Page", "url"], ["state", "State", "status"], ["reason", "Reason"], ["seen", "Seen in Google", "status"]], await (async () => { const shown = new Set((await keys(c, "page")).filter((r) => r.impressions).map((r) => r.key)); return p.map((x) => { const [state, reason] = x.code !== 200 && !x.redirectTo ? ["blocked", x.code ? `Returns ${x.code}` : "Did not open"] : x.redirectTo ? ["redirect", `Goes to ${x.redirectTo}`] : x.noindex ? ["blocked", "Has a noindex tag"] : x.canonical && x.canonical !== x.url ? ["duplicate", `Points to ${x.canonical}`] : ["indexable", ""]; return { ...x, state, reason, seen: shown.has(x.url) ? "yes" : "no" }; }).sort((a, b) => a.state.localeCompare(b.state)); })(), CRAWL)] }; },
  "technical/canonical": async (c) => ({ tables: [table([["url", "Page", "url"], ["code", "Status", "num"], ["redirectTo", "Redirects to", "url"], ["canonical", "Canonical", "url"]], (await pagesOf(c)).filter((p) => p.redirectTo || (p.canonical && p.canonical !== p.url)), "No redirects, and no page points to a different canonical.")] }),
  "technical/metadata": async (c) => ({ tables: [table([["url", "Page", "url"], ["title", "Title"], ["tl", "Length", "num"], ["description", "Description"], ["dl", "Length", "num"]], (await pagesOf(c)).filter(okPage).map((p) => ({ ...p, tl: p.title?.length ?? 0, dl: p.description?.length ?? 0 })), CRAWL, "All page titles and descriptions")] }),
  "technical/sitemaps": async (c) => { const r = await crawled(c); return { tables: [table([["found", "Sitemap", "status"], ["urls", "Addresses listed", "num"], ["missing", "Pages not listed", "num"], ["at", "Checked", "date"]], r.map((x) => ({ site: x.site, found: x.info ? (x.info.sitemapFound ? "found" : "missing") : "unknown", urls: x.info?.sitemapUrls, missing: x.info?.notInSitemap?.length, at: x.at })), CRAWL), table([["url", "Page", "url"]], r.flatMap((x) => (x.info?.notInSitemap ?? []).map((url) => ({ site: x.site, url }))), "None.", "Pages missing from the sitemap")] }; },
  "technical/robots": async (c) => { const r = await crawled(c); return { notes: r.length ? [] : [CRAWL], pre: r.map((x) => ({ title: `${x.site}${x.info?.robotsSkipped ? ` (${x.info.robotsSkipped} pages blocked)` : ""}`, text: x.info ? x.info.robotsTxt || "No robots.txt found. Google may crawl everything." : "Run the agents again to record this." })) }; },
  "technical/structured-data": async (c) => ({ tables: [table([["url", "Page", "url"], ["schemaTypes", "Types found", "list"]], (await pagesOf(c)).filter(okPage).sort((a, b) => (a.schemaTypes?.length ?? 0) - (b.schemaTypes?.length ?? 0)), CRAWL, "Structured data on each page")] }),
  "content/optimization": async (c) => { const g = new Map((await pagesOf(c)).map((p) => [p.url, p])); return { notes: ["Pages many people see in Google but few click, or that sit just below page one."], tables: [table([["key", "Page", "url"], ["position", "Position", "pos"], ["impressions", "Impressions", "num"], ["rate", "Click rate", "pct"], ["words", "Words", "num"], ["why", "What to improve"]], (await keys(c, "page")).filter((r) => r.impressions >= 50 && (r.position <= 20.5) && (r.position > 7.5 || ctr(r) < 1)).map((r) => ({ ...r, rate: ctr(r), words: g.get(r.key)?.words ?? null, why: r.position > 7.5 ? "Add depth and internal links to reach page one" : "Rewrite the title and description to earn the click" })), "Nothing stands out yet. This needs Search Console data.")] }; },
  "content/opportunities": async (c) => ({ notes: ["Questions people ask Google where your website already appears. Answering them clearly on the matching page can win more visits."], tables: [table([["query", "Question"], ["page", "Your page", "url"], ["position", "Position", "pos"], ["impressions", "Impressions", "num"]], (await byQuery(c)).filter((g) => /^(how|what|why|when|where|who|which|can|does|do|is|are|should|best|kya|kaise|kaisay|kyun)\b|\?$|^(کیا|کیسے|کیوں|کب|کہاں)/i.test(g[0].query)).map((g) => ({ site: c.name(g[0].websiteId), ...pick(g[0]) })), "No question searches found yet.")] }),
  "content/missing": async (c) => ({ notes: ["Google shows you for these searches, but far down (below position 20). That usually means you have no page properly about the topic. For topics competitors cover and you do not, see Competitors > Content Gaps."], tables: [table([["key", "Search"], ["position", "Position", "pos"], ["impressions", "Impressions", "num"]], (await keys(c, "query")).filter((r) => r.impressions >= 10 && r.position > 20), "None found. This needs Search Console data.")] }),
  "content/performance": async (c) => ({ tables: [table([["key", "Page", "url"], ["clicks", "Clicks", "num"], ["prevClicks", "28 days before", "num"], ["impressions", "Impressions", "num"], ["rate", "Click rate", "pct"], ["position", "Position", "pos"]], (await keys(c, "page")).map((r) => ({ ...r, rate: ctr(r) })).sort((a, b) => b.clicks - a.clicks), GSC)] }),
  "agents/logs": async (c) => ({ tables: [table([["ts", "Time", "date"], ["agent", "Agent"], ["level", "Level", "status"], ["message", "Message"]], (await db.agentLog.findMany({ where: { run: c.where }, include: { run: { select: { agent: true, websiteId: true } } }, orderBy: { id: "desc" }, take: LIMIT })).map((l) => ({ site: c.name(l.run.websiteId), ts: l.ts, level: l.level, message: l.message, agent: AGENTS[l.run.agent as AgentId]?.name ?? l.run.agent })), "No log entries yet.")] }),
  "agents/active": (c) => tasks(c, "running"),
  "tasks/all": (c) => tasks(c, undefined, 100),
  "tasks/running": (c) => tasks(c, "running"),
  "tasks/completed": (c) => tasks(c, "completed"),
  "tasks/failed": (c) => tasks(c, "failed"),
  "tasks/history": async (c) => { const rows = await db.agentRun.findMany({ where: { ...c.where, startedAt: { gte: new Date(Date.now() - 60 * 864e5) } }, select: { websiteId: true, startedAt: true, status: true, costUsd: true } }); const m = new Map<string, Row & { completed: number; failed: number; skipped: number; cost: number }>(); for (const r of rows) { const date = r.startedAt.toISOString().slice(0, 10), k = date + r.websiteId; const x = m.get(k) ?? { site: c.name(r.websiteId), date, completed: 0, failed: 0, skipped: 0, cost: 0 }; if (r.status === "completed" || r.status === "failed" || r.status === "skipped") x[r.status]++; x.cost += r.costUsd; m.set(k, x); } return { tables: [table([["date", "Day"], ["completed", "Completed", "num"], ["failed", "Failed", "num"], ["skipped", "Skipped", "num"], ["cost", "Claude cost (USD)"]], [...m.values()].sort((a, b) => String(b.date).localeCompare(String(a.date))).map((x) => ({ ...x, cost: x.cost.toFixed(2) })), "No tasks yet.")] }; },
  "issues/auto-fixed": async (c) => { const ch = await db.codeChange.findMany({ where: { ...c.where, status: "merged", kind: "fix", issueType: { not: null } } }); const done = await db.issue.findMany({ where: { ...c.where, status: "resolved" }, orderBy: { resolvedAt: "desc" }, take: 2000 }); return { notes: ["Issues that a RankPilot code change fixed and a later crawl confirmed."], tables: [table([["title", "Issue"], ["url", "Page", "url"], ["at", "Confirmed fixed", "date"], ["pr", "Pull request", "url"]], done.flatMap((i) => { const x = ch.find((y) => y.websiteId === i.websiteId && y.issueType === i.type && y.decidedAt! < i.resolvedAt! && y.createdAt > i.firstSeen); return x ? [{ site: c.name(i.websiteId), title: i.title, url: i.url, at: i.resolvedAt, pr: x.prUrl }] : []; }), "None yet.")] }; },
  "issues/unresolved": async (c) => ({ notes: ["Still open more than 7 days after RankPilot found them."], tables: [table([["severity", "Severity", "status"], ["title", "Issue"], ["url", "Page", "url"], ["firstSeen", "Found", "date"], ["fix", "How to fix"]], (await db.issue.findMany({ where: { ...c.where, status: "open", firstSeen: { lt: new Date(Date.now() - 7 * 864e5) } }, orderBy: { firstSeen: "asc" }, take: LIMIT })).map((i) => ({ ...i, site: c.name(i.websiteId) })), "Nothing has been open for more than 7 days.")] }),
  "growth/opportunities": async (c) => {
    const q = (await keys(c, "query")).filter((r) => r.impressions), top = q.filter((r) => r.position <= 5.5), imp = top.reduce((a, r) => a + r.impressions, 0);
    const rate = imp >= 100 ? top.reduce((a, r) => a + r.clicks, 0) / imp : null;
    return { notes: [rate === null ? "Extra clicks cannot be estimated yet: this website needs more searches where it is already in the top 5." : `Extra clicks are an estimate for 28 days: what each keyword would bring at your own top-5 click rate of ${(rate * 100).toFixed(1)}%.`], tables: [table([["key", "Keyword"], ["position", "Position", "pos"], ["impressions", "Impressions", "num"], ["clicks", "Clicks", "num"], ["extra", "Possible extra clicks", "num"]], q.filter((r) => r.position > 5.5 && r.position <= 30 && r.impressions >= 20).map((r) => ({ ...r, extra: rate === null ? null : Math.max(0, Math.round(r.impressions * rate - r.clicks)) })).sort((a, b) => (b.extra ?? 0) - (a.extra ?? 0) || b.impressions - a.impressions), "None yet. This list needs Search Console data.")] };
  },
  "growth/experiments": async (c) => {
    const [recs, ch] = await Promise.all([db.recommendation.findMany({ where: { ...c.where, status: "done" }, orderBy: { decidedAt: "desc" }, take: 40 }), db.codeChange.findMany({ where: { ...c.where, status: "merged", kind: "fix" }, orderBy: { decidedAt: "desc" }, take: 40 })]);
    return { notes: ["Compares Google clicks per day before and after each finished change. Other things also affect rankings, so treat this as a hint and not proof."], tables: [table([["title", "Change"], ["url", "Page", "url"], ["at", "Done", "date"], ["before", "Clicks/day before", "pos"], ["after", "Clicks/day after", "pos"], ["posBefore", "Position before", "pos"], ["posAfter", "Position after", "pos"], ["result", "Result"]], await Promise.all([...recs, ...ch].filter((x) => x.decidedAt).sort((a, b) => +b.decidedAt! - +a.decidedAt!).map(async (x) => ({ site: c.name(x.websiteId), title: x.title, url: x.url, at: x.decidedAt, ...(await effect(x.websiteId, x.url, x.decidedAt!)) }))), "Mark a recommendation as done, or approve a code change, and its effect is measured here.")] };
  },
  "github/repositories": async (c) => { const r = await repos(c, async (s) => { const i = await gh<{ private: boolean; default_branch: string; pushed_at: string; html_url: string }>(`/repos/${s.repo}`); return [{ repo: s.repo, url: i.html_url, access: i.private ? "private" : "public", branch: s.branch || i.default_branch, at: i.pushed_at }]; }); return { notes: r.notes, tables: [table([["repo", "Repository"], ["url", "Address", "url"], ["access", "Access", "status"], ["branch", "Live branch"], ["at", "Last push", "date"]], r.rows, r.empty)] }; },
  "github/branches": async (c) => { const r = await repos(c, async (s) => (await gh<{ name: string; protected: boolean }[]>(`/repos/${s.repo}/branches?per_page=100`)).map((b) => ({ branch: b.name, protected: b.protected ? "yes" : "no", by: b.name.startsWith("rankpilot/") ? "RankPilot" : "You" }))); return { notes: r.notes, tables: [table([["branch", "Branch"], ["by", "Created by"], ["protected", "Protected", "status"]], r.rows, r.empty)] }; },
  "github/pulls": async (c) => { const r = await repos(c, async (s) => (await gh<{ number: number; title: string; state: string; merged_at: string | null; created_at: string; html_url: string; user: { login: string } | null }[]>(`/repos/${s.repo}/pulls?state=all&per_page=30`)).map((p) => ({ title: `#${p.number} ${p.title}`, status: p.merged_at ? "merged" : p.state, by: p.user?.login, at: p.created_at, url: p.html_url }))); return { notes: r.notes, tables: [table([["title", "Pull request"], ["status", "Status", "status"], ["by", "Opened by"], ["at", "Opened", "date"], ["url", "Address", "url"]], r.rows, r.empty)] }; },
  "github/builds": async (c) => { const r = await repos(c, async (s) => { const runs = (await gh<{ workflow_runs: { name: string; head_branch: string; status: string; conclusion: string | null; created_at: string; html_url: string }[] }>(`/repos/${s.repo}/actions/runs?per_page=20`)).workflow_runs; const live = s.branch ? [{ name: "Latest version of the live branch", branch: s.branch, status: await checksFor(s.repo, s.branch), at: null, url: null }] : []; return [...live, ...runs.map((x) => ({ name: x.name, branch: x.head_branch, status: x.conclusion ?? x.status, at: x.created_at, url: x.html_url }))]; }); return { notes: ["From GitHub Actions and other services that report to GitHub.", ...r.notes], tables: [table([["name", "Test"], ["branch", "Branch"], ["status", "Result", "status"], ["at", "Started", "date"], ["url", "Details", "url"]], r.rows, r.empty)] }; },
  "deployments/overview": async (c) => { const [d, m] = await Promise.all([deployments(c), merged(c)]); const seen = new Set<string>(); return { notes: [DEPLOY_NOTE, ...d.notes], tables: [table(DEPLOY, d.rows.filter((r: Row) => { const k = `${r.site} ${r.env}`; return !seen.has(k) && seen.add(k); }), d.empty, "Latest deployment of each website"), table(MERGED, m.slice(0, 5), "No RankPilot change has gone live yet.", "Latest RankPilot changes")] }; },
  "deployments/history": async (c) => { const [d, m] = await Promise.all([deployments(c), merged(c)]); return { notes: [DEPLOY_NOTE, ...d.notes], tables: [table(MERGED, m, "No RankPilot change has gone live yet.", "RankPilot changes"), table(DEPLOY, d.rows, d.empty, "Deployments")] }; },
  "deployments/failed": async (c) => { const [d, m] = await Promise.all([deployments(c), merged(c, { health: "problem" })]); return { notes: d.notes, tables: [table(MERGED, m, "None.", "Changes after which the website had a problem"), table(DEPLOY, d.rows.filter((r: Row) => r.status === "failure" || r.status === "error"), "None of the latest 10 per repository failed.", "Failed deployments")] }; },
  "system/notifications": async (c) => {
    const since = new Date(Date.now() - 7 * 864e5);
    const [runs, issues, changes, syncs, q] = await Promise.all([
      db.agentRun.findMany({ where: { ...c.where, status: "failed", startedAt: { gte: since } }, orderBy: { startedAt: "desc" }, take: 50 }),
      db.issue.findMany({ where: { ...c.where, status: "open", severity: "critical" }, orderBy: { firstSeen: "desc" }, take: 50 }),
      db.codeChange.findMany({ where: { ...c.where, OR: [{ status: "pending" }, { health: "problem" }] }, orderBy: { createdAt: "desc" }, take: 50 }),
      db.syncState.findMany({ where: { ...c.where, status: "error" } }), keys(c, "query")]);
    const lost = q.filter((r) => r.prevClicks >= 10 && r.clicks < r.prevClicks / 2);
    return { tables: [table([["kind", "Type", "status"], ["text", "What happened"], ["at", "When", "date"]], [
      ...changes.map((x) => ({ site: c.name(x.websiteId), kind: x.status === "pending" ? "approval" : "problem", text: x.status === "pending" ? `Waiting for your approval: ${x.title}` : `Problem after "${x.title}": ${x.healthDetail}`, at: x.decidedAt ?? x.createdAt })),
      ...issues.map((i) => ({ site: c.name(i.websiteId), kind: "critical", text: `${i.title}: ${i.url}`, at: i.firstSeen })),
      ...syncs.map((s) => ({ site: c.name(s.websiteId), kind: "failed", text: s.error, at: null })),
      ...lost.map((r) => ({ site: r.site, kind: "drop", text: `"${r.key}" lost more than half its clicks (${r.prevClicks} to ${r.clicks})`, at: null })),
      ...runs.map((r) => ({ site: c.name(r.websiteId), kind: "failed", text: `${AGENTS[r.agent as AgentId]?.name ?? r.agent}: ${r.summary}`, at: r.startedAt })),
    ], "Nothing needs you right now.")] };
  },
  "system/activity": async () => {
    const [log, sites] = await Promise.all([db.auditLog.findMany({ orderBy: { id: "desc" }, take: LIMIT }), db.website.findMany({ select: { id: true, name: true } })]);
    const TOOL: Record<string, string> = { "search-console": "Search Console", analytics: "Google Analytics", adsense: "Google AdSense", github: "GitHub", pagespeed: "PageSpeed Insights", serpapi: "SerpApi", pexels: "Pexels", dataforseo: "DataForSEO" };
    // The log keeps the address that was called; show what it was about.
    const about = (t: string | null) => { const site = sites.find((w) => t?.includes(w.id)), tool = t?.match(/^tools\/([^/]+)/)?.[1], ai = t?.match(/^ai\/providers\/([^/]+)/)?.[1]; return site?.name ?? (tool ? TOOL[tool] ?? tool : ai ? ai[0].toUpperCase() + ai.slice(1) : null); };
    return { tables: [table([["ts", "Time", "date"], ["user", "Who"], ["action", "Action"], ["about", "About"]], log.map((r) => ({ ts: r.ts, user: r.user, action: r.action, about: about(r.target) })), "No activity yet. Changes made in RankPilot are recorded here.")] };
  },
};
const sum = (g: Pair[]) => g.reduce((a, p) => a + p.impressions, 0);
const competing = (g: Pair[]) => g.filter((p) => p.impressions >= Math.max(10, sum(g) * 0.1)).length >= 2;
const pick = ({ query, page, clicks, impressions, position }: Pair) => ({ query, page, clicks, impressions, position });

@Controller("view")
export class ViewsController {
  @Get(":section/:view")
  async view(@Param("section") section: string, @Param("view") view: string, @Query("site") site?: string): Promise<View> {
    const key = `${section}/${view}`;
    if (!Object.hasOwn(VIEWS, key)) throw new NotFoundException("Page not found");
    const sites = await db.website.findMany({ where: site ? { id: site } : {}, select: { id: true, name: true, domain: true, repo: true, branch: true }, orderBy: { name: "asc" } });
    // Two websites may share a name, so the domain keeps them apart.
    const labels = new Map(sites.map((s) => [s.id, sites.some((x) => x !== s && x.name === s.name) ? s.domain : s.name]));
    const ids = sites.map((s) => s.id);
    return VIEWS[key]({ ids, where: { websiteId: { in: ids } }, name: (id) => labels.get(id) ?? "", sites: sites.map((s) => ({ ...s, name: labels.get(s.id)! })) });
  }
}
