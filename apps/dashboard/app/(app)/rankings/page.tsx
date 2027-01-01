"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Chips, Finder, Position, RankDot, Switch, bandOf } from "@/keywords-ui";
import { num, pathOf, useApi, useSite } from "@/lib";
import { PeriodPicker, span, usePeriod } from "@/period";
import { Delta, DropNote, type Data, type Search as Found } from "@/search";
import { Button, Card, cx, Empty, Loaded, PageHeader, TrendChart } from "@/ui";

interface Row { key: string; site: string; clicks: number; impressions: number; position: number | null; prevClicks: number; prevImpressions: number; prevPosition: number | null }
interface List { total: number; rows: Row[] }
type Show = "all" | "one" | "near" | "up" | "down" | "new" | "lost" | "clicks";
type Sort = "seen" | "clicks" | "rank" | "change";

const change = (r: Row) => (r.position === null || r.prevPosition === null ? null : r.prevPosition - r.position);
/** Page-one keywords that fewer people click than the owner's others at a similar place. Three are needed to compare. */
function lowClicks(rows: Row[]): Map<Row, number> {
  const out = new Map<Row, number>();
  for (const [lo, hi] of [[0, 3.5], [3.5, 6.5], [6.5, 10.5]]) {
    const g = rows.filter((r) => r.position !== null && r.impressions >= 50 && r.position > lo && r.position <= hi); if (g.length < 3) continue;
    const usual = g.reduce((a, r) => a + r.clicks, 0) / g.reduce((a, r) => a + r.impressions, 0);
    for (const r of g) if (r.clicks / r.impressions < usual * 0.6) out.set(r, usual);
  }
  return out;
}

/** The number of keywords in each group: now, and before as a thin grey bar. */
function Groups({ s }: { s: Found }) {
  const max = Math.max(1, ...s.positions.flatMap((p) => [p.current, p.previous ?? 0]));
  return <div className="space-y-4 p-5">{s.positions.map((p, i) => <div key={p.label}>
    <div className="mb-1.5 flex items-baseline justify-between gap-3"><span className="flex items-center gap-2"><RankDot i={i} />{p.label}</span><span className="tabular-nums"><b className="font-semibold">{num(p.current)}</b>{p.previous !== null && <span className="ml-2 text-xs text-faint">{num(p.previous)} before</span>}</span></div>
    <div className="h-2 rounded-r" style={{ width: `${(p.current / max) * 100}%`, minWidth: p.current ? 3 : 0, background: `var(--color-rank-${i + 1})` }} />
    {p.previous !== null && <div className="mt-0.5 h-1 rounded-r bg-faint/50" style={{ width: `${(p.previous / max) * 100}%`, minWidth: p.previous ? 3 : 0 }} />}
  </div>)}<p className="text-xs text-faint">Keywords by average position. 1 to 10 is about the first page of Google.{s.previous && " The grey line is the period before."}</p></div>;
}

function Summary({ s }: { s: Found }) {
  const all = (k: "current" | "previous") => s.positions.reduce((a, p) => a + (p[k] ?? 0), 0), top = (k: "current" | "previous") => (s.positions[0][k] ?? 0) + (s.positions[1][k] ?? 0), was = !!s.previous;
  const counts = [["Keywords in Google", all("current"), all("previous")], ["On page one", top("current"), top("previous")], ["In the top 3", s.positions[0].current, s.positions[0].previous ?? 0]] as const;
  const box = "bg-card px-5 py-4", big = "mt-1.5 text-3xl font-semibold";
  return <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line xl:grid-cols-4">
    <div className={box}><dt className="text-muted">Average position</dt><dd><span className={cx("block", big, s.current.position === null && "text-faint")}>{s.current.position === null ? "No data" : num(s.current.position, 1)}</span><span className="mt-1 block text-xs">{was ? <Delta metric="position" now={s.current.position} before={s.previous!.position} /> : <span className="text-faint">1 is the top result</span>}</span></dd></div>
    {counts.map(([l, now, before]) => <div key={l} className={box}><dt className="text-muted">{l}</dt><dd><span className={cx("block", big)}>{num(now)}</span><span className="mt-1 block text-xs">{was ? <Delta metric="clicks" now={now} before={before} /> : <span className="text-faint">No earlier period to compare</span>}</span></dd></div>)}
  </dl>;
}

function Change({ r }: { r: Row }) {
  const d = change(r);
  if (d === null) return <span className={r.position === null ? "text-bad" : "text-good"}>{r.position === null ? "Lost" : "New"}</span>;
  return Math.abs(d) < 0.1 ? <span className="text-faint">Same</span> : <span className={cx("whitespace-nowrap", d > 0 ? "text-good" : "text-bad")}><span aria-hidden>{d > 0 ? "▲" : "▼"} </span><span className="sr-only">{d > 0 ? "Better by " : "Worse by "}</span>{num(Math.abs(d), 1)}</span>;
}

const START: Record<string, Show> = { drops: "down", opportunities: "clicks", near: "near" };
function Listing({ data, compared }: { data: { keywords: List; pages: List }; compared: boolean }) {
  const { site } = useSite(), asked = useSearchParams().get("show") ?? "";
  const [kind, setKind] = useState<"keywords" | "pages">("keywords"), [chosen, setShow] = useState<Show>(START[asked] ?? "all"), [sort, setSort] = useState<Sort>("seen"), [find, setFind] = useState(""), [all, setAll] = useState(false);
  const { rows, total } = data[kind], low = lowClicks(rows);
  const is: Record<Show, (r: Row) => boolean> = {
    all: () => true, one: (r) => r.position !== null && bandOf(r.position) < 2, near: (r) => r.position !== null && r.impressions >= 20 && r.position > 7.5 && r.position <= 20,
    up: (r) => r.impressions >= 10 && r.prevImpressions >= 10 && change(r)! >= 2, down: (r) => r.impressions > 0 && r.prevImpressions >= 10 && change(r)! <= -2,
    new: (r) => compared && r.impressions > 0 && !r.prevImpressions, lost: (r) => !r.impressions && r.prevImpressions >= 10, clicks: (r) => low.has(r),
  };
  const HELP: Record<Show, string> = { all: "", one: "Average position 1 to 10.", near: "Positions 8 to 20 with at least 20 impressions. A better page or a few internal links can move these to page one.", up: "At least 2 positions better than before.", down: "At least 2 positions worse than before, but still in Google.", new: "Google did not show you for these in the period before.", lost: "Seen at least 10 times before, and not at all now.", clicks: "On page one, but fewer people click than on your other keywords at a similar place. A clearer title and description usually helps." };
  const n = (s: Show) => (s === "all" ? total : rows.filter(is[s]).length), show = compared || !["up", "down", "new", "lost"].includes(chosen) ? chosen : "all";
  const by: Record<Sort, (a: Row, b: Row) => number> = { seen: (a, b) => b.impressions - a.impressions || b.prevImpressions - a.prevImpressions, clicks: (a, b) => b.clicks - a.clicks || b.impressions - a.impressions, rank: (a, b) => (a.position ?? 1e4) - (b.position ?? 1e4), change: (a, b) => Math.abs(change(b) ?? 0) - Math.abs(change(a) ?? 0) };
  const text = find.trim().toLowerCase(), list = rows.filter((r) => is[show](r) && (!text || r.key.toLowerCase().includes(text))).sort(by[sort]), shown = all ? list.slice(0, 500) : list.slice(0, 25);
  const NAMES: [Show, string][] = [["all", kind === "keywords" ? "All keywords" : "All pages"], ["one", "On page one"], ["near", "Close to page one"], ["up", "Improved"], ["down", "Dropped"], ["new", "New"], ["lost", "Lost"], ["clicks", "Few clicks"]];
  return <section aria-label="Positions" className="overflow-hidden rounded-xl border border-line bg-card">
    <div className="space-y-3 border-b border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><Switch label="Show" value={kind} onChange={(k) => { setKind(k); setAll(false); }} items={[["keywords", "Keywords"], ["pages", "Pages"]]} /><Finder value={find} onChange={setFind} label={kind === "keywords" ? "Find a keyword" : "Find a page"} sort={sort} onSort={setSort} sorts={[["seen", "Most seen first"], ["clicks", "Most clicks first"], ["rank", "Best position first"], ...(compared ? [["change", "Biggest change first"] as [Sort, string]] : [])]} /></div>
      <Chips value={show} onChange={(s) => { setShow(s); setAll(false); }} items={NAMES.map(([id, l]) => [id, l, n(id)] as [Show, string, number]).filter(([id, , c]) => id === "all" || id === show || c > 0)} />
      {HELP[show] && <p className="text-xs text-muted">{HELP[show]}</p>}
    </div>
    {!list.length ? <Empty title="Nothing in this list">Try another filter or period.</Empty> : <div className="relative overflow-x-auto"><table className="table"><thead><tr><th>{kind === "keywords" ? "Keyword" : "Page"}</th><th>Position</th>{compared && <><th className="num">Before</th><th className="num">Change</th></>}<th className="num">Clicks</th><th className="num">Impressions</th><th className="num">Click rate</th></tr></thead><tbody>{shown.map((r) => <tr key={r.site + r.key} className="hover:bg-raised/40">
      <td className="min-w-52 max-w-md"><span className="font-medium [overflow-wrap:anywhere]" dir="auto">{kind === "pages" ? <a href={r.key} target="_blank" rel="noreferrer" className="hover:text-gold">{pathOf(r.key)}</a> : r.key}</span>{!site && <span className="mt-0.5 block text-xs text-faint">{r.site}</span>}</td>
      <td className="whitespace-nowrap"><Position value={r.position} none="Not shown" /></td>{compared && <><td className="num text-muted">{r.prevPosition === null ? <span className="text-faint">-</span> : num(r.prevPosition, 1)}</td><td className="num"><Change r={r} /></td></>}
      <td className="num">{num(r.clicks)}{compared && r.prevClicks !== r.clicks && <span className="block text-xs text-faint">{num(r.prevClicks)} before</span>}</td><td className="num">{num(r.impressions)}{compared && r.prevImpressions !== r.impressions && <span className="block text-xs text-faint">{num(r.prevImpressions)} before</span>}</td>
      <td className="num">{r.impressions ? `${num((r.clicks / r.impressions) * 100, 1)}%` : <span className="text-faint">-</span>}{show === "clicks" && <span className="block text-xs text-faint">{num((low.get(r) ?? 0) * 100, 1)}% is usual</span>}</td>
    </tr>)}</tbody></table></div>}
    {list.length > shown.length && <div className="border-t border-line p-3 text-center">{all ? <p className="text-xs text-faint">Showing the first 500 of {num(list.length)}. Use the search box to find others.</p> : <Button onClick={() => setAll(true)}>Show {list.length > 500 ? "500" : `all ${num(list.length)}`}</Button>}</div>}
  </section>;
}

export default function Rankings() {
  const { withSite } = useSite(), { period, setPeriod, query } = usePeriod(), keep = { keepPreviousData: true };
  const q = useApi<Data>(withSite(`analytics?${query}`), keep), list = useApi<{ list: { keywords: List; pages: List } | null }>(withSite(`rankings?${query}`), keep), s = q.data?.search;
  return <>
    <PageHeader title="Rankings" text={s ? `Google Search, ${span(s.period.from, s.period.to)}${s.period.prevFrom ? `, compared with ${span(s.period.prevFrom, s.period.prevTo!)}` : ""}` : "Where your keywords and pages stand in Google."}>{s && <PeriodPicker value={period} onChange={setPeriod} available={s.available} />}</PageHeader>
    <Loaded q={q}>{({ search }) => !search ? <Card><Empty title="No search data yet">Connect Google Search Console to see your positions.<br /><Link href="/system/seo-tools?tool=search-console" className="mt-4 inline-block rounded-lg bg-accent px-4 py-2 font-medium text-black">Connect Google</Link></Empty></Card> : <div className="space-y-6">
      <DropNote s={search} />
      <Summary s={search} />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="Average position per day" className="flex flex-col xl:col-span-2">{search.daily.filter((d) => d.position !== null).length < 2 ? <Empty title="No data in this period" /> : <><div className="h-72 px-2 pt-4 xl:h-auto xl:min-h-72 xl:flex-1" role="img" aria-label="Average position per day. 1 is the top result."><TrendChart data={search.daily.filter((d) => d.position !== null) as never} field="position" format={(n) => (n < 1 ? "" : num(n, 1))} reversed /></div><p className="px-5 pb-4 pt-2 text-xs text-faint">Higher is better, and 1 is the top result. It can get worse while traffic grows, because new keywords usually start low.</p></>}</Card>
        <Card title="Where your keywords rank"><Groups s={search} /></Card>
      </div>
      <Loaded q={list}>{(d) => d.list && <Listing data={d.list} compared={!!search.previous} />}</Loaded>
      <p className="text-xs text-faint">Positions are Google&apos;s average over all searches in the period, not one exact rank. Google hides rare searches, so not every keyword is listed.</p>
    </div>}</Loaded>
  </>;
}
