import { aboutOf, actionOf, changesIn, tidySummary } from "./activity.ts";
import { aiLabel } from "./ai.ts";
import type { BingData } from "./bing.ts";
import { db } from "./db.ts";
import type { IndexReport } from "./indexing.ts";
import { AGENTS, type AgentId } from "./pipeline.ts";

export interface Line { text: string; note?: string | null; url?: string | null; tone?: "good" | "warn" | "bad" }
export interface ActivityDetail { facts: [label: string, value: string][]; sections: { title: string; lines: Line[]; more?: number }[]; steps: { ts: Date; level: string; message: string }[] }
const SHOW = 30;
const n = (x: number) => x.toLocaleString("en-US");
const time = (d: Date) => d.toLocaleTimeString("en-GB");
const path = (u: string) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return u; } };
export function took(ms: number): string { const s = Math.round(ms / 1000); return s < 1 ? "Less than a second" : s < 60 ? `${s} second${s === 1 ? "" : "s"}` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`; }
const part = (title: string, lines: Line[], total = lines.length) => ({ title, lines: lines.slice(0, SHOW), ...(total > SHOW ? { more: total - SHOW } : {}) });
const STATE: Record<string, [string, Line["tone"]]> = { completed: ["Finished", "good"], failed: ["Failed", "bad"], skipped: ["Skipped", undefined], running: ["Working", "warn"], preparing: ["Being prepared", "warn"], pending: ["Waits for your approval", "warn"], merged: ["Approved and in your code", "good"], rejected: ["Rejected", undefined], writing: ["Being written", "warn"], ready: ["Waits for your approval", "warn"], published: ["Published", "good"], proposed: ["Waits for your decision", "warn"], accepted: ["Accepted", "good"], done: ["Done", "good"], open: ["Open", "warn"], resolved: ["Fixed", "good"], ignored: ["Ignored", undefined] };
const stateOf = (s: string) => STATE[s]?.[0] ?? s;

/** Groups addresses by the kind of problem. */
function byTitle(list: { title: string; url: string }[], tone?: Line["tone"]): Line[] {
  const m = new Map<string, string[]>();
  for (const i of list) m.set(i.title, [...(m.get(i.title) ?? []), i.url]);
  return [...m].sort((a, b) => b[1].length - a[1].length).map(([title, urls]) => ({ text: `${title}: ${n(urls.length)} page${urls.length === 1 ? "" : "s"}`, note: urls.slice(0, 5).map(path).join(", ") + (urls.length > 5 ? ` and ${urls.length - 5} more` : ""), tone }));
}

type Thing = { facts: ActivityDetail["facts"]; sections: ActivityDetail["sections"] };
async function changeDetail(id: string): Promise<Thing | null> {
  const c = await db.codeChange.findUnique({ where: { id } });
  if (!c) return null;
  const edits = c.edits as { path?: string }[], files = [...new Set(edits.flatMap((e) => e.path ?? []))];
  return { facts: [["Code change", c.title], ["State now", stateOf(c.status)], ["Risk", c.risk[0].toUpperCase() + c.risk.slice(1)], ...(c.decidedBy && c.decidedAt ? [["Decided by", c.decidedBy.startsWith("Owner (") ? "You" : c.decidedBy] as [string, string]] : [])], sections: [
    ...(c.summary ? [part("What it does", [{ text: c.summary }])] : []), ...(c.error ? [part("Why it stopped", [{ text: c.error, tone: "bad" }])] : []),
    ...(files.length ? [part("Files", files.map((f) => ({ text: f })))] : []), ...(c.prUrl ? [part("On GitHub", [{ text: `Pull request #${c.prNumber}`, url: c.prUrl }])] : []),
    ...(c.healthDetail ? [part("Website check afterwards", [{ text: c.healthDetail, tone: c.health === "ok" ? "good" : "bad" }])] : []),
    part("Reason", c.reason.split("\n").filter(Boolean).map((text) => ({ text }))),
  ] };
}
async function articleDetail(id: string): Promise<Thing | null> {
  const a = await db.article.findUnique({ where: { id } });
  if (!a) return null;
  return { facts: [["Page", a.topic], ["Kind", a.kind], ["State now", stateOf(a.status)], ...(a.keyword ? [["Main keyword", a.keyword] as [string, string]] : [])], sections: [...(a.reason ? [part("Why this page", [{ text: a.reason }])] : []), ...(a.error ? [part("Why it stopped", [{ text: a.error, tone: "bad" }])] : []), ...(a.notes ? [part("What was asked", [{ text: a.notes }])] : [])] };
}

/** What one agent found, read from the saved results of that moment. */
async function resultsOf(r: { websiteId: string; agent: string; cycleId: string; ai: string | null; summary: string | null; startedAt: Date; finishedAt: Date | null }): Promise<ActivityDetail["sections"]> {
  const websiteId = r.websiteId, end = r.finishedAt ?? new Date(), within = { gte: r.startedAt, lte: new Date(+end + 1000) };
  switch (r.agent) {
    case "crawler": {
      const now = await db.crawlRun.findFirst({ where: { websiteId, createdAt: within }, include: { pages: true } });
      if (now && !now.pages.length && now.status === "completed") return [part("Pages", [{ text: "The pages of this check are no longer kept. RankPilot keeps them for the newest 7 checks." }])];
      if (!now?.pages.length) return [];
      const before = await db.crawlRun.findFirst({ where: { websiteId, status: "completed", createdAt: { lt: now.createdAt } }, orderBy: { createdAt: "desc" }, include: { pages: { select: { url: true } } } });
      const data = (p: (typeof now.pages)[number]) => p.data as { redirectTo?: string | null; noindex?: boolean }, info = now.info as { sitemapUrls?: number; notInSitemap?: string[] } | null;
      const open = now.pages.filter((p) => p.status === 200 && !data(p).redirectTo), moved = now.pages.filter((p) => data(p).redirectTo), broken = now.pages.filter((p) => p.status >= 400 || p.status === 0), hidden = open.filter((p) => data(p).noindex);
      const old = new Set(before?.pages.map((p) => p.url)), urls = new Set(now.pages.map((p) => p.url)), fresh = old.size ? [...urls].filter((u) => !old.has(u)) : [], gone = [...old].filter((u) => !urls.has(u));
      const list = (title: string, l: string[], tone?: Line["tone"]) => (l.length ? [part(title, l.map((u) => ({ text: path(u), url: u, tone })), l.length)] : []);
      return [part("What was opened", [{ text: `${n(open.length)} pages open normally`, tone: "good" }, { text: `${n(moved.length)} addresses lead to another page` }, { text: `${n(broken.length)} broken pages`, tone: broken.length ? "bad" : "good" }, { text: `${n(hidden.length)} pages are hidden from Google with noindex` }, ...(info?.sitemapUrls !== undefined ? [{ text: `${n(info.sitemapUrls)} pages are in the sitemap` + (info.notInSitemap?.length ? `, ${n(info.notInSitemap.length)} are missing there` : "") }] : []), ...(open.length ? [{ text: `The server answers in ${n(Math.round(open.reduce((a, p) => a + p.responseMs, 0) / open.length))} ms on average` }] : [])]),
        ...list("Broken pages", broken.map((p) => p.url), "bad"), ...list("New since the check before", fresh), ...list("No longer found", gone, "warn"), ...list("Missing in the sitemap", info?.notInSitemap ?? [], "warn"),
        part("Slowest pages", [...open].sort((a, b) => b.responseMs - a.responseMs).slice(0, 5).map((p) => ({ text: path(p.url), note: `${n(p.responseMs)} ms`, url: p.url })))];
    }
    case "seo": {
      const [fresh, fixed, open] = await Promise.all([db.issue.findMany({ where: { websiteId, firstSeen: within } }), db.issue.findMany({ where: { websiteId, resolvedAt: within } }), db.issue.findMany({ where: { websiteId, status: "open" } })]);
      return [...(fresh.length ? [part("New problems", byTitle(fresh, "bad"))] : []), ...(fixed.length ? [part("Fixed", byTitle(fixed, "good"))] : []), ...(open.length ? [part("Still open today", byTitle(open, "warn"))] : [])];
    }
    case "growth": {
      const last = await db.agentRun.aggregate({ where: { cycleId: r.cycleId, agent: "growth" }, _max: { finishedAt: true } }), to = new Date(+(last._max.finishedAt ?? end) + 20_000);
      const recs = (await db.recommendation.findMany({ where: { websiteId, createdAt: { gte: end, lte: to } } })).filter((x) => !r.ai || !x.ai || x.ai.includes(aiLabel(r.ai) ?? r.ai));
      const all = Number(/^\d+/.exec(r.summary ?? "")?.[0] ?? 0), known = all - recs.length;
      return [part("New suggestions", recs.length ? [... recs.map((x) => ({ text: x.title, note: `${stateOf(x.status)}. ${x.action}`, url: x.url })), ...(known > 0 ? [{ text: `${known} more ${known === 1 ? "was" : "were"} left out, because you already have this advice` }] : [])] : [{ text: "None was new. RankPilot had already given you this advice." }])];
    }
    case "competitors": {
      const [list, ideas] = await Promise.all([db.competitor.findMany({ where: { websiteId }, orderBy: { rank: "asc" } }), db.serviceIdea.findMany({ where: { websiteId, createdAt: within } })]);
      const pages = list.flatMap((c) => (c.newPages as { url: string; title: string; foundAt: string }[]).filter((p) => +new Date(p.foundAt) >= +r.startedAt && +new Date(p.foundAt) <= +end + 1000).map((p) => ({ text: p.title, note: c.domain, url: p.url })));
      const bad = list.filter((c) => c.error);
      return [...(pages.length ? [part("New pages of competitors", pages)] : []), ...(ideas.length ? [part("Services you do not have", ideas.map((i) => ({ text: i.name, note: i.text })))] : []), ...(bad.length ? [part("Could not be read at the last check", bad.map((c) => ({ text: c.domain, note: c.error, tone: "warn" as const })))] : [])];
    }
    case "search": {
      const through = /\d{4}-\d{2}-\d{2}/.exec(r.summary ?? "")?.[0];
      if (!through) return [];
      const days = await db.searchDaily.findMany({ where: { websiteId, date: { lte: through } }, orderBy: { date: "desc" }, take: 7 });
      return [part("The newest days from Google", days.map((d) => ({ text: d.date, note: `${n(d.clicks)} clicks, seen ${n(d.impressions)} times, position ${d.position.toFixed(1)}` })))];
    }
    case "index": {
      const row = await db.research.findFirst({ where: { websiteId, kind: "google-index" }, orderBy: { createdAt: "desc" } }), pages = (row?.data as unknown as IndexReport | undefined)?.pages.filter((p) => p.state !== "in") ?? [];
      // Only the newest check is kept in full.
      if (!row || row.createdAt > within.lte || !pages.length) return [];
      return [part("Why pages are not in Google", byTitle(pages.map((p) => ({ title: p.reason, url: p.url })), "warn"))];
    }
    case "content": {
      const list = await db.pageCheck.findMany({ where: { websiteId, checkedAt: within }, orderBy: { score: "asc" } });
      return list.length ? [part("Pages that were read", list.map((p) => ({ text: `${path(p.url)}: ${p.score} of 100`, note: p.verdict, url: p.url, tone: p.score >= 80 ? "good" as const : p.score >= 60 ? "warn" as const : "bad" as const })))] : [];
    }
    case "speed": {
      const list = await db.pageSpeed.findMany({ where: { websiteId, createdAt: within }, orderBy: { score: "asc" } });
      return list.length ? [part("Speed scores", list.map((p) => { const lab = p.lab as { device?: string; lcp?: number | null }; return { text: `${path(p.url)}: ${p.score} of 100`, note: `${lab.device === "desktop" ? "Computer" : "Phone"}${lab.lcp ? `, main part opens in ${(lab.lcp / 1000).toFixed(1)} s` : ""}`, url: p.url, tone: p.score >= 90 ? "good" as const : p.score >= 50 ? "warn" as const : "bad" as const }; }))] : [];
    }
    case "bing": {
      const row = await db.research.findFirst({ where: { websiteId, kind: "bing", createdAt: within } }), d = row?.data as unknown as BingData | undefined;
      if (!d) return [];
      return [part("What Bing sent", [{ text: d.from ? `Numbers from ${d.from} to ${d.through}` : "Bing has no numbers for the last month yet" }, { text: `${n(d.queries.length)} searches, ${n(d.pages.length)} pages and links to ${n(d.links.length)} pages` }]), ...(d.queries.length ? [part("Most seen searches", d.queries.slice(0, 10).map((x) => ({ text: x.key, note: `${n(x.clicks)} clicks, seen ${n(x.impressions)} times` })))] : [])];
    }
    case "reporter": {
      const date = /\d{4}-\d{2}-\d{2}/.exec(r.summary ?? "")?.[0], row = date ? await db.report.findUnique({ where: { websiteId_date: { websiteId, date } } }) : null;
      const c = row?.content as { aiSummary?: string | null; openIssues?: Record<string, number>; newIssues?: { title: string; url: string }[]; fixedIssues?: { title: string; url: string }[]; recommendations?: { title: string }[]; metrics?: { gsc?: { current?: Record<string, number>; previous?: Record<string, number> | null } } } | undefined;
      if (!row || !c) return [];
      const g = c.metrics?.gsc, open = Object.entries(c.openIssues ?? {});
      return [part(row.createdAt > within.lte ? "In the report of this day, which was updated later" : "In the report", [
        ...(g?.current ? [{ text: `Google, last 7 days: ${n(g.current.clicks ?? 0)} clicks, seen ${n(g.current.impressions ?? 0)} times`, note: g.previous ? `The 7 days before: ${n(g.previous.clicks ?? 0)} clicks, seen ${n(g.previous.impressions ?? 0)} times` : null }] : []),
        { text: open.length ? `Open issues: ${open.map(([s, x]) => `${n(x)} ${s}`).join(", ")}` : "No open issues" }, { text: `${n(c.newIssues?.length ?? 0)} new and ${n(c.fixedIssues?.length ?? 0)} fixed issues` }, { text: `${n(c.recommendations?.length ?? 0)} new suggestions` }]), ...(c.aiSummary ? [part("Summary by the AI", c.aiSummary.split("\n\n").map((text) => ({ text })))] : [])];
    }
    case "developer": return (await changeDetail(r.cycleId))?.sections ?? [];
    case "writer": return (await articleDetail(r.cycleId))?.sections ?? [];
    default: return [];
  }
}

const runLine = (r: { agent: string; ai: string | null; status: string; summary: string | null; startedAt: Date }): Line => ({ text: `${AGENTS[r.agent as AgentId]?.name ?? r.agent}${r.ai ? `, ${aiLabel(r.ai) ?? r.ai}` : ""}: ${stateOf(r.status)}`, note: r.summary && tidySummary(r.summary), tone: STATE[r.status]?.[1] });

/** Everything that is known about one line of the activity log. */
export async function activityDetail(key: string): Promise<ActivityDetail | null> {
  const kind = key[0], id = key.slice(1);
  if (kind === "r") {
    const r = await db.agentRun.findUnique({ where: { id }, include: { website: { select: { name: true } }, logs: { orderBy: { id: "asc" }, take: 200 } } });
    if (!r) return null;
    const own = r.agent === "developer" || r.agent === "writer", others = own ? 0 : await db.agentRun.count({ where: { cycleId: r.cycleId, agent: { not: r.agent } } }), thing = r.agent === "developer" ? await changeDetail(r.cycleId) : r.agent === "writer" ? await articleDetail(r.cycleId) : null;
    return { facts: [["Job", AGENTS[r.agent as AgentId]?.role ?? r.agent], ["Website", r.website.name], ["Result", stateOf(r.status)], ["Started", time(r.startedAt)], ...(r.finishedAt ? [["Finished", time(r.finishedAt)], ["Took", took(+r.finishedAt - +r.startedAt)]] as [string, string][] : []),
      ...(own ? [] : [["Part of", others > 3 ? `A full check with ${others} other agent runs` : others ? "A small run of agents that work together" : "Started alone"]] as [string, string][]),
      ...(r.ai || r.model ? [["AI", [aiLabel(r.ai), r.model].filter(Boolean).join(", ")]] as [string, string][] : []), ...(r.inputTokens + r.outputTokens ? [["Text used", `${n(r.inputTokens)} tokens read, ${n(r.outputTokens)} written`]] as [string, string][] : []), ...(r.costUsd > 0 ? [["Cost", `About $${r.costUsd.toFixed(3)}`]] as [string, string][] : []), ...(thing?.facts ?? [])],
      sections: await resultsOf(r), steps: r.logs.map(({ ts, level, message }) => ({ ts, level, message })) };
  }
  if (kind === "a" && /^\d{1,18}$/.test(id)) {
    const l = await db.auditLog.findUnique({ where: { id: BigInt(id) } });
    if (!l) return null;
    const clean = l.target.split("?")[0], uuid = /[0-9a-f-]{36}/.exec(clean)?.[0] ?? "", facts: ActivityDetail["facts"] = [["Done by", l.user.startsWith("Owner (") ? "You (login is off, so RankPilot cannot tell people apart)" : l.user], ["Time", time(l.ts)]], sections: ActivityDetail["sections"] = [];
    const about = aboutOf(l.target); if (about) facts.push(["About", about]);
    facts.push(...changesIn(l.target));
    if (!uuid && /^(settings|ai\/)/.test(clean) && !l.target.includes("?") && !/\/test$/.test(clean)) facts.push(["What changed", "Not recorded for this older entry. New entries show it."]);
    const [site, rec, service, issue] = await Promise.all([db.website.findUnique({ where: { id: uuid } }), db.recommendation.findUnique({ where: { id: uuid } }), db.serviceIdea.findUnique({ where: { id: uuid } }), db.issue.findUnique({ where: { id: uuid } })]);
    if (site) facts.push(["Website", `${site.name}, ${site.domain}`]);
    if (rec) { facts.push(["Recommendation", rec.title], ["State now", stateOf(rec.status)]); sections.push(part("Problem", [{ text: rec.problem, url: rec.url }]), part("What to do", [{ text: rec.action }])); }
    if (service) { facts.push(["Service", service.name], ["Your answer", service.status === "no" ? "No" : service.status === "asked" ? "Not answered" : "Yes"]); sections.push(part("What it is", [{ text: service.text, note: `Seen at ${(service.seenOn as string[]).join(", ")}` }])); }
    if (issue) facts.push(["Issue", issue.title], ["Page", issue.url], ["State now", stateOf(issue.status)]);
    const thing = clean.startsWith("changes/") ? await changeDetail(uuid) : clean.startsWith("articles/") ? await articleDetail(uuid) : null;
    if (thing) { facts.push(...thing.facts); sections.push(...thing.sections); }
    if (actionOf(`POST ${clean}`)?.kind === "agents") {
      const only = clean.split("/")[3], near = await db.agentRun.findMany({ where: { startedAt: { gte: l.ts, lte: new Date(+l.ts + 90_000) }, ...(uuid ? { websiteId: uuid } : {}), ...(only && only !== "all" && !["crawler", "setup", "seo"].includes(only) ? { agent: only } : { agent: { notIn: ["developer", "writer"] } }) }, select: { cycleId: true }, distinct: ["cycleId"] });
      const runs = await db.agentRun.findMany({ where: { cycleId: { in: near.map((x) => x.cycleId) } }, orderBy: { startedAt: "asc" }, take: 80, include: { website: { select: { name: true } } } });
      sections.push(part("What the agents did after that", runs.length ? runs.map((r) => { const x = runLine(r); return { ...x, text: `${r.website.name}, ${x.text}` }; }) : [{ text: "No agent started within a minute and a half. They were probably already working." }]));
    }
    return { facts, sections, steps: [] };
  }
  if (kind === "c") { const c = await changeDetail(id); return c && { ...c, steps: [] }; }
  if (kind === "d") {
    const r = await db.research.findFirst({ where: { id, kind: "deploy" } }), d = r?.data as { from?: string | null; to?: string | null; seconds?: number; changes?: string[]; log?: string[]; problem?: string | null } | undefined;
    if (!r || !d) return null;
    return { facts: [["Started", time(r.createdAt)], ...(d.seconds ? [["Took", took(d.seconds * 1000)] as [string, string]] : []), ["Version before", d.from?.slice(0, 7) ?? "Unknown"], ["New version", d.to?.slice(0, 7) ?? "Unknown"]], sections: [...(d.problem ? [part("Why it stopped", [{ text: d.problem, tone: "bad" }])] : []), ...(d.changes?.length ? [part("Changes that went live", d.changes.map((text) => ({ text })))] : []), ...(d.log?.length ? [part("Steps on the server", d.log.map((text) => ({ text })))] : [])], steps: [] };
  }
  return null;
}
