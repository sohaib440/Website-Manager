import { aiLabel, JOBS } from "./ai.ts";
import { ROBOT } from "./changes.ts";
import { db } from "./db.ts";
import { AGENTS, type AgentId } from "./pipeline.ts";
import { SETTINGS } from "./settings.ts";

export type ActivityKind = "agents" | "changes" | "content" | "settings" | "access";
/** Plain words for every request that changes something, what it belongs to, and the page where it can be seen. */
const ACTIONS: [RegExp, string, ActivityKind, string?][] = [
  [/^POST auth\/login/, "Logged in", "access"], [/^POST auth\/logout/, "Logged out", "access"], [/^POST auth\/setup/, "Created the administrator account", "access"],
  [/^POST users/, "Added a user", "access", "/system/users"], [/^DELETE users/, "Removed a user", "access", "/system/users"], [/^POST security/, "Logged out other sessions", "access", "/system/security"],
  [/^POST websites\/.+\/run/, "Started all agents", "agents", "/agents"], [/^POST agents\/run/, "Started agents", "agents", "/agents"],
  [/^POST websites$/, "Added a website", "settings", "/websites"], [/^PATCH websites/, "Edited a website", "settings", "/websites"], [/^DELETE websites/, "Removed a website", "settings", "/websites"],
  [/^POST changes\/.+\/approve/, "Approved a code change", "changes", "/approvals?show=approved"], [/^POST changes\/.+\/reject/, "Rejected a code change", "changes", "/approvals?show=rejected"], [/^POST changes\/.+\/rollback/, "Asked to undo a code change", "changes", "/approvals"],
  [/^POST servers\/.+\/deploy/, "Started a deployment", "changes", "/deployments"], [/^POST servers\/.+\/check/, "Checked the live server", "changes", "/deployments"], [/^PUT servers/, "Connected or edited the live server", "changes", "/deployments"], [/^PATCH servers/, "Changed automatic deployment", "changes", "/deployments"], [/^DELETE servers/, "Disconnected the live server", "changes", "/deployments"],
  [/\/fix$/, "Asked an AI to prepare a fix", "changes", "/approvals"], [/^PATCH recommendations/, "Decided on a recommendation", "changes", "/recommendations"], [/^PATCH issues/, "Changed an issue", "changes", "/audits"],
  [/^POST structure\/links/, "Asked for links between pages", "changes", "/structure"], [/^POST results\/check/, "Checked which changes are live", "changes", "/results"], [/^POST placement\/fix/, "Asked for the right page for a search", "changes", "/keywords/research"], [/^POST structure\/clash/, "Asked to fix competing pages", "changes", "/structure"],
  [/^POST articles\/.+\/images/, "Asked for new images", "content", "/approvals"], [/^POST articles\/.+\/rewrite/, "Asked for a new draft", "content", "/approvals"], [/^POST articles\/.+\/reject/, "Rejected a page", "content", "/approvals?show=rejected"], [/^POST articles\/.+\/published/, "Marked a page as published", "content", "/approvals"], [/^POST articles\/.+\/prepare/, "Prepared a page for publishing", "content", "/approvals"], [/^POST articles$/, "Asked for a new page", "content", "/approvals"],
  [/^POST services\//, "Answered a question about a service", "content", "/approvals"], [/^POST gaps\/run/, "Checked content gaps", "content", "/competitors/gaps"], [/^POST research/, "Ran a paid SEO lookup", "content", "/keywords/research"], [/^POST tracked/, "Changed tracked keywords", "content", "/keywords/tracked"],
  [/^POST autostart/, "Changed the start with Windows", "settings", "/system/general"], [/^POST tools\//, "Tested an SEO tool", "settings", "/system/seo-tools"], [/^POST github\/connect/, "Connected a GitHub repository", "settings", "/system/seo-tools?tool=github"], [/^DELETE google/, "Disconnected a Google account", "settings", "/system/seo-tools"],
  [/^PUT ai\//, "Changed an AI", "settings", "/system/ai-model"], [/^DELETE ai\//, "Disconnected an AI", "settings", "/system/ai-model"], [/^POST ai\//, "Tested an AI", "settings", "/system/ai-model"], [/^PUT settings/, "Changed settings", "settings", "/system/general"], [/^POST backup/, "Restored a backup", "settings", "/system/backup"],
];
/** `request` is the method and the path, such as "POST agents/run". */
export const actionOf = (request: string) => { const a = ACTIONS.find(([re]) => re.test(request)); return a ? { text: a[1], kind: a[2], href: a[3] ?? null } : null; };

const ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/;
/** Settings whose value is not a secret and says what was decided. */
const OPEN_VALUES = ["changesPaused", "autoPublish", "autoPrepare", "disabledAgents", "nightlyHour", "aiMonthlyBudgetUsd"];
/** What the log keeps besides the address: names, and only values from this short list. Everything else could be a key or a password. */
export function targetOf(path: string, body: unknown): string {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>, more = new URLSearchParams();
  const keep = (k: string, v: unknown) => { if (["string", "number", "boolean"].includes(typeof v) && String(v).length <= 200) more.set(k, String(v)); };
  if (path === "settings") { for (const k of OPEN_VALUES) keep(k, b[k]); path = ["settings", Object.keys(b).filter((k) => Object.hasOwn(SETTINGS, k)).join(",")].filter(Boolean).join("/"); }
  else if (path === "agents/run") path = `agents/run/${typeof b.site === "string" && ID.test(b.site) ? ID.exec(b.site)![0] : "all"}/${typeof b.agent === "string" && Object.hasOwn(AGENTS, b.agent) ? b.agent : "all"}`;
  else if (/^ai\/providers\/[^/]+$/.test(path)) {
    keep("model", b.model); keep("limit", b.limit); if (b.key) more.set("key", "changed");
    for (const [k, v] of Object.entries((b.jobs && typeof b.jobs === "object" ? b.jobs : {}) as object)) if (Object.hasOwn(JOBS, k) && typeof v === "boolean") more.append(v ? "on" : "off", k);
  }
  else if (/^(recommendations|issues)\/[^/]+$/.test(path)) keep("status", b.status);
  else if (/^servers\/[^/]+$/.test(path)) keep("auto", b.auto);
  const extra = more.toString();
  return extra ? `${path}?${extra}` : path;
}
/** The kept values in plain words. */
export function changesIn(target: string): [string, string][] {
  const p = new URLSearchParams(target.split("?")[1] ?? ""), yes = (v: string) => (v === "true" ? "On" : v === "false" || !v ? "Off" : v), jobs = (k: string) => p.getAll(k).map((j) => JOBS[j as keyof typeof JOBS]?.label ?? j).join(", ");
  return [...new Set(p.keys())].map((k): [string, string] => {
    const v = p.get(k) ?? "";
    if (k === "on") return ["Turned on", jobs("on")]; if (k === "off") return ["Turned off", jobs("off")];
    if (k === "key") return ["Key", "A new key was saved"]; if (k === "model") return ["Model", v]; if (k === "limit") return ["Monthly limit", `${Number(v).toLocaleString("en-US")} tokens`];
    if (k === "status") return ["Changed to", v[0].toUpperCase() + v.slice(1)]; if (k === "auto") return ["Deploy by itself", yes(v)];
    if (k === "disabledAgents") return ["Agents turned off", v.split(",").filter(Boolean).map((a) => AGENTS[a as AgentId]?.name ?? a).join(", ") || "None"]; if (k === "nightlyHour") return ["Daily check", `${v.padStart(2, "0")}:00`];
    return [SETTING_NAMES[k as keyof typeof SETTINGS] ?? k, yes(v)];
  });
}
export const tidySummary = (t: string) => t.replace(/\b(\d+) ([a-z ]+)\(s\)/g, (_, n, w) => `${n} ${w}${n === "1" ? "" : "s"}`).replace(/^Needs you:\s*/, "");

const SETTING_NAMES: Record<keyof typeof SETTINGS, string> = { googleClientId: "Google login", googleClientSecret: "Google login", anthropicApiKey: "Claude key", githubToken: "GitHub", dataforseoLogin: "DataForSEO", dataforseoPassword: "DataForSEO", pagespeedKey: "PageSpeed Insights", serpapiKey: "SerpApi", pexelsKey: "Pexels", pixabayKey: "Pixabay", bingKey: "Bing Webmaster Tools", changesPaused: "Pause code changes", autoPublish: "Publish safe fixes", autoPrepare: "Prepare fixes by itself", disabledAgents: "Agents on or off", nightlyHour: "Time of the daily check", aiEmpty: "AIs without credit", aiProviders: "AIs", deployServers: "Live servers", aiModel: "AI model", aiMonthlyBudgetUsd: "AI budget" };
const TOOLS: Record<string, string> = { "search-console": "Search Console", analytics: "Google Analytics", adsense: "Google AdSense", github: "GitHub", pagespeed: "PageSpeed Insights", serpapi: "SerpApi", pexels: "Pexels", pixabay: "Pixabay", dataforseo: "DataForSEO", bing: "Bing Webmaster Tools" };
/** What an entry was about, as far as the address tells. */
export function aboutOf(target: string): string | null {
  const [a, b, c, d] = target.split("?")[0].split("/");
  if (a === "settings" && b) return [...new Set(b.split(",").map((k) => SETTING_NAMES[k as keyof typeof SETTINGS] ?? k))].join(", ");
  if (a === "agents" && d) return d === "all" ? "All agents" : AGENTS[d as AgentId]?.name ?? d;
  if (a === "tools") return TOOLS[b] ?? b ?? null;
  if (a === "ai" && c) return aiLabel(c) ?? c;
  return null;
}

export interface ActivityEntry { id: string; at: Date; /** The first one, when several are joined. */ since: Date; count: number; /** When each of them happened, newest first. */ times: Date[]; /** How long it took, for agents. */ ms: number | null; by: "person" | "agent" | "system"; who: string; kind: ActivityKind; action: string; about: string | null; detail: string | null; siteId: string | null; site: string | null; href: string | null; state: "ok" | "needs" | "failed" | "running" }
const JOIN_MS = 15 * 60_000, SAME_PROBLEM_MS = 12 * 3600_000;
/** The same action on the same thing within a quarter of an hour is one line with a count. So is the same problem within half a day. Expects the newest first. */
export function joinRepeats(list: ActivityEntry[]): ActivityEntry[] {
  const out: ActivityEntry[] = [], open = new Map<string, ActivityEntry>();
  for (const e of list) {
    const key = JSON.stringify([e.by, e.who, e.action, e.about, e.siteId, e.state, e.detail]), g = open.get(key);
    if (g && +g.since - +e.since <= (e.state === "failed" ? SAME_PROBLEM_MS : e.by === "person" ? JOIN_MS : -1)) { g.count += e.count; g.since = e.since; if (g.times.length < 50) g.times.push(e.at); } else { const n = { ...e, times: [e.at] }; open.set(key, n); out.push(n); }
  }
  return out;
}

const MAX = 5000;
/** People, agents and deployments in one list. Entries that belong to no single website are always included. */
export async function activityLog(site: string | undefined, days: number | null): Promise<{ entries: ActivityEntry[]; first: Date | null; more: boolean }> {
  const since = days ? new Date(Date.now() - days * 864e5) : new Date(0), where = site ? { websiteId: site } : {};
  const [log, runs, robot, deploys, sites, first] = await Promise.all([
    db.auditLog.findMany({ where: { ts: { gte: since } }, orderBy: { id: "desc" }, take: MAX }),
    db.agentRun.findMany({ where: { ...where, startedAt: { gte: since }, status: { not: "skipped" } }, orderBy: { startedAt: "desc" }, take: MAX, select: { id: true, websiteId: true, ai: true, agent: true, status: true, summary: true, startedAt: true, finishedAt: true } }),
    db.codeChange.findMany({ where: { ...where, decidedBy: ROBOT, decidedAt: { gte: since } }, select: { id: true, websiteId: true, title: true, status: true, decidedAt: true } }),
    db.research.findMany({ where: { ...where, kind: "deploy", createdAt: { gte: since } } }),
    db.website.findMany({ select: { id: true, name: true } }),
    db.auditLog.findFirst({ orderBy: { id: "asc" }, select: { ts: true } }),
  ]);
  const ids = [...new Set(log.flatMap((l) => ID.exec(l.target)?.[0] ?? []))], byId = { where: { id: { in: ids } } };
  const [changes, articles, recs, services, issues] = await Promise.all([db.codeChange.findMany({ ...byId, select: { id: true, websiteId: true, title: true } }), db.article.findMany({ ...byId, select: { id: true, websiteId: true, topic: true } }), db.recommendation.findMany({ ...byId, select: { id: true, websiteId: true, title: true } }), db.serviceIdea.findMany({ ...byId, select: { id: true, websiteId: true, name: true } }), db.issue.findMany({ ...byId, select: { id: true, websiteId: true, title: true } })]);
  const things = new Map<string, { siteId: string; about: string | null }>([...sites.map((s) => [s.id, { siteId: s.id, about: null }] as const), ...[...changes, ...recs, ...issues].map((x) => [x.id, { siteId: x.websiteId, about: x.title }] as const), ...articles.map((x) => [x.id, { siteId: x.websiteId, about: x.topic }] as const), ...services.map((x) => [x.id, { siteId: x.websiteId, about: x.name }] as const)]);
  const name = (id: string | null) => sites.find((s) => s.id === id)?.name ?? null;
  const row = (e: Omit<ActivityEntry, "since" | "count" | "site" | "times" | "ms"> & { ms?: number | null }): ActivityEntry => ({ ms: null, ...e, since: e.at, count: 1, times: [e.at], site: name(e.siteId) });
  const people = log.map((l) => {
    const thing = things.get(ID.exec(l.target)?.[0] ?? ""), known = actionOf(l.action) ?? ACTIONS.filter(([, text]) => text === l.action).map(([, text, kind, href]) => ({ text, kind, href: href ?? null }))[0];
    return row({ id: `a${l.id}`, at: l.ts, by: "person", who: l.user.startsWith("Owner (") ? "You" : l.user, kind: known?.kind ?? "settings", action: known?.text ?? (l.action === "Started the agents" ? "Started all agents" : l.action === "Requested a rollback" ? "Asked to undo a code change" : /^[A-Z]+ /.test(l.action) ? "Changed something" : l.action), about: thing?.about ?? aboutOf(l.target), detail: changesIn(l.target).map(([k, v]) => `${k}: ${v}`).join(". ") || null, siteId: thing?.siteId ?? null, href: known?.href ?? null, state: "ok" });
  }).filter((e) => !site || !e.siteId || e.siteId === site);
  const system = [
    ...robot.map((c) => row({ id: `c${c.id}`, at: c.decidedAt!, by: "system", who: "RankPilot", kind: "changes", action: c.status === "merged" ? "Published a safe fix by itself" : "Closed a code change by itself", about: c.title, detail: null, siteId: c.websiteId, href: "/approvals?show=approved", state: "ok" })),
    ...deploys.map((r) => { const d = r.data as { state?: string; same?: boolean; problem?: string | null; changes?: string[] }, bad = d.state === "failed"; return row({ id: `d${r.id}`, at: r.createdAt, by: "system", who: "RankPilot", kind: "changes", action: d.state === "running" ? "Deploying to the live server" : bad ? "Deployment failed" : d.same ? "The live server was already up to date" : "Deployed to the live server", about: d.changes?.join(", ") || null, detail: d.problem ?? null, siteId: r.websiteId, href: "/deployments", state: bad ? "failed" : d.state === "running" ? "running" : "ok" }); }),
  ];
  const NEEDS = /^Needs you:/;
  const agents = runs.map((r) => row({ id: `r${r.id}`, ms: r.finishedAt && +r.finishedAt - +r.startedAt, at: r.startedAt, by: "agent", who: AGENTS[r.agent as AgentId]?.name ?? r.agent, kind: "agents", action: AGENTS[r.agent as AgentId]?.name ?? r.agent, about: r.ai ? aiLabel(r.ai) ?? null : null, detail: r.summary ? tidySummary(r.summary) : (r.status === "running" ? "Working now" : null), siteId: r.websiteId, href: "/agents", state: r.status === "failed" ? (NEEDS.test(r.summary ?? "") ? "needs" : "failed") : r.status === "running" ? "running" : "ok" }));
  return { entries: joinRepeats([...people, ...system, ...agents].sort((a, b) => +b.at - +a.at)), first: first?.ts ?? null, more: log.length === MAX || runs.length === MAX };
}
