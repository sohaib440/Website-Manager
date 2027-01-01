"use client";
import { AlertTriangle, Check, ChevronDown, ExternalLink, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { bandOf, Chips, Finder, Position, RANK_BANDS, RankDot } from "@/keywords-ui";
import { num, useApi, useSite, when, type Site } from "@/lib";
import { span } from "@/period";
import { Button, Card, cx, Empty, Loaded } from "@/ui";

interface Word { keyword: string; impressions: number; position: number | null; used: boolean | null; source: "google" | "plan" | "idea"; volume?: number }
interface Page { path: string; url: string; title: string | null; main: Word | null; supporting: Word[]; clash: string[] }
interface Saved { createdAt: string; data: { from: string; to: string; pages: Page[] } }
type Show = "all" | "missing" | "clash" | "none";
type Sort = "seen" | "volume" | "rank" | "missing" | "name";
const words = (p: Page) => (p.main ? [p.main, ...p.supporting] : p.supporting), absent = (p: Page) => words(p).filter((k) => k.used === false).length, seen = (p: Page) => words(p).reduce((a, k) => a + k.impressions, 0);
const name = (path: string) => path || "/ (home page)";
const best = (p: Page) => p.main?.position ?? 1000;

/** Bing sends 0 when too few people search for the words, and nothing when it was not asked yet. */
const Volume = ({ k }: { k: { volume?: number } | null }) => (k?.volume ? <>{num(k.volume)}</> : <span className="text-faint" title={k?.volume === 0 ? "Too few searches in Bing to measure" : "Not asked yet"}>{k?.volume === 0 ? "Few" : "-"}</span>);

const InText = ({ k }: { k: Word }) => k.used === null ? <span className="text-faint">Unknown</span> : <span className="inline-flex items-center gap-1.5 whitespace-nowrap">{k.used ? <Check size={14} aria-hidden className="text-good" /> : <X size={14} aria-hidden className="text-warn" />}<span className={k.used ? "text-muted" : ""}>{k.used ? "In the text" : "Missing"}</span></span>;
/** How many of the page's keywords its text has. */
function Coverage({ p }: { p: Page }) {
  const known = words(p).filter((k) => k.used !== null), has = known.filter((k) => k.used).length;
  if (!known.length) return <span className="text-faint">-</span>;
  return <span className="flex items-center gap-2.5"><span aria-hidden className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-raised"><span className={cx("block h-full rounded-full", has === known.length ? "bg-good" : "bg-warn")} style={{ width: `${(has / known.length) * 100}%` }} /></span><span className="whitespace-nowrap text-xs text-muted tabular-nums">{has} of {known.length}<span className="sr-only"> keywords are in the text</span></span></span>;
}

const ROW = "xl:grid xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1.1fr)_6.5rem_5rem_5.5rem_8rem] xl:items-center xl:gap-5";
const Small = ({ children }: { children: React.ReactNode }) => <span className="w-24 shrink-0 text-xs text-faint xl:hidden">{children}</span>;
function PageRow({ p, open, toggle }: { p: Page; open: boolean; toggle: () => void }) {
  return <li>
    <button type="button" aria-expanded={open} onClick={toggle} className={cx("relative flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-raised/40", open && "bg-raised/40")}>
      <ChevronDown size={16} aria-hidden className={cx("mt-0.5 shrink-0 text-faint transition-transform", !open && "-rotate-90")} />
      <span className={cx("block min-w-0 flex-1 space-y-2 xl:space-y-0", ROW)}>
        <span className="block min-w-0"><span className="block truncate font-medium" title={p.title ?? undefined}>{p.title ?? name(p.path)}</span><span className="block truncate text-xs text-muted">{name(p.path)}</span></span>
        <span className="flex min-w-0 items-baseline gap-2"><Small>Main keyword</Small><span className="min-w-0"><span className={cx("[overflow-wrap:anywhere]", !p.main && "text-faint")} dir="auto">{p.main?.keyword ?? "Not chosen yet"}</span><span className="block text-xs text-muted">{p.supporting.length ? `${p.supporting.length} supporting` : "No supporting yet"}{p.clash.length > 0 && <span className="ml-2 inline-flex items-center gap-1 text-warn"><AlertTriangle size={12} aria-hidden />Same as another page</span>}</span></span></span>
        <span className="flex items-baseline gap-2"><Small>Position</Small><Position value={p.main?.position} none={p.main?.source === "idea" ? "AI idea" : undefined} /></span>
        <span className="flex items-baseline gap-2 tabular-nums xl:justify-end"><Small>Impressions</Small>{num(seen(p))}</span>
        <span className="flex items-baseline gap-2 tabular-nums xl:justify-end"><Small>Bing searches</Small><Volume k={p.main} /></span>
        <span className="flex items-center gap-2"><Small>In the text</Small><Coverage p={p} /></span>
      </span>
    </button>
    {open && <div className="border-t border-line bg-bg/60 px-4 py-4 lg:pl-11">
      {p.clash.length > 0 && <p className="mb-3 flex items-start gap-2 rounded-lg bg-warn/10 px-3 py-2"><AlertTriangle size={16} aria-hidden className="mt-0.5 shrink-0 text-warn" /><span className="[overflow-wrap:anywhere]">These pages have the same main keyword and compete with this one: {p.clash.map(name).join(", ")}</span></p>}
      <div className="relative overflow-x-auto rounded-lg border border-line bg-card"><table className="table"><thead><tr><th>Keyword</th><th>Role</th><th>Position</th><th className="num">Impressions</th><th className="num">Bing / month</th><th>Text of the page</th></tr></thead><tbody>{words(p).map((k, i) => { const main = i === 0 && !!p.main; return <tr key={k.keyword}><td className={cx("min-w-52 !py-2.5 [overflow-wrap:anywhere]", main && "font-medium")} dir="auto">{k.keyword}</td><td className="!py-2.5">{main ? <span className="rounded-md bg-gold/10 px-2 py-0.5 text-xs font-medium text-gold">Main</span> : <span className="px-2 text-xs text-muted">Supporting</span>}</td><td className="whitespace-nowrap !py-2.5"><Position value={k.position} none={k.source === "idea" ? "AI idea" : undefined} /></td><td className="num !py-2.5">{num(k.impressions)}</td><td className="num !py-2.5"><Volume k={k} /></td><td className="!py-2.5"><InText k={k} /></td></tr>; })}{!words(p).length && <tr><td colSpan={6} className="text-muted">RankPilot chooses the keywords when it has read this page.</td></tr>}</tbody></table></div>
      <a href={p.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-gold hover:underline">Open the page<ExternalLink size={12} aria-hidden /></a>
    </div>}
  </li>;
}

/** All keywords in one bar, from the top of Google downwards. */
function Standing({ list }: { list: Word[] }) {
  const parts = [...RANK_BANDS.map((label, i) => ({ label, i: i as number | null, n: list.filter((k) => k.position !== null && bandOf(k.position) === i).length })), { label: "Not shown yet", i: null, n: list.filter((k) => k.position === null).length }];
  return <div className="border-t border-line px-5 py-4"><div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${p.label}: ${p.n}`).join(", ")}>{parts.filter((p) => p.n).map((p) => <span key={p.label} title={`${p.label}: ${num(p.n)}`} className={p.i === null ? "bg-line" : ""} style={{ flexGrow: p.n, flexBasis: 0, minWidth: 3, ...(p.i !== null && { background: `var(--color-rank-${p.i + 1})` }) }} />)}</div>
    <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-xs text-muted">{parts.map((p) => <li key={p.label} className="flex items-center gap-1.5"><RankDot i={p.i} />{p.label}<b className="font-semibold text-text tabular-nums">{num(p.n)}</b></li>)}</ul></div>;
}

/** One main keyword for each page and the keywords that support it. */
export function KeywordMap() {
  const { site, withSite } = useSite(), sites = useApi<Site[]>("websites", { refreshInterval: 5000 }), w = sites.data?.find((x) => x.id === site) ?? (sites.data?.length === 1 ? sites.data[0] : null);
  const q = useApi<Saved[]>(w ? `research?kind=keyword-map&site=${w.id}` : null, { refreshInterval: 10_000 }), working = !!w?.running.includes("keywords");
  const [show, setShow] = useState<Show>("all"), [sort, setSort] = useState<Sort>("seen"), [find, setFind] = useState(""), [all, setAll] = useState(false), [open, setOpen] = useState<string | null>(null);
  if (sites.data && !w) return <Card><Empty title="Choose one website first">Use the website switcher at the top of the menu.</Empty></Card>;
  return <Loaded q={q}>{([m]) => {
    if (!m) return <Card><Empty title={working ? "RankPilot is sorting your keywords" : "This list comes with the next daily run"}>{working ? "This takes a few minutes. You can leave this page." : "You do not have to type anything."}</Empty></Card>;
    const pages = m.data.pages, every = pages.flatMap(words), is: Record<Show, (p: Page) => boolean> = { all: () => true, missing: (p) => absent(p) > 0, clash: (p) => p.clash.length > 0, none: (p) => !p.main }, n = (s: Show) => pages.filter(is[s]).length;
    const text = find.trim().toLowerCase(), by: Record<Sort, (a: Page, b: Page) => number> = { seen: (a, b) => seen(b) - seen(a), volume: (a, b) => (b.main?.volume ?? -1) - (a.main?.volume ?? -1), rank: (a, b) => best(a) - best(b), missing: (a, b) => absent(b) - absent(a), name: () => 0 };
    const rows = pages.filter((p) => is[show](p) && (!text || `${p.path} ${p.title} ${words(p).map((k) => k.keyword).join(" ")}`.toLowerCase().includes(text))).sort((a, b) => by[sort](a, b) || a.path.localeCompare(b.path)), shown = all ? rows : rows.slice(0, 20);
    const one = every.filter((k) => k.position !== null && bandOf(k.position) < 2).length, lost = every.filter((k) => k.used === false).length;
    const facts = [["Pages with a main keyword", pages.length - n("none"), `of ${num(pages.length)} pages`], ["Supporting keywords", pages.reduce((a, p) => a + p.supporting.length, 0), `on ${num(pages.filter((p) => p.supporting.length).length)} pages`], ["On page one of Google", one, `of ${num(every.length)} keywords`], ["Missing from the text", lost, `on ${num(n("missing"))} pages`]] as const;
    return <div className="space-y-6">
      <section aria-label="Summary" className="overflow-hidden rounded-xl border border-line bg-card">
        <dl className="grid grid-cols-2 gap-px bg-line xl:grid-cols-4">{facts.map(([l, v, more]) => <div key={l} className="bg-card px-5 py-4"><dt className="text-muted">{l}</dt><dd className="mt-1.5 flex flex-wrap items-baseline gap-x-2"><span className="text-3xl font-semibold">{num(v)}</span><span className="text-xs text-faint">{more}</span></dd></div>)}</dl>
        <Standing list={every} />
        <p className="border-t border-line px-5 py-2.5 text-xs text-faint">Average positions in Google, {span(m.data.from, m.data.to)}. &quot;Bing / month&quot; is how often people search for these exact words in Bing, worldwide. Google is many times bigger, so use it to compare keywords. Updated {when(m.createdAt)}.</p>
      </section>
      <section aria-label="Pages and keywords" className="overflow-hidden rounded-xl border border-line bg-card">
        <div className="space-y-3 border-b border-line p-4">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-base font-semibold">Keywords by page</h2><Finder value={find} onChange={setFind} label="Find a page or keyword" sort={sort} onSort={setSort} sorts={[["seen", "Most seen first"], ["volume", "Most searched first"], ["rank", "Best position first"], ["missing", "Most missing first"], ["name", "By address"]]} /></div>
          <Chips value={show} onChange={(id) => { setShow(id); setAll(false); }} items={([["all", "All pages"], ["missing", "Missing from the text"], ["clash", "Same main keyword"], ["none", "No keyword yet"]] as [Show, string][]).map(([id, l]) => [id, l, n(id)] as [Show, string, number]).filter(([id, , c]) => id === "all" || id === show || c > 0)} />
        </div>
        {!rows.length ? <Empty title="Nothing found">Try another word or filter.</Empty> : <>
          <div aria-hidden className="hidden border-b border-line py-2.5 pl-11 pr-4 text-xs font-medium text-faint xl:block"><div className={ROW}><span>Page</span><span>Main keyword</span><span>Position</span><span className="text-right">Impressions</span><span className="text-right">Bing / month</span><span>In the text</span></div></div>
          <ul className="divide-y divide-line">{shown.map((p) => <PageRow key={p.path} p={p} open={open === p.path} toggle={() => setOpen(open === p.path ? null : p.path)} />)}</ul>
        </>}
        {rows.length > shown.length && <div className="border-t border-line p-3 text-center"><Button onClick={() => setAll(true)}>Show all {num(rows.length)} pages</Button></div>}
      </section>
      <p className="text-xs text-faint">RankPilot improves one or two pages a day and adds missing keywords where they really fit. To start with a certain page, open it in <Link href={withSite("/structure")} className="text-gold">Website Structure</Link>.</p>
    </div>;
  }}</Loaded>;
}
