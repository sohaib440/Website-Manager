"use client";
import { ArrowRight, ChevronDown, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Chips, Finder, Position } from "@/keywords-ui";
import { num, send, useApi, useSite, when, type Site } from "@/lib";
import { Badge, Button, Card, cx, Empty, ErrorNote, Loaded } from "@/ui";

type Verdict = "right" | "wrong" | "split" | "gone" | "none" | "other";
interface Row { keyword: string; key: string; impressions: number; clicks: number; position: number; pages: { path: string; impressions: number; position: number }[]; verdict: Verdict; shown: string; best: string | null; goesTo: string | null; why: string; inShown: boolean | null; inBest: boolean | null; canFix: boolean; fix: string | null }
interface View { home: string; ai: string | null; open: number; checkedAt: string; searches: Row[] }
type Show = "all" | "work" | Verdict;
type Sort = "seen" | "rank" | "name";

const NAMES: Record<Verdict, [label: string, tone: "good" | "warn" | "bad" | "plain"]> = { right: ["Right page", "good"], wrong: ["Wrong page", "bad"], split: ["Two pages compete", "warn"], gone: ["Old address", "warn"], none: ["No page for it", "warn"], other: ["Not your subject", "plain"] };
const name = (path: string) => path || "/ (home page)";
/** An old address that already leads to the best page needs no work. */
const solved = (r: Row) => r.verdict === "gone" && r.goesTo !== null && r.goesTo === r.best;
const needsWork = (r: Row) => r.verdict !== "right" && r.verdict !== "other" && !solved(r);

function advice(r: Row): string {
  if (r.verdict === "right") return "Nothing to do. Google shows the page that answers this search.";
  if (r.verdict === "other") return "Nothing to do. People who search this want something you do not offer.";
  if (r.verdict === "none") return "No page of yours answers this. Write one only if it fits your business.";
  if (r.verdict === "wrong") return `${name(r.best!)} should answer this search.${r.inBest === false ? " The words are missing in its text, so Google cannot see that." : ""}${r.inShown ? " The title of the page shown now uses the words, which pulls the search to the wrong page." : ""}`;
  if (r.verdict === "split") return `Google changes between your pages. ${name(r.best!)} should lead, and the others should link to it.`;
  if (solved(r)) return "Nothing to do. The old address already leads to the right page. Google needs some weeks to replace it.";
  const now = r.goesTo === null ? "The old address no longer opens" : `The old address now leads to ${name(r.goesTo)}`;
  return r.best === null ? `${now}, and no page of yours answers this search.` : `${now}. It should lead to ${name(r.best)}.${r.inBest === false ? " That page does not have the words of this search yet." : ""}`;
}

const GRID = "lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.6fr)_9.5rem_5rem_5.5rem] lg:items-center lg:gap-5";
const Small = ({ children }: { children: React.ReactNode }) => <span className="w-24 shrink-0 text-xs text-faint lg:hidden">{children}</span>;
function Search({ r, site, home, repo, open, toggle, reload }: { r: Row; site: string; home: string; repo: boolean; open: boolean; toggle: () => void; reload: () => Promise<unknown> }) {
  const { withSite } = useSite(), [busy, setBusy] = useState(false), [error, setError] = useState(""), [label, tone] = NAMES[r.verdict];
  const waiting = r.fix === "pending" || r.fix === "preparing";
  const act = async (path: string, body: object) => { setBusy(true); setError(""); try { await send("POST", path, body); await reload(); } catch (e) { setError((e as Error).message); } setBusy(false); };
  const Page = ({ path }: { path: string }) => <a className="inline-flex items-center gap-1 text-gold [overflow-wrap:anywhere] hover:underline" href={home + (path || "/")} target="_blank" rel="noreferrer">{name(path)}<ExternalLink size={12} aria-hidden className="shrink-0" /></a>;
  return <li>
    <button type="button" aria-expanded={open} onClick={toggle} className={cx("flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-raised/40", open && "bg-raised/40")}>
      <ChevronDown size={16} aria-hidden className={cx("mt-0.5 shrink-0 text-faint transition-transform", !open && "-rotate-90")} />
      <span className={cx("block min-w-0 flex-1 space-y-2 lg:space-y-0", GRID)}>
        <span className="block min-w-0 font-medium [overflow-wrap:anywhere]" dir="auto">{r.keyword}</span>
        <span className="block min-w-0 text-muted"><span className={cx("block truncate", r.verdict === "gone" && "line-through decoration-faint")}>{name(r.shown)}</span>{r.best !== null && r.best !== r.shown && r.verdict !== "other" && <span className="flex min-w-0 items-center gap-1.5 text-text"><ArrowRight size={13} aria-hidden className="shrink-0 text-good" /><span className="sr-only">Should be </span><span className="truncate">{name(r.best)}</span></span>}</span>
        <span className="block"><Badge tone={solved(r) ? "good" : tone}>{solved(r) ? "Moved correctly" : label}</Badge></span>
        <span className="flex items-baseline gap-2"><Small>Position</Small><Position value={r.position} /></span>
        <span className="flex items-baseline gap-2 tabular-nums lg:justify-end"><Small>Impressions</Small>{num(r.impressions)}</span>
      </span>
    </button>
    {open && <div className="space-y-4 border-t border-line bg-bg/60 px-4 py-4 lg:pl-11">
      <p className="max-w-3xl font-medium [overflow-wrap:anywhere]">{advice(r)}</p>
      {r.why && <p className="max-w-3xl text-muted">{r.why}</p>}
      <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
        <div><dt className="text-xs text-faint">Google shows</dt><dd className="mt-1 space-y-1">{r.pages.slice(0, 4).map((p) => <div key={p.path} className="flex flex-wrap items-baseline gap-x-3"><Page path={p.path} /><span className="text-xs text-muted">{num(p.impressions)} impressions, position {num(p.position, 0)}</span></div>)}</dd></div>
        {r.verdict !== "other" && <div><dt className="text-xs text-faint">Should answer it</dt><dd className="mt-1">{r.best === null ? <span className="text-muted">No page yet</span> : <div className="flex flex-wrap items-baseline gap-x-3"><Page path={r.best} />{r.inBest !== null && <span className={cx("text-xs", r.inBest ? "text-muted" : "text-warn")}>{r.inBest ? "Has the words in its text" : "The words are missing in its text"}</span>}</div>}</dd></div>}
      </dl>
      {error && <ErrorNote>{error}</ErrorNote>}
      {waiting ? <p className="text-muted">{r.fix === "preparing" ? "A fix is being prepared." : <>A fix is ready. <Link className="text-gold" href={withSite("/approvals")}>Look at it in Approvals</Link>.</>}</p>
        : r.canFix ? repo ? <div className="flex flex-wrap items-center gap-3"><Button kind="primary" busy={busy} onClick={() => act("placement/fix", { site, key: r.key })}>Prepare a fix</Button><span className="text-xs text-muted">Nothing goes live until you approve it.</span></div> : <p className="text-muted">Connect this website&apos;s GitHub repository, and RankPilot can prepare the fix. <Link className="text-gold" href={withSite("/system/seo-tools?tool=github")}>Connect GitHub</Link></p>
          : r.verdict === "none" && <p className="text-muted">You can have a page about this written in the <Link className="text-gold" href={withSite("/content/writer")}>Article Writer</Link>.</p>}
    </div>}
  </li>;
}

/** Whether Google shows the page that should answer each search. */
export function PlacementCheck() {
  const { site } = useSite(), sites = useApi<Site[]>("websites", { refreshInterval: 5000 }), w = sites.data?.find((x) => x.id === site) ?? (sites.data?.length === 1 ? sites.data[0] : null);
  const q = useApi<View | null>(w ? `placement?site=${w.id}` : null, { refreshInterval: 10_000 }), working = !!w?.running.includes("keywords");
  const [show, setShow] = useState<Show>("all"), [sort, setSort] = useState<Sort>("seen"), [find, setFind] = useState(""), [all, setAll] = useState(false), [open, setOpen] = useState<string | null>(null), [error, setError] = useState("");
  if (sites.data && !w) return <Card><Empty title="Choose one website first">Use the website switcher at the top of the menu.</Empty></Card>;
  const run = async () => { setError(""); try { await send("POST", "agents/run", { site: w!.id, agent: "keywords" }); await sites.mutate(); } catch (e) { setError((e as Error).message); } };
  const button = <Button busy={working} disabled={!w} onClick={run}>{working ? "Checking" : "Check now"}</Button>;
  return <Loaded q={q}>{(v) => {
    if (!v) return <Card><Empty title={working ? "RankPilot is checking your searches" : "Nothing checked yet"}>{working ? "This takes a few minutes. You can leave this page." : <><p>This comes with the next daily check, when Search Console has data for this website.</p><div className="mt-4 flex justify-center">{button}</div></>}{error && <ErrorNote>{error}</ErrorNote>}</Empty></Card>;
    const list = v.searches, is = (s: Show) => (r: Row) => s === "all" || (s === "work" ? needsWork(r) : r.verdict === s), n = (s: Show) => list.filter(is(s)).length, text = find.trim().toLowerCase();
    const by: Record<Sort, (a: Row, b: Row) => number> = { seen: (a, b) => b.impressions - a.impressions, rank: (a, b) => a.position - b.position, name: () => 0 };
    const rows = list.filter((r) => is(show)(r) && (!text || `${r.keyword} ${r.shown} ${r.best ?? ""}`.toLowerCase().includes(text))).sort((a, b) => by[sort](a, b) || a.keyword.localeCompare(b.keyword)), shown = all ? rows : rows.slice(0, 25);
    const good = n("right") + list.filter(solved).length;
    const facts = [["Searches checked", list.length, v.open ? `${num(v.open)} still waiting` : "the most seen ones"], ["On the right page", good, `of ${num(list.length)}`], ["Wrong page or competing", n("wrong") + n("split"), "can be fixed"], ["Old address or no page", n("none") + list.filter((r) => r.verdict === "gone" && !solved(r)).length, "need a decision"]] as const;
    return <div className="space-y-6">
      {error && <ErrorNote>{error}</ErrorNote>}
      <section aria-label="Summary" className="overflow-hidden rounded-xl border border-line bg-card">
        <dl className="grid grid-cols-2 gap-px bg-line xl:grid-cols-4">{facts.map(([l, x, more]) => <div key={l} className="bg-card px-5 py-4"><dt className="text-muted">{l}</dt><dd className="mt-1.5 flex flex-wrap items-baseline gap-x-2"><span className="text-3xl font-semibold">{num(x)}</span><span className="text-xs text-faint">{more}</span></dd></div>)}</dl>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3"><p className="text-xs text-faint">Searches of the last 28 days in Google. Checked {when(v.checkedAt)}{v.ai && `, judged by ${v.ai}`}. An AI can be wrong, so look at a page before you change it.</p>{button}</div>
      </section>
      <section aria-label="Searches" className="overflow-hidden rounded-xl border border-line bg-card">
        <div className="space-y-3 border-b border-line p-4">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-base font-semibold">Searches and their pages</h2><Finder value={find} onChange={setFind} label="Find a search or page" sort={sort} onSort={setSort} sorts={[["seen", "Most seen first"], ["rank", "Best position first"], ["name", "By name"]]} /></div>
          <Chips value={show} onChange={(id) => { setShow(id); setAll(false); }} items={([["all", "All"], ["work", "Needs work"], ...(Object.keys(NAMES) as Verdict[]).map((k) => [k, NAMES[k][0]])] as [Show, string][]).map(([id, l]) => [id, l, n(id)] as [Show, string, number]).filter(([id, , c]) => id === "all" || id === show || c > 0)} />
        </div>
        {!rows.length ? <Empty title="Nothing found">Try another word or filter.</Empty> : <>
          <div aria-hidden className="hidden border-b border-line py-2.5 pl-11 pr-4 text-xs font-medium text-faint lg:block"><div className={GRID}><span>Search</span><span>Page in Google, and the page it should be</span><span>Result</span><span>Position</span><span className="text-right">Impressions</span></div></div>
          <ul className="divide-y divide-line">{shown.map((r) => <Search key={r.key} r={r} site={w!.id} home={v.home} repo={!!w!.repo} open={open === r.key} toggle={() => setOpen(open === r.key ? null : r.key)} reload={() => q.mutate()} />)}</ul>
        </>}
        {rows.length > shown.length && <div className="border-t border-line p-3 text-center"><Button onClick={() => setAll(true)}>Show all {num(rows.length)} searches</Button></div>}
      </section>
    </div>;
  }}</Loaded>;
}
