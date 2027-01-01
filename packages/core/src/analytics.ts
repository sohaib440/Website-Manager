import { db } from "./db.ts";
import { addDays, today } from "./dates.ts";
import { searchBreakdown, searchExtras, visitorDetails, type BreakdownRow } from "./google.ts";
import { compare, compareRange, type Source } from "./metrics.ts";
import { errorText } from "./net.ts";

/** The last days Google has completed, or chosen dates. */
export type Range = { days: number } | { from: string; to: string };
export interface Period { from: string; to: string; prevFrom: string | null; prevTo: string | null }
/** Days that every connected website has. `previous` only when its history is complete too. */
async function period(ids: string[], range: Range): Promise<{ ids: string[]; p: Period; available: { from: string; to: string } } | null> {
  const states = (await db.syncState.findMany({ where: { websiteId: { in: ids }, source: "gsc" }, include: { website: { select: { gscProperty: true, googleConnectionId: true } } } })).filter((s) => s.dataThrough && s.dataFrom && s.website.gscProperty && s.website.googleConnectionId);
  if (!states.length) return null;
  const newest = states.map((s) => s.dataThrough!).sort()[0];
  const first = (await db.searchDaily.aggregate({ where: { websiteId: { in: states.map((s) => s.websiteId) } }, _min: { date: true } }))._min.date;
  // Empty months before the website was on Google would make the chart and the comparison misleading.
  const oldest = [...states.map((s) => s.dataFrom!), ...(first && first <= newest ? [first] : [])].sort().at(-1)!;
  const to = "days" in range || range.to > newest ? newest : range.to < oldest ? oldest : range.to;
  const wanted = "days" in range ? addDays(to, -range.days + 1) : range.from > to ? to : range.from, from = wanted < oldest ? oldest : wanted;
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1, prevFrom = addDays(from, -days);
  const fair = wanted >= oldest && prevFrom >= oldest;
  return { ids: states.map((s) => s.websiteId), p: { from, to, prevFrom: fair ? prevFrom : null, prevTo: fair ? addDays(from, -1) : null }, available: { from: oldest, to: newest } };
}

export interface Day { date: string; clicks: number; impressions: number; position: number | null }
/** Finds the day after which impressions fell by more than 60% and did not come back. */
export function findDrop(days: Day[]): { date: string; before: number; after: number } | null {
  const avg = (d: Day[]) => d.reduce((a, x) => a + x.impressions, 0) / d.length;
  let worst: { date: string; before: number; after: number } | null = null;
  for (let i = 7; i <= days.length - 3; i++) {
    const before = avg(days.slice(i - 7, i)), after = avg(days.slice(i));
    // The first bad day itself must be low, otherwise the drop starts later.
    if (before < 50 || after > before * 0.4 || days[i].impressions > before * 0.4) continue;
    if (!worst || before - after > worst.before - worst.after) worst = { date: days[i].date, before: Math.round(before), after: Math.round(after) };
  }
  return worst;
}

/** Totals and daily numbers for one period and the one before it. */
async function searchPeriod(websiteIds: string[], range: Range) {
  const found = await period(websiteIds, range);
  if (!found) return null;
  const { ids, p } = found;
  const rows = await db.$queryRaw<{ date: string; clicks: number; impressions: number; position: number | null }[]>`
    SELECT date, SUM(clicks)::int AS clicks, SUM(impressions)::int AS impressions, (SUM(position * impressions) / NULLIF(SUM(impressions), 0))::float AS position
    FROM "SearchDaily" WHERE "websiteId" = ANY(${ids}) AND date <= ${p.to} GROUP BY date ORDER BY date`;
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const fill = (from: string, to: string): Day[] => { const out: Day[] = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(byDate.get(d) ?? { date: d, clicks: 0, impressions: 0, position: null }); return out; };
  const sum = (d: Day[]) => {
    const clicks = d.reduce((a, x) => a + x.clicks, 0), impressions = d.reduce((a, x) => a + x.impressions, 0);
    return { clicks, impressions, ctr: impressions ? clicks / impressions : null, position: impressions ? d.reduce((a, x) => a + (x.position ?? 0) * x.impressions, 0) / impressions : null };
  };
  const current = fill(p.from, p.to), previous = p.prevFrom ? fill(p.prevFrom, p.prevTo!) : null;
  const history = rows.length ? fill(rows[0].date, p.to) : [];
  return { ids, history, result: { period: p, available: found.available, websites: ids.length, current: sum(current), previous: previous && sum(previous), daily: current.map((d, i) => ({ ...d, previous: previous?.[i] ?? null })) } };
}

export async function analyticsOverview(websiteIds: string[], range: Range) {
  const [found, issues] = await Promise.all([searchPeriod(websiteIds, range), db.issue.count({ where: { websiteId: { in: websiteIds }, status: "open" } })]);
  const others = Object.fromEntries(await Promise.all((["ga4", "adsense"] as Source[]).map(async (k) => [k, await Promise.all(websiteIds.map((id) => ("days" in range ? compare(id, k, range.days) : compareRange(id, k, range.from, range.to))))])));
  if (!found) return { search: null, others, issues };
  const { ids } = found, p = found.result.period;
  const keys = await db.$queryRaw<{ kind: string; key: string; clicks: number; impressions: number; position: number | null; prevClicks: number; prevImpressions: number; prevPosition: number | null }[]>`
    SELECT kind, key,
      COALESCE(SUM(clicks) FILTER (WHERE date >= ${p.from}), 0)::int AS clicks,
      COALESCE(SUM(impressions) FILTER (WHERE date >= ${p.from}), 0)::int AS impressions,
      (SUM(position * impressions) FILTER (WHERE date >= ${p.from}) / NULLIF(SUM(impressions) FILTER (WHERE date >= ${p.from}), 0))::float AS position,
      COALESCE(SUM(clicks) FILTER (WHERE date < ${p.from}), 0)::int AS "prevClicks",
      COALESCE(SUM(impressions) FILTER (WHERE date < ${p.from}), 0)::int AS "prevImpressions",
      (SUM(position * impressions) FILTER (WHERE date < ${p.from}) / NULLIF(SUM(impressions) FILTER (WHERE date < ${p.from}), 0))::float AS "prevPosition"
    FROM "SearchDimDaily" WHERE "websiteId" = ANY(${ids}) AND date >= ${p.prevFrom ?? p.from} AND date <= ${p.to}
    GROUP BY kind, key`;
  const lists = (kind: string) => {
    const all = keys.filter((k) => k.kind === kind).map(({ kind: _, ...k }) => k), diff = (k: (typeof all)[number]) => k.impressions - k.prevImpressions;
    const tie = (a: { key: string }, b: { key: string }) => (a.key < b.key ? -1 : 1);
    return {
      top: all.filter((k) => k.impressions).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || tie(a, b)).slice(0, 10),
      losses: p.prevFrom ? all.filter((k) => diff(k) < 0).sort((a, b) => diff(a) - diff(b) || tie(a, b)).slice(0, 10) : [],
      gains: p.prevFrom ? all.filter((k) => diff(k) > 0).sort((a, b) => diff(b) - diff(a) || tie(a, b)).slice(0, 10) : [],
    };
  };
  const queries = keys.filter((k) => k.kind === "query");
  const inside = (v: number | null, lo: number, hi: number) => v !== null && Math.round(v) >= lo && Math.round(v) <= hi;
  const positions = ([["Top 3", 1, 3], ["4 to 10", 4, 10], ["11 to 20", 11, 20], ["21 to 50", 21, 50], ["Below 50", 51, 1e9]] as const).map(([label, lo, hi]) => ({ label, current: queries.filter((q) => inside(q.position, lo, hi)).length, previous: p.prevFrom ? queries.filter((q) => inside(q.prevPosition, lo, hi)).length : null }));
  return {
    others, issues,
    search: { ...found.result, queries: lists("query"), pages: lists("page"), positions, drop: findDrop(found.history) },
  };
}

const cache = new Map<string, { at: number; rows: BreakdownRow[] }>();
/** Countries and devices come straight from Google and are kept for an hour. */
export async function analyticsBreakdown(websiteIds: string[], range: Range, dimension: "country" | "device") {
  const found = await period(websiteIds, range);
  if (!found) return { rows: [], error: null };
  const totals = new Map<string, BreakdownRow>();
  try {
    for (const id of found.ids) {
      const { from, to } = found.p, k = [id, dimension, from, to].join();
      let hit = cache.get(k);
      if (!hit || hit.at < Date.now() - 36e5) {
        hit = { at: Date.now(), rows: await searchBreakdown(id, dimension, from, to) };
        if (cache.size > 200) cache.clear();
        cache.set(k, hit);
      }
      for (const r of hit.rows) { const t = totals.get(r.key) ?? { key: r.key, clicks: 0, impressions: 0 }; t.clicks += r.clicks; t.impressions += r.impressions; totals.set(r.key, t); }
    }
  } catch (e) { return { rows: [], error: errorText(e) }; }
  return { rows: [...totals.values()].sort((a, b) => b.impressions - a.impressions), error: null };
}

/** Google's results are grouped the way people talk about them: the top, page one, page two and further down. */
export const BANDS = ["Top 3", "4 to 10", "11 to 20", "21 to 50", "Below 50"] as const;
export const bandOf = (position: number) => { const p = Math.round(position); return p <= 3 ? 0 : p <= 10 ? 1 : p <= 20 ? 2 : p <= 50 ? 3 : 4; };
/** Steps of equal length that end on the last day, so that the newest column is never a half week. */
export function rankSteps(from: string, to: string): { days: number; steps: { from: string; to: string }[] } {
  const all = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1, days = all < 28 ? 1 : 7;
  return { days, steps: Array.from({ length: Math.floor(all / days) }, (_, i) => ({ from: addDays(to, -days * (i + 1) + 1), to: addDays(to, -days * i) })).reverse() };
}
/** How many clicks each page is away from the home page. */
export function depthOf(clicks: (number | null | undefined)[]): { label: string; value: number }[] {
  // Crawls from before this was measured have no numbers at all.
  if (!clicks.some((c) => typeof c === "number")) return [];
  const n = (ok: (c: number) => boolean) => clicks.filter((c) => typeof c === "number" && ok(c)).length;
  return [{ label: "Home", value: n((c) => c === 0) }, { label: "1", value: n((c) => c === 1) }, { label: "2", value: n((c) => c === 2) }, { label: "3", value: n((c) => c === 3) }, { label: "4 or more", value: n((c) => c > 3) }, { label: "No path", value: clicks.filter((c) => typeof c !== "number").length }];
}

/** The charts on the SEO Overview page that the Analytics page does not have. */
export async function seoOverview(websiteIds: string[], range: Range) {
  const where = { websiteId: { in: websiteIds } };
  const [found, crawls, checks, groups] = await Promise.all([
    period(websiteIds, range),
    Promise.all(websiteIds.map((websiteId) => db.crawlRun.findFirst({ where: { websiteId, status: "completed" }, orderBy: { createdAt: "desc" }, include: { pages: { where: { status: 200 }, select: { data: true } } } }))),
    db.pageCheck.findMany({ where, select: { score: true } }),
    db.issue.groupBy({ by: ["type"], where: { ...where, status: "open" }, _count: true, _min: { title: true } }),
  ]);
  const sites = crawls.map((c) => (c?.pages ?? []).map((p) => p.data as { clicks?: number | null; redirectTo?: string | null }).filter((d) => !d.redirectTo));
  // A website whose crawl did not measure this is left out, otherwise all its pages would look unreachable.
  const measured = sites.filter((l) => l.some((d) => typeof d.clicks === "number")).flat();
  const scored = (lo: number, hi: number) => checks.filter((c) => c.score >= lo && c.score <= hi).length;
  const site = {
    pages: sites.flat().length, depth: depthOf(measured.map((p) => p.clicks)), checked: checks.length,
    content: checks.length ? [{ label: "Below 50", value: scored(0, 49) }, { label: "50 to 64", value: scored(50, 64) }, { label: "65 to 79", value: scored(65, 79) }, { label: "80 to 100", value: scored(80, 100) }] : [],
    issues: groups.map((g) => ({ type: g.type, label: (g._min.title ?? g.type).replace(/ on \d+ pages$/, " more than once"), value: g._count })).sort((a, b) => b.value - a.value),
  };
  if (!found) return { site, search: null };
  const { ids, p } = found, { days, steps } = rankSteps(p.from, p.to);
  const [rows, keys] = await Promise.all([
    db.$queryRaw<{ ago: number; position: number; n: number }[]>`
      SELECT ago, position, COUNT(*)::int AS n FROM (
        SELECT (${p.to}::date - date::date) / ${days}::int AS ago, "websiteId", key, ROUND((SUM(position * impressions) / SUM(impressions))::numeric)::int AS position
        FROM "SearchDimDaily" WHERE "websiteId" = ANY(${ids}) AND kind = 'query' AND impressions > 0 AND date >= ${steps[0]?.from ?? p.from} AND date <= ${p.to} GROUP BY 1, 2, 3
      ) k GROUP BY 1, 2`,
    db.$queryRaw<{ kind: string; key: string; clicks: number; impressions: number; position: number }[]>`
      SELECT kind, key, SUM(clicks)::int AS clicks, SUM(impressions)::int AS impressions, (SUM(position * impressions) / SUM(impressions))::float AS position
      FROM "SearchDimDaily" WHERE "websiteId" = ANY(${ids}) AND impressions > 0 AND date >= ${p.from} AND date <= ${p.to} GROUP BY kind, key ORDER BY 4 DESC, key`,
  ]);
  const ranks = steps.map((s) => ({ ...s, bands: BANDS.map(() => 0) }));
  for (const r of rows) { const at = ranks[ranks.length - 1 - r.ago]; if (at) at.bands[bandOf(r.position)] += r.n; }
  const queries = keys.filter((k) => k.kind === "query");
  const near = queries.filter((k) => k.impressions >= 20 && k.position > 7.5 && k.position <= 20);
  return { site, search: { days, ranks, keywords: queries.length, pageOne: queries.filter((k) => bandOf(k.position) < 2).length, near: near.length, chances: near.slice(0, 10), queries: queries.slice(0, 8), pages: keys.filter((k) => k.kind === "page").slice(0, 8) } };
}

const kept = new Map<string, { at: number; value: unknown }>();
/** Questions that go straight to Google are answered from memory for an hour. */
async function hourly<T>(key: string, ask: () => Promise<T>): Promise<T> {
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < 3600_000) return hit.value as T;
  const value = await ask();
  if (kept.size > 500) kept.clear();
  kept.set(key, { at: Date.now(), value });
  return value;
}
export function addRows<T extends { key: string }>(lists: T[][], by: keyof T): T[] {
  const all = new Map<string, T>();
  for (const r of lists.flat()) { const o = all.get(r.key); all.set(r.key, o ? ({ ...o, ...Object.fromEntries(Object.entries(r).flatMap(([k, v]) => (typeof v === "number" ? [[k, (o[k as keyof T] as number) + v]] : []))) }) : { ...r }); }
  return [...all.values()].sort((a, b) => (b[by] as number) - (a[by] as number));
}

/** Image, video and news search, and special results, for the same period as the rest of the page. */
export async function analyticsExtras(websiteIds: string[], range: Range) {
  const found = await period(websiteIds, range);
  if (!found) return { types: [], appearance: [], error: null };
  try {
    const { from, to } = found.p, l = await Promise.all(found.ids.map((id) => hourly(`extra ${id} ${from} ${to}`, () => searchExtras(id, from, to))));
    return { types: addRows(l.map((x) => x.types), "impressions"), appearance: addRows(l.map((x) => x.appearance), "impressions"), error: null };
  } catch (e) { return { types: [], appearance: [], error: errorText(e) }; }
}

/** The last 28 complete days, like the numbers above it on the Visitors page. */
export async function visitorExtras(websiteIds: string[]) {
  const sites = await db.website.findMany({ where: { id: { in: websiteIds }, ga4Property: { not: null }, googleConnectionId: { not: null } } }), to = addDays(today(), -1), from = addDays(to, -27);
  if (!sites.length) return { connected: false, from, to, channels: [], sources: [], pages: [], error: null };
  try {
    const l = await Promise.all(sites.map(async (w) => { const v = await hourly(`visitors ${w.id} ${w.ga4Property} ${to}`, () => visitorDetails(w, from, to)); return { ...v, pages: v.pages.map((p) => ({ ...p, site: w.name })) }; }));
    return { connected: true, from, to, channels: addRows(l.map((x) => x.channels), "visits"), sources: addRows(l.map((x) => x.sources), "visits").slice(0, 20), pages: l.flatMap((x) => x.pages).sort((a, b) => b.views - a.views).slice(0, 50), error: null };
  } catch (e) { return { connected: true, from, to, channels: [], sources: [], pages: [], error: errorText(e) }; }
}

export interface RankRow { key: string; site: string; clicks: number; impressions: number; position: number | null; prevClicks: number; prevImpressions: number; prevPosition: number | null }
const ROWS = 3000;
/** Every keyword and page with its place now and in the period before. */
export async function rankings(websiteIds: string[], range: Range) {
  const found = await period(websiteIds, range);
  if (!found) return null;
  const { ids, p } = found, names = new Map((await db.website.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((w) => [w.id, w.name]));
  const rows = await db.$queryRaw<(Omit<RankRow, "site"> & { kind: string; websiteId: string })[]>`
    SELECT kind, "websiteId", key,
      COALESCE(SUM(clicks) FILTER (WHERE date >= ${p.from}), 0)::int AS clicks, COALESCE(SUM(impressions) FILTER (WHERE date >= ${p.from}), 0)::int AS impressions,
      (SUM(position * impressions) FILTER (WHERE date >= ${p.from}) / NULLIF(SUM(impressions) FILTER (WHERE date >= ${p.from}), 0))::float AS position,
      COALESCE(SUM(clicks) FILTER (WHERE date < ${p.from}), 0)::int AS "prevClicks", COALESCE(SUM(impressions) FILTER (WHERE date < ${p.from}), 0)::int AS "prevImpressions",
      (SUM(position * impressions) FILTER (WHERE date < ${p.from}) / NULLIF(SUM(impressions) FILTER (WHERE date < ${p.from}), 0))::float AS "prevPosition"
    FROM "SearchDimDaily" WHERE "websiteId" = ANY(${ids}) AND date >= ${p.prevFrom ?? p.from} AND date <= ${p.to}
    GROUP BY 1, 2, 3 HAVING SUM(impressions) > 0 ORDER BY impressions DESC, "prevImpressions" DESC, key`;
  const list = (kind: string) => { const all = rows.filter((r) => r.kind === kind); return { total: all.length, rows: all.slice(0, ROWS).map(({ kind: _, websiteId, ...r }): RankRow => ({ ...r, site: names.get(websiteId) ?? "" })) }; };
  return { period: p, keywords: list("query"), pages: list("page") };
}
