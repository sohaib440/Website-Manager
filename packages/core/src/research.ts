import type { Prisma, Website } from "@prisma/client";
import { db } from "./db.ts";
import { bingBacklinks, bingKeywords } from "./bing.ts";
import { bareDomain } from "./google.ts";
import { api } from "./net.ts";
import { searchGoogle } from "./serp.ts";
import { getSetting } from "./settings.ts";

type Item = Record<string, any>;
interface Reply { status_code: number; status_message: string; cost?: number; tasks?: { status_code: number; status_message: string; cost?: number; result?: Item[] | null }[] }

async function dfs(path: string, body: Item): Promise<{ result: Item; cost: number }> {
  const [login, password] = await Promise.all([getSetting("dataforseoLogin"), getSetting("dataforseoPassword")]);
  if (!login || !password) throw new Error("Connect DataForSEO in Settings > SEO Tools first");
  const r = await api<Reply>("DataForSEO", `https://api.dataforseo.com/v3/${path}`, { method: "POST", headers: { authorization: `Basic ${Buffer.from(`${login}:${password}`).toString("base64")}`, "content-type": "application/json" }, body: JSON.stringify([body]) }, 0);
  const t = r.tasks?.[0];
  if (r.status_code !== 20000 || !t || t.status_code !== 20000) throw new Error(`DataForSEO: ${t?.status_message ?? r.status_message}`);
  return { result: t.result?.[0] ?? {}, cost: t.cost ?? 0 };
}

const place = (w: Website) => {
  if (!w.country) throw new Error("Set this website's target country first (Websites > Edit)");
  return { location_name: w.country, language_name: w.language || "English" };
};
const domainInput = (s: string) => { const d = bareDomain(s); if (!/^[^\s/]+\.[^\s/]+$/.test(d)) throw new Error("Enter a competitor's domain, such as example.com"); return d; };
const textInput = (s: string) => { if (!s.trim()) throw new Error("Enter a keyword"); return s.trim().slice(0, 200); };
const keyword = (k: Item) => ({ keyword: k.keyword, volume: k.keyword_info?.search_volume ?? null, difficulty: k.keyword_properties?.keyword_difficulty ?? null, cpc: k.keyword_info?.cpc ?? null });
const summary = (domain: string, r: Item) => ({ domain, rank: r.rank ?? null, backlinks: r.backlinks ?? null, domains: r.referring_domains ?? null, broken: r.broken_backlinks ?? null });
const link = (i: Item) => ({ from: i.url_from, to: i.url_to, anchor: i.anchor ?? null, follow: i.dofollow, seen: i.first_seen ?? null, rank: i.domain_from_rank ?? null, isNew: !!i.is_new, isLost: !!i.is_lost });

/** Bing is free, so it answers when the paid service is not connected. */
const useBing = async () => !!(await getSetting("bingKey")) && !(await getSetting("dataforseoLogin"));
/** Each lookup costs money, so it only runs when the owner presses the button. The last result is saved. */
const LOOKUPS: Record<string, (w: Website, me: string, input: string) => Promise<{ rows: Item[]; cost: number }>> = {
  keywords: async (w, _me, input) => { if (await useBing()) return { cost: 0, rows: await bingKeywords(textInput(input), w) }; const { result, cost } = await dfs("dataforseo_labs/google/keyword_ideas/live", { ...place(w), keywords: [textInput(input)], limit: 100 }); return { cost, rows: (result.items ?? []).map((i: Item) => ({ ...keyword(i), intent: i.search_intent_info?.main_intent ?? null })) }; },
  competitors: async (w, me) => { const { result, cost } = await dfs("dataforseo_labs/google/competitors_domain/live", { ...place(w), target: me, limit: 30, exclude_top_domains: true }); return { cost, rows: (result.items ?? []).filter((i: Item) => i.domain !== me).map((i: Item) => ({ domain: i.domain, shared: i.intersections, position: i.avg_position, keywords: i.full_domain_metrics?.organic?.count ?? null, traffic: i.full_domain_metrics?.organic?.etv ?? null })) }; },
  "competitor-keywords": async (w, _me, input) => { const { result, cost } = await dfs("dataforseo_labs/google/ranked_keywords/live", { ...place(w), target: domainInput(input), item_types: ["organic"], limit: 100 }); return { cost, rows: (result.items ?? []).map((i: Item) => ({ ...keyword(i.keyword_data ?? {}), position: i.ranked_serp_element?.serp_item?.rank_group ?? null, url: i.ranked_serp_element?.serp_item?.url ?? null })) }; },
  gaps: async (w, me, input) => { const { result, cost } = await dfs("dataforseo_labs/google/domain_intersection/live", { ...place(w), target1: domainInput(input), target2: me, intersections: false, item_types: ["organic"], limit: 100 }); return { cost, rows: (result.items ?? []).map((i: Item) => ({ ...keyword(i.keyword_data ?? {}), position: i.first_domain_serp_element?.rank_group ?? null, url: i.first_domain_serp_element?.url ?? null })) }; },
  serp: async (w, me, input) => {
    if (await getSetting("serpapiKey")) return { cost: 0, rows: (await searchGoogle(textInput(input), w)).pages.map((p) => { const domain = new URL(p.url).hostname; return { ...p, domain, mine: bareDomain(domain) === me }; }) };
    const { result, cost } = await dfs("serp/google/organic/live/advanced", { ...place(w), keyword: textInput(input), depth: 30 }); return { cost, rows: (result.items ?? []).filter((i: Item) => i.type === "organic").map((i: Item) => ({ position: i.rank_group, title: i.title, domain: i.domain, url: i.url, mine: bareDomain(i.domain ?? "") === me })) }; },
  "backlink-compare": async (_w, me, input) => { const other = domainInput(input); const [a, b] = await Promise.all([me, other].map((target) => dfs("backlinks/summary/live", { target }))); return { cost: a.cost + b.cost, rows: [summary(me, a.result), summary(other, b.result)] }; },
  backlinks: async (w, me) => { if (await useBing()) return { cost: 0, rows: await bingBacklinks(w) }; const { result, cost } = await dfs("backlinks/backlinks/live", { target: me, mode: "one_per_domain", limit: 100 }); return { cost, rows: (result.items ?? []).map(link) }; },
  "backlink-changes": async (_w, me) => { const { result, cost } = await dfs("backlinks/backlinks/live", { target: me, mode: "one_per_domain", backlinks_status_type: "all", filters: [["is_new", "=", true], "or", ["is_lost", "=", true]], limit: 100 }); return { cost, rows: (result.items ?? []).map(link) }; },
  "backlink-opportunities": async (_w, me, input) => { const { result, cost } = await dfs("backlinks/domain_intersection/live", { targets: { "1": domainInput(input) }, exclude_targets: [me], limit: 100 }); return { cost, rows: (result.items ?? []).map((i: Item) => i.domain_intersection?.["1"]).filter(Boolean).map((i: Item) => ({ domain: i.target, backlinks: i.backlinks ?? null, rank: i.rank ?? null })) }; },
};
export const isLookup = (kind: string) => Object.hasOwn(LOOKUPS, kind);

export async function runLookup(websiteId: string, kind: string, input: string) {
  const w = await db.website.findUniqueOrThrow({ where: { id: websiteId } });
  const { rows, cost } = await LOOKUPS[kind](w, bareDomain(w.domain), input);
  return db.research.create({ data: { websiteId, kind, input: input.trim(), costUsd: cost, data: rows as Prisma.InputJsonValue } });
}
