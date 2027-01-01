import type { Prisma, Website } from "@prisma/client";
import { db } from "./db.ts";
import { searchKeys } from "./metrics.ts";
import { api } from "./net.ts";
import { getSetting } from "./settings.ts";

type Item = { url?: unknown; wastedMs?: number; wastedBytes?: number; node?: { nodeLabel?: string; selector?: string }; subItems?: { items?: { reason?: string }[] }; items?: unknown };
interface Audit { title: string; score: number | null; displayValue?: string; numericValue?: number; details?: { overallSavingsMs?: number; overallSavingsBytes?: number; items?: unknown } }
interface Category { score: number | null; auditRefs: { id: string; weight: number }[] }
interface Psi {
  lighthouseResult: { categories: Record<string, Category | undefined>; audits: Record<string, Audit> };
  loadingExperience?: { origin_fallback?: boolean; metrics?: Record<string, { percentile: number; category: string }> };
}
export type Device = "mobile" | "desktop";
/** One file or part of the page that causes a finding. */
export interface Culprit { name: string; note: string | null; ms: number; kib: number }
interface Lab { lcp: number | null; tbt: number | null; cls: number | null; device?: Device; /** Tests made together share this. */ round?: string; scores?: Record<string, number | null>; failed?: { area: string; id: string; title: string }[] }
interface Saved { id: string; title: string; value: string | null; ms: number; bytes: number; files?: Culprit[] }

const DAYS_BETWEEN = 7, PAGES = 6, AT_ONCE = 3, AREAS = ["accessibility", "best-practices", "seo"];
const device = (lab: unknown): Device => (lab as Lab).device ?? "mobile", roundOf = (lab: unknown) => (lab as Lab).round ?? "first";

/** The home page, the two busiest pages, and then one page of every other kind, the biggest kinds first. */
export function pagesToTest(start: string, busiest: string[], open: string[], max = PAGES): string[] {
  const kind = (u: string) => { const p = new URL(u).pathname.replace(/\/$/, ""); return p.slice(0, p.lastIndexOf("/")) || "/"; };
  const list = [...new Set([start, ...busiest])].slice(0, 3), kinds = new Map<string, string[]>();
  for (const u of open) if (new URL(u).pathname !== new URL(start).pathname) kinds.set(kind(u), [...(kinds.get(kind(u)) ?? []), u]);
  const done = new Set(list.filter((u) => u !== start).map(kind));
  for (const [k, urls] of [...kinds].sort((a, b) => b[1].length - a[1].length)) if (list.length < max && !done.has(k)) list.push(busiest.find((u) => urls.includes(u)) ?? urls[0]);
  return list.slice(0, max);
}

/** "/_next/image?url=%2Flogo.png&w=640" is the image logo.png. Files of other companies keep their domain. */
export function fileName(url: string, page: string): string {
  try {
    const u = new URL(url, page), inner = u.searchParams.get("url"), from = u.pathname.includes("/_next/image") && inner ? new URL(inner, u) : u;
    const name = decodeURIComponent(from.pathname.split("/").pop() || from.pathname);
    return from.host === new URL(page).host ? name : `${name === "/" ? "" : `${name} `}from ${from.host}`.trim();
  } catch { return url.slice(0, 80); }
}
/** The files behind a finding, the biggest first. */
export function culprits(id: string, details: { items?: unknown } | undefined, page: string): Culprit[] {
  const found = new Map<string, Culprit>();
  const walk = (x: unknown, depth: number): void => {
    if (Array.isArray(x)) { for (const y of x) walk(y, depth); return; }
    if (!x || typeof x !== "object" || depth > 3) return;
    const i = x as Item, url = typeof i.url === "string" ? i.url : null, label = i.node?.nodeLabel || i.node?.selector;
    if (url || label) {
      const name = id === "modern-http-insight" && url ? new URL(url, page).host : url ? fileName(url, page) : label!.slice(0, 80), size = /\((\d+x\d+)\) for its displayed dimensions \((\d+x\d+)\)/.exec((i.subItems?.items ?? []).map((s) => s.reason ?? "").join(" ")), old = found.get(name);
      found.set(name, { name, note: old?.note ?? (size ? `${size[1]} pixels, but shown at ${size[2]}` : null), ms: Math.max(old?.ms ?? 0, Math.round(i.wastedMs ?? 0)), kib: Math.max(old?.kib ?? 0, Math.round((i.wastedBytes ?? 0) / 1024)) });
    } else walk(i.items, depth + 1);
  };
  walk(details?.items, 0);
  return [...found.values()].sort((a, b) => b.ms - a.ms || b.kib - a.kib).slice(0, 5);
}
const NO_FILES = ["network-dependency-tree-insight", "lcp-breakdown-insight", "document-latency-insight", "redirects", "lcp-discovery-insight"];

async function testPage(w: Website, url: string, strategy: Device, round: string, key: string): Promise<void> {
  const q = new URLSearchParams({ url, strategy, key });
  for (const c of ["performance", ...(strategy === "mobile" ? AREAS : [])]) q.append("category", c);
  const r = await api<Psi>("PageSpeed Insights", `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`, {}, 1, 120_000), a = r.lighthouseResult.audits, cats = r.lighthouseResult.categories, m = r.loadingExperience?.metrics;
  const metric = (id: string) => a[id]?.numericValue ?? null, bad = (x: Audit) => x.score !== null && x.score < 0.9;
  const audits: Saved[] = Object.entries(a).filter(([id, x]) => bad(x) && ((x.details?.overallSavingsMs ?? 0) > 0 || (x.details?.overallSavingsBytes ?? 0) > 0 || id.endsWith("-insight"))).map(([id, x]) => ({ id, title: x.title, value: x.displayValue ?? null, ms: x.details?.overallSavingsMs ?? 0, bytes: x.details?.overallSavingsBytes ?? 0, files: NO_FILES.includes(id) ? [] : culprits(id, x.details, url) })).sort((x, y) => y.ms - x.ms || y.bytes - x.bytes).slice(0, 15);
  const lab: Lab = { lcp: metric("largest-contentful-paint"), tbt: metric("total-blocking-time"), cls: metric("cumulative-layout-shift"), device: strategy, round };
  if (strategy === "mobile") {
    lab.scores = Object.fromEntries(AREAS.map((k) => [k, cats[k]?.score == null ? null : Math.round(cats[k]!.score! * 100)]));
    lab.failed = AREAS.flatMap((area) => (cats[area]?.auditRefs ?? []).filter((x) => x.weight > 0 && a[x.id] && bad(a[x.id])).map((x) => ({ area, id: x.id, title: a[x.id].title })));
  }
  await db.pageSpeed.create({ data: {
    websiteId: w.id, url, score: Math.round((cats.performance?.score ?? 0) * 100), audits: audits as unknown as Prisma.InputJsonValue, lab: lab as unknown as Prisma.InputJsonValue,
    field: m && Object.keys(m).length ? { site: !!r.loadingExperience?.origin_fallback, lcp: m.LARGEST_CONTENTFUL_PAINT_MS ?? null, inp: m.INTERACTION_TO_NEXT_PAINT ?? null, cls: m.CUMULATIVE_LAYOUT_SHIFT_SCORE ?? null } : undefined,
  } });
}

const lastCrawl = (websiteId: string) => db.crawlRun.findFirst({ where: { websiteId, status: "completed", pages: { some: {} } }, orderBy: { createdAt: "desc" }, select: { createdAt: true, pages: { select: { url: true, status: true, responseMs: true, data: true } } } });
/** Google still lists old addresses that now send people to another page. Testing those would measure the wrong page. */
const opens = (p: { status: number; data: unknown }) => p.status === 200 && !(p.data as { redirectTo?: string | null }).redirectTo;

/** Tests up to six pages on a simulated phone and computer, once a week or when the user asks. */
export async function measureSpeed(w: Website, startUrl: string | null, log: (m: string) => unknown, force = false): Promise<string | { skipped: string }> {
  const key = await getSetting("pagespeedKey");
  if (!key) return { skipped: "PageSpeed Insights is not connected" };
  if (!startUrl) return { skipped: "The website could not be opened" };
  const open = ((await lastCrawl(w.id))?.pages ?? []).filter((p) => opens(p) && !(p.data as { noindex?: boolean }).noindex).map((p) => p.url), last = await db.pageSpeed.findFirst({ where: { websiteId: w.id }, orderBy: { createdAt: "desc" } });
  if (!force && last && Date.now() - last.createdAt.getTime() < DAYS_BETWEEN * 864e5 - 3600_000) return { skipped: "Tested less than a week ago" };
  const busiest = (await searchKeys(w.id, "page", 500)).map((p) => p.key).filter((u) => open.includes(u)), urls = pagesToTest(startUrl, busiest, open), round = new Date().toISOString();
  const queue = urls.flatMap((url) => (["mobile", "desktop"] as const).map((d) => [url, d] as const)), all = queue.length;
  let done = 0, error = "";
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) try { await testPage(w, t[0], t[1], round, key); done++; } catch (e) { error = (e as Error).message; await log(`${t[0]} (${t[1]}): ${error}`); }
  }));
  if (!done) throw new Error(error);
  return `${urls.length} pages tested on phone and computer${done < all ? `, ${all - done} of ${all} tests failed` : ""}`;
}

export interface SpeedAudit { id: string; title: string; ms: number; kib: number; files: Culprit[] }
interface RealValue { value: number; verdict: "good" | "warn" | "bad" }
export interface SpeedPage {
  site: string; siteId: string; url: string; device: Device; score: number; before: number | null; at: Date;
  lcp: number | null; tbt: number | null; cls: number | null; audits: SpeedAudit[]; scores: Record<string, number | null> | null; failed: { area: string; id: string; title: string }[];
  real: { wholeSite: boolean; lcp: RealValue | null; inp: RealValue | null; cls: RealValue | null } | null;
}
/** Lighthouse often gives the saving only as text: "Est savings of 1,180 ms" or "Est savings of 236 KiB". */
export function savingOf(a: { value: string | null; ms: number; bytes: number }): { ms: number; kib: number } {
  const m = /([\d.,]+)\s*(ms|s|KiB|MiB)\b/.exec(a.value ?? ""), n = m ? Number(m[1].replace(/,/g, "")) : 0;
  return { ms: Math.round(m?.[2] === "ms" ? n : m?.[2] === "s" ? n * 1000 : a.ms), kib: Math.round(m?.[2] === "KiB" ? n : m?.[2] === "MiB" ? n * 1024 : a.bytes / 1024) };
}
type Real = { percentile: number; category: string } | null | undefined;
const real = (x: Real, div = 1): RealValue | null => (x ? { value: x.percentile / div, verdict: x.category === "FAST" ? "good" : x.category === "AVERAGE" ? "warn" : "bad" } : null);
const middle = (l: number[]) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

/** The newest round of tests with the scores before it, the average of every round, and how fast the server answers for all pages. */
export async function speedOverview(websiteIds: string[]) {
  const sites = await db.website.findMany({ where: { id: { in: websiteIds } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const parts = await Promise.all(sites.map(async (s) => {
    const [rows, crawl] = await Promise.all([db.pageSpeed.findMany({ where: { websiteId: s.id }, orderBy: { createdAt: "desc" }, take: 700 }), lastCrawl(s.id)]), newest = rows[0] && roundOf(rows[0].lab);
    const pages = rows.filter((r) => roundOf(r.lab) === newest).map((r): SpeedPage => {
      const lab = r.lab as unknown as Lab, f = r.field as { site: boolean; lcp: Real; inp: Real; cls: Real } | null, old = rows.find((x) => x.url === r.url && device(x.lab) === device(r.lab) && roundOf(x.lab) !== newest);
      return { site: s.name, siteId: s.id, url: r.url, device: device(r.lab), score: r.score, before: old?.score ?? null, at: r.createdAt, lcp: lab.lcp, tbt: lab.tbt, cls: lab.cls, scores: lab.scores ?? null, failed: lab.failed ?? [], audits: (r.audits as unknown as Saved[]).map((a) => ({ id: a.id, title: a.title, files: a.files ?? [], ...savingOf(a) })), real: f && { wholeSite: f.site, lcp: real(f.lcp), inp: real(f.inp), cls: real(f.cls, 100) } };
    }).sort((a, b) => new URL(a.url).pathname.length - new URL(b.url).pathname.length);
    const rounds = new Map<string, { siteId: string; date: string; device: Device; scores: number[] }>();
    for (const r of rows) { const round = roundOf(r.lab); if (round === "first") continue; const k = round + device(r.lab), g = rounds.get(k) ?? { siteId: s.id, date: round, device: device(r.lab), scores: [] }; g.scores.push(r.score); rounds.set(k, g); }
    const answers = (crawl?.pages ?? []).filter(opens), server = crawl && answers.length ? { siteId: s.id, site: s.name, at: crawl.createdAt, pages: answers.length, typical: middle(answers.map((p) => p.responseMs)), slow: answers.filter((p) => p.responseMs > 1800).length, slowest: answers.sort((a, b) => b.responseMs - a.responseMs).slice(0, 8).map((p) => ({ url: p.url, ms: p.responseMs })) } : null;
    return { pages, server, history: [...rounds.values()].map(({ scores, ...g }) => ({ ...g, score: Math.round(scores.reduce((a, n) => a + n, 0) / scores.length) })).sort((a, b) => a.date.localeCompare(b.date)) };
  }));
  return { connected: !!(await getSetting("pagespeedKey")), daysBetween: DAYS_BETWEEN, pages: parts.flatMap((p) => p.pages), history: parts.flatMap((p) => p.history), servers: parts.flatMap((p) => p.server ?? []) };
}
