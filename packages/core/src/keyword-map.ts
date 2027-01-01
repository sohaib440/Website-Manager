import type { Prisma, Website } from "@prisma/client";
import { isUtility, sitePages } from "./content.ts";
import { addDays, today } from "./dates.ts";
import { db } from "./db.ts";
import { pathOf } from "./gaps.ts";
import { googleCall } from "./google.ts";
import { KEYWORD_PLAN, type KeywordPlan } from "./keywords.ts";
import { covers, readParts, wordKey } from "./onpage.ts";
import { lastPlan } from "./structure.ts";
import { keywordVolumes } from "./volume.ts";

export const KEYWORD_MAP = "keyword-map";
const SUPPORTING = 8, READ_AT_ONCE = 4;

export interface MapWord { keyword: string; impressions: number; position: number | null; /** False when the text of the page does not have it. Null when the page could not be read. */ used: boolean | null; source: "google" | "plan" | "idea"; /** Searches a month in Bing. Missing when Bing did not answer. */ volume?: number }
export interface MapPage { path: string; url: string; title: string | null; main: MapWord | null; supporting: MapWord[]; /** Other pages with the same main keyword. */ clash: string[] }
export interface KeywordMap { from: string; to: string; pages: MapPage[] }
export interface PairRow { query: string; path: string; impressions: number; position: number }
interface MapInput { path: string; url: string; title: string | null; chosen: string | null; planned: { keyword: string; idea: boolean }[] }

/** At least half of the words of a search must be about the page. Google also tests pages for searches that do not fit them. */
export function fits(search: string, about: string): boolean {
  const have = new Set(wordKey(about).split(" ")), want = wordKey(search).split(" ").filter(Boolean);
  return want.length > 0 && want.filter((w) => have.has(w)).length >= want.length / 2;
}

/** One main keyword for each page, and the searches that support it. Every search is used for one page only. */
export function mapKeywords(pages: MapInput[], rows: PairRow[]): MapPage[] {
  const about = new Map(pages.map((p) => [p.path, `${p.title ?? ""} ${p.path} ${p.chosen ?? ""}`]));
  // The same words in another order are one search. Its most frequent form is shown.
  const seen = new Map<string, { path: string; keyword: string; best: number; impressions: number; weight: number }>();
  for (const r of rows) {
    const id = `${r.path} ${wordKey(r.query)}`, s = seen.get(id) ?? { path: r.path, keyword: r.query, best: 0, impressions: 0, weight: 0 };
    if (r.impressions > s.best) { s.best = r.impressions; s.keyword = r.query; }
    s.impressions += r.impressions; s.weight += r.position * r.impressions; seen.set(id, s);
  }
  const word = (path: string, keyword: string, source: MapWord["source"]): MapWord => { const s = seen.get(`${path} ${wordKey(keyword)}`); return { keyword, impressions: s?.impressions ?? 0, position: s?.impressions ? s.weight / s.impressions : null, used: null, source: s ? "google" : source }; };
  const own = new Map<string, MapWord[]>(), owner = new Map<string, string>();
  for (const s of [...seen.values()].sort((a, b) => b.impressions - a.impressions || a.keyword.localeCompare(b.keyword))) {
    const text = about.get(s.path), id = wordKey(s.keyword);
    if (!text || !id || owner.has(id) || !fits(s.keyword, text)) continue;
    owner.set(id, s.path); own.set(s.path, [...(own.get(s.path) ?? []), word(s.path, s.keyword, "google")]);
  }
  const mains = pages.map((p) => { const plan = p.planned.find((k) => !k.idea) ?? p.planned[0]; return p.chosen ? word(p.path, p.chosen, "plan") : own.get(p.path)?.[0] ?? (plan ? word(p.path, plan.keyword, plan.idea ? "idea" : "plan") : null); });
  const taken = new Set(mains.flatMap((m) => (m ? [wordKey(m.keyword)] : [])));
  return pages.map((p, i) => {
    const main = mains[i], used = new Set(taken), key = main && wordKey(main.keyword);
    const supporting = [...p.planned.map((k) => word(p.path, k.keyword, k.idea ? "idea" : "plan")), ...(own.get(p.path) ?? [])].filter((k) => { const id = wordKey(k.keyword); if (!id || used.has(id)) return false; used.add(id); return true; }).slice(0, SUPPORTING);
    return { path: p.path, url: p.url, title: p.title, main, supporting, clash: key ? pages.filter((o, n) => n !== i && mains[n] && wordKey(mains[n].keyword) === key).map((o) => o.path) : [] };
  });
}

/** Main and supporting keywords of the whole website. It costs no AI and no paid searches. */
export async function buildKeywordMap(w: Website, log: (m: string) => unknown = () => {}): Promise<string> {
  const [{ pages }, checks, plan, keywords, state] = await Promise.all([
    sitePages(w.id), db.pageCheck.findMany({ where: { websiteId: w.id }, select: { path: true, keyword: true } }), lastPlan(w.id),
    db.research.findFirst({ where: { websiteId: w.id, kind: KEYWORD_PLAN }, orderBy: { createdAt: "desc" } }), db.syncState.findUnique({ where: { websiteId_source: { websiteId: w.id, source: "gsc" } } }),
  ]);
  const to = state?.dataThrough ?? addDays(today(), -2), from = addDays(to, -89);
  const rows = w.gscProperty && w.googleConnectionId ? (await googleCall<{ rows?: { keys: string[]; impressions: number; position: number }[] }>(w.googleConnectionId, "Search Console", `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(w.gscProperty)}/searchAnalytics/query`, { startDate: from, endDate: to, dimensions: ["query", "page"], rowLimit: 25000 })).rows ?? [] : [];
  const checked = new Map(checks.map((c) => [c.path, c.keyword])), placed = new Map((plan?.plan.topics ?? []).flatMap((t) => t.pages.map((p) => [p.path, p.keyword] as const)));
  const chosen = (keywords?.data as unknown as KeywordPlan | undefined)?.keywords ?? [];
  const map = mapKeywords(pages.filter((p) => !isUtility(p.url)).map((p) => ({ path: p.path, url: p.url, title: p.title, chosen: checked.get(p.path) || placed.get(p.path) || null, planned: chosen.filter((k) => k.page !== null && pathOf(new URL(k.page, p.url).href) === p.path).map((k) => ({ keyword: k.keyword, idea: k.source === "idea" })) })),
    rows.map((r) => ({ query: r.keys[0], path: pathOf(r.keys[1]), impressions: r.impressions, position: r.position })));
  const queue = map.filter((p) => p.main || p.supporting.length);
  await Promise.all(Array.from({ length: READ_AT_ONCE }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const live = await readParts(p.url); if (!live) continue;
      const text = `${live.title} ${live.description} ${live.text}`;
      for (const k of [p.main, ...p.supporting]) if (k) k.used = covers(text, k.keyword);
    }
  }));
  const every = map.flatMap((p) => (p.main ? [p.main, ...p.supporting] : p.supporting)), volumes = await keywordVolumes(w, every.map((k) => k.keyword), log);
  for (const k of every) { const n = volumes.get(k.keyword); if (n !== undefined) k.volume = n; }
  await db.$transaction([
    db.research.deleteMany({ where: { websiteId: w.id, kind: KEYWORD_MAP } }),
    db.research.create({ data: { websiteId: w.id, kind: KEYWORD_MAP, input: "", data: { from, to, pages: map } satisfies KeywordMap as unknown as Prisma.InputJsonValue } }),
  ]);
  return `${map.filter((p) => p.main).length} pages have a main keyword, with ${map.reduce((a, p) => a + p.supporting.length, 0)} supporting keywords`;
}
