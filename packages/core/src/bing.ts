import type { Website } from "@prisma/client";
import { addDays, isoDay, today } from "./dates.ts";
import { db } from "./db.ts";
import { bareDomain } from "./google.ts";
import { api, errorText } from "./net.ts";
import { googlePlace } from "./serp.ts";
import { getSetting } from "./settings.ts";

const BASE = process.env.BING_API ?? "https://ssl.bing.com/webmaster/api.svc/json";
export const BING = "bing";
interface Site { Url: string; IsVerified: boolean }
interface Stat { Date?: string; Clicks: number; Impressions: number; Query?: string; AvgImpressionPosition?: number }
export interface BingRow { key: string; clicks: number; impressions: number; position: number | null }
export interface BingData { site: string; from: string | null; through: string | null; clicks: number; impressions: number; queries: BingRow[]; pages: BingRow[]; links: { url: string; count: number }[] }

/** Microsoft writes dates as /Date(1316156400000-0700)/. */
export const bingDay = (d: string | undefined) => { const m = /\/Date\((-?\d+)([+-]\d{4})?\)\//.exec(d ?? ""); if (!m) return null; const shift = m[2] ? (Number(m[2].slice(0, 3)) * 60 + Number(m[2][0] + m[2].slice(3))) * 60_000 : 0; return isoDay(new Date(Number(m[1]) + shift)); };

async function call<T>(method: string, params: Record<string, string> = {}): Promise<T> {
  const key = await getSetting("bingKey");
  if (!key) throw new Error("Connect Bing Webmaster Tools in Settings > SEO Tools first");
  try { return (await api<{ d: T }>("Bing", `${BASE}/${method}?${new URLSearchParams({ ...params, apikey: key })}`, {}, 1, 30_000)).d; }
  catch (e) {
    const m = errorText(e);
    if (/InvalidApiKey/i.test(m)) throw new Error("Bing did not accept this key. Copy it again from Settings > API access in Bing Webmaster Tools");
    if (/NotAuthorized|NotAllowed|InvalidUrl|SiteNotFound/i.test(m)) throw new Error("Bing does not let this account open the website. Add and verify it in Bing Webmaster Tools first");
    throw new Error(m.replaceAll(key, "[key]"));
  }
}

const sites = () => call<Site[] | null>("GetUserSites").then((l) => l ?? []);
export const bingSiteFor = (domain: string, list: Site[]) => list.filter((s) => bareDomain(s.Url) === bareDomain(domain)).sort((a, b) => Number(b.IsVerified) - Number(a.IsVerified) || Number(b.Url.startsWith("https")) - Number(a.Url.startsWith("https")))[0] ?? null;

export async function testBing(): Promise<string> {
  const list = await sites(), mine = await db.website.findMany({ select: { name: true, domain: true } }), found = mine.filter((w) => bingSiteFor(w.domain, list)?.IsVerified);
  if (!mine.length) return "Working. Bing accepted the key";
  return found.length ? `Working for ${found.map((w) => w.name).join(", ")}` : `Bing accepted the key, but ${mine.length === 1 ? mine[0].name : "none of your websites"} is not verified there yet. In Bing Webmaster Tools choose Import from Google Search Console`;
}

/** Adds the rows of several days up. The position is weighted by how often the page was shown. */
export function sumRows(rows: Stat[], since: string): BingRow[] {
  const out = new Map<string, { clicks: number; impressions: number; weight: number; at: number }>();
  for (const r of rows) {
    const d = bingDay(r.Date);
    if (!r.Query || (d && d < since)) continue;
    const x = out.get(r.Query) ?? { clicks: 0, impressions: 0, weight: 0, at: 0 };
    x.clicks += r.Clicks; x.impressions += r.Impressions;
    if ((r.AvgImpressionPosition ?? 0) > 0) { x.weight += r.AvgImpressionPosition! * r.Impressions; x.at += r.Impressions; }
    out.set(r.Query, x);
  }
  return [...out].map(([key, x]) => ({ key, clicks: x.clicks, impressions: x.impressions, position: x.at ? x.weight / x.at : null })).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
}

export async function syncBing(w: Website, log: (m: string) => unknown = () => {}): Promise<string | { skipped: string }> {
  if (!(await getSetting("bingKey"))) return { skipped: "Bing Webmaster Tools is not connected" };
  const site = bingSiteFor(w.domain, await sites());
  if (!site?.IsVerified) return { skipped: `${w.domain} is not verified in Bing Webmaster Tools yet. Choose Import from Google Search Console there` };
  const siteUrl = site.Url, since = addDays(today(), -31);
  const [traffic, queries, pages, links] = await Promise.all([
    call<Stat[] | null>("GetRankAndTrafficStats", { siteUrl }), call<Stat[] | null>("GetQueryStats", { siteUrl }), call<Stat[] | null>("GetPageStats", { siteUrl }),
    // Links are extra. Without them the rest is still useful.
    call<{ Links?: { Url: string; Count: number }[] | null } | null>("GetLinkCounts", { siteUrl, page: "0" }).catch(() => null),
  ]);
  const days = (traffic ?? []).flatMap((r) => { const date = bingDay(r.Date); return date && date >= since ? [{ date, clicks: r.Clicks, impressions: r.Impressions }] : []; }).sort((a, b) => a.date.localeCompare(b.date));
  const data: BingData = {
    site: siteUrl, from: days[0]?.date ?? null, through: days.at(-1)?.date ?? null, clicks: days.reduce((a, d) => a + d.clicks, 0), impressions: days.reduce((a, d) => a + d.impressions, 0),
    queries: sumRows(queries ?? [], since).slice(0, 100), pages: sumRows(pages ?? [], since).slice(0, 100), links: (links?.Links ?? []).map((l) => ({ url: l.Url, count: l.Count })).sort((a, b) => b.count - a.count).slice(0, 100),
  };
  await log(days.length ? `Bing sent ${days.length} day${days.length === 1 ? "" : "s"} of numbers, from ${data.from} to ${data.through}` : "Bing has no numbers for the last month yet");
  if (data.queries.length) await log(`${data.queries.length} searches and ${data.pages.length} pages with numbers`);
  await db.$transaction([db.research.deleteMany({ where: { websiteId: w.id, kind: BING } }), db.research.create({ data: { websiteId: w.id, kind: BING, input: "", data: data as object } })]);
  return `${data.clicks} clicks and ${data.impressions} impressions in Bing in the last month, and links to ${data.links.length} of your pages`;
}

/** Related searches with how often people typed them in Bing. Bing is smaller than Google, so the numbers compare keywords with each other. */
export async function bingKeywords(q: string, w: Pick<Website, "country" | "language">) {
  const { gl, hl } = googlePlace(w), country = gl === "uk" ? "gb" : gl, end = today();
  const rows = await call<{ Query: string; Impressions: number; BroadImpressions: number }[] | null>("GetRelatedKeywords", { q, country, language: `${hl}-${country.toUpperCase()}`, startDate: addDays(end, -90), endDate: end });
  return (rows ?? []).map((r) => ({ keyword: r.Query, bing: r.Impressions, broad: r.BroadImpressions })).sort((a, b) => b.bing - a.bing).slice(0, 100);
}

/** Searches a month for exactly these words, worldwide, as an average of the last 90 days. Bing answers nothing for most single countries. */
export async function bingSearches(q: string): Promise<number> {
  const end = today(), r = await call<{ Impressions: number } | null>("GetKeyword", { q, country: "", language: "", startDate: addDays(end, -90), endDate: end });
  return Math.round((r?.Impressions ?? 0) / 3);
}

/** Pages on other websites that link here, for the ten most linked pages. */
export async function bingBacklinks(w: Website) {
  const site = bingSiteFor(w.domain, await sites());
  if (!site?.IsVerified) throw new Error(`${w.domain} is not verified in Bing Webmaster Tools yet. Choose Import from Google Search Console there`);
  const top = ((await call<{ Links?: { Url: string; Count: number }[] | null } | null>("GetLinkCounts", { siteUrl: site.Url, page: "0" }))?.Links ?? []).sort((a, b) => b.Count - a.Count).slice(0, 10);
  const lists = await Promise.all(top.map(async (t) => ((await call<{ Details?: { Url: string; AnchorText: string }[] | null } | null>("GetUrlLinks", { siteUrl: site.Url, link: t.Url, page: "0" }))?.Details ?? []).map((d) => ({ from: d.Url, to: t.Url, anchor: d.AnchorText || null }))));
  return lists.flat().slice(0, 500);
}
