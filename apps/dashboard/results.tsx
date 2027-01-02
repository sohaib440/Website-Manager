"use client";
import { ArrowDown, ArrowRight, ArrowUp, Check, ChevronRight, ExternalLink, FilePlus2, Lightbulb, PenLine, Wrench } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Chips, Switch } from "@/keywords-ui";
import { day, num, pathOf, send, useApi, useSite, when } from "@/lib";
import { MetricBoxes, PerformanceChart, useMetrics, type Totals } from "@/search";
import { Badge, Button, Card, cx, Empty, ErrorNote, Loaded, PageHeader, Panel } from "@/ui";

interface Numbers { clicks: number; impressions: number; position: number | null }
interface Span { from: string; to: string }
interface Two { before: string[]; after: string[] }
interface Row { id: string; kind: string; isNew: boolean; title: string; url: string | null; summary: string | null; at: string | null; live: "yes" | "no" | "unknown"; since: string | null; words: (Two & { moreBefore: number; moreAfter: number }) | null; code: Two | null; google: { before: Numbers | null; after: Numbers | null; days: number; period: { before: Span; after: Span | null }; through: string; outcome: "better" | "worse" | "same" | "little" | null } | null; site: string }
interface View { checkedAt: string | null; daily: { date: string; clicks: number; impressions: number; position: number }[]; rows: Row[] }
type State = "off" | "unknown" | "measuring" | "better" | "worse" | "same" | "little";
type Show = "all" | "off" | "measuring" | "better" | "worse" | "same";

const NAMES: Record<State, [string, "good" | "warn" | "bad" | "plain"]> = { off: ["Not live yet", "warn"], unknown: ["Live not confirmed", "plain"], measuring: ["Measuring", "plain"], better: ["Better", "good"], worse: ["Worse", "bad"], same: ["No clear change", "plain"], little: ["Too few searches", "plain"] };
const stateOf = (r: Row): State => (r.live === "no" ? "off" : r.live === "unknown" ? "unknown" : r.google?.outcome ?? "measuring");
const span = (s: Span) => `${day(s.from)} to ${day(s.to)}`;

function meaning(r: Row): string {
  const s = stateOf(r), g = r.google;
  if (s === "off") return "Visitors and Google do not see this change yet. It is approved and saved on GitHub, but the website still shows the old version. Counting starts when it is live.";
  if (s === "unknown") return "This change has no new words on the page, so RankPilot cannot see from outside whether it is live.";
  if (!g) return "Connect Search Console to see what this change does in Google.";
  if (s === "measuring") return `Live since ${day(r.since!.slice(0, 10))}. Google's numbers arrive 2 to 3 days late, and a fair comparison needs 7 days. ${g.days} of 7 days so far.`;
  const days = `${g.days} days before and ${g.days} days after`;
  if (s === "little") return `Compared ${days}. Google showed this page too rarely to say anything.`;
  return `Compared ${days}. ${s === "better" ? "The page does better in Google." : s === "worse" ? "The page does worse in Google. Look at the page, and undo the change in Approvals if it continues." : "The numbers are about the same."} Other things also move rankings, so this is a hint and not proof.`;
}

const KIND = { new: [FilePlus2, "New page"], improve: [PenLine, "Better text"], fix: [Wrench, "Fix"], advice: [Lightbulb, "Advice"] } as const;
const kindOf = (r: Row) => KIND[r.isNew ? "new" : r.kind === "article" ? "improve" : r.kind === "advice" ? "advice" : "fix"];

type Metric = "clicks" | "impressions" | "position";
const METRICS: [Metric, string][] = [["clicks", "Clicks"], ["impressions", "Impressions"], ["position", "Average position"]];
const show1 = (m: Metric, n: number) => num(n, m === "position" ? 1 : 0);
/** An arrow with the difference. For positions a lower number is better. */
function Diff({ m, before, after }: { m: Metric; before: number | null | undefined; after: number | null | undefined }) {
  if (before == null || after == null) return null;
  const d = after - before;
  if (Math.abs(d) < (m === "position" ? 0.05 : 0.5)) return <span className="text-xs text-faint">No change</span>;
  const good = m === "position" ? d < 0 : d > 0, Icon = good ? ArrowUp : ArrowDown;
  return <span className={cx("inline-flex items-center gap-0.5 text-xs font-medium tabular-nums", good ? "text-good" : "text-bad")}><Icon size={12} aria-hidden /><span className="sr-only">{good ? "better by" : "worse by"}</span>{show1(m, Math.abs(d))}</span>;
}

/** Where the changes are on their way from your approval to a result in Google. */
function Journey({ rows, checkedAt, withSite }: { rows: Row[]; checkedAt: string | null; withSite: (p: string) => string }) {
  const n = rows.length, off = rows.filter((r) => r.live === "no").length, live = rows.filter((r) => r.live === "yes").length, measured = rows.filter((r) => r.live === "yes" && r.google?.outcome).length;
  const steps: [string, string, number][] = [["Approved", "You said yes", n], ["Saved on GitHub", "The new code is ready", n], ["Live on your website", "Visitors and Google see it", live], ["Result in Google", "After 7 days of data", measured]];
  const at = steps.findIndex(([, , x]) => x < n);
  return <Card className="flex flex-col"><div className="px-5 pt-5 sm:px-6"><h2 className="font-semibold">Progress of your changes</h2><p className="mt-0.5 text-muted">{n === 1 ? "1 approved change" : `${n} approved changes`}</p></div>
    <ol className="flex-1 px-5 py-5 sm:px-6">{steps.map(([label, text, x], i) => { const done = x === n, here = i === at, stuck = here && off > 0; return <li key={label} aria-current={here ? "step" : undefined} className="relative flex gap-3.5 pb-5 last:pb-0">
      {i < 3 && <span aria-hidden className={cx("absolute bottom-0 left-[0.84rem] top-7 w-px", done ? "bg-good/50" : "bg-line")} />}
      <span aria-hidden className={cx("relative grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold", done ? "border-good/40 bg-good/10 text-good" : stuck ? "border-warn/60 bg-warn/10 text-warn" : "border-line bg-raised text-muted")}>{done ? <Check size={14} /> : i + 1}</span>
      <div className="flex min-w-0 flex-1 items-start justify-between gap-3"><div><p className={cx("font-medium", !done && !here && "text-muted")}>{label}</p><p className="mt-0.5 text-xs text-faint">{text}</p></div><p className="shrink-0 tabular-nums"><span className={cx("font-semibold", stuck && "text-warn")}>{x}</span><span className="text-faint"> / {n}</span></p></div></li>; })}</ol>
    {off > 0 && <div className="mx-5 mb-5 rounded-lg border border-warn/30 bg-warn/10 p-4 sm:mx-6"><p className="font-medium">{off === 1 ? "1 change is" : `${off} changes are`} waiting for your server</p><p className="mt-1 leading-relaxed text-muted">Your website still runs the old version, so Google cannot react yet.</p><Link href={withSite("/deployments")} className="mt-3 inline-flex h-9 items-center gap-2 rounded-lg bg-accent px-3.5 font-medium text-black">Put them live<ArrowRight size={15} aria-hidden /></Link></div>}
    <p className="border-t border-line px-5 py-3 text-xs text-faint sm:px-6">{checkedAt ? `Live website checked ${when(checkedAt)}` : "The live website is checked every day"}</p></Card>;
}

const totals = (days: View["daily"]): Totals => { const clicks = days.reduce((n, d) => n + d.clicks, 0), seen = days.reduce((n, d) => n + d.impressions, 0); return { clicks, impressions: seen, ctr: seen ? clicks / seen : null, position: seen ? days.reduce((n, d) => n + d.position * d.impressions, 0) / seen : null }; };
/** All numbers together, like in Search Console. */
function Performance({ v }: { v: View }) {
  const metrics = useMetrics(["clicks", "impressions", "ctr", "position"]), [view, setView] = useState<"time" | "over">("time"), all = v.daily;
  if (all.length < 2) return null;
  // A day without impressions has no position.
  const days = all.map((d) => ({ ...d, position: d.impressions ? d.position : null, previous: null })), now = days.slice(-28), before = days.slice(-56, -28), fair = before.length === 28;
  const edge = (d: { date: string }[]) => ({ from: d[0].date, to: d.at(-1)!.date }), current = totals(all.slice(-28)), previous = fair ? totals(all.slice(-56, -28)) : null, over = fair && view === "over";
  const live = new Map<string, string[]>(); for (const r of v.rows) if (r.since) { const d = r.since.slice(0, 10); live.set(d, [...(live.get(d) ?? []), shortTitle(r)]); }
  const marks = [...live].filter(([d]) => (over ? now : days).some((x) => x.date === d)).map(([date, text]) => ({ date, text }));
  const s = over ? { daily: now.map((d, i) => ({ ...d, previous: before[i] })), previous, period: { ...edge(now), prevFrom: before[0].date, prevTo: before.at(-1)!.date } } : { daily: days, previous: null, period: { ...edge(days), prevFrom: null, prevTo: null } };
  return <Card className="min-w-0"><div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 pb-4 pt-5 sm:px-6"><div><h2 className="font-semibold">Your whole website in Google</h2><p className="mt-0.5 text-muted">{fair ? `${span(edge(now))}, compared with ${span(edge(before))}` : span(edge(now))}</p></div>{fair && <Switch label="Graph" value={view} onChange={setView} items={[["time", "Timeline"], ["over", "Before over now"]]} />}</div>
    <div role="group" aria-label="Numbers in the graph" className="grid grid-cols-2 divide-x divide-line border-y border-line sm:grid-cols-4"><MetricBoxes s={{ current, previous }} metrics={metrics} /></div>
    <div className="px-5 pb-4 pt-4 sm:px-6"><PerformanceChart key={view} s={s} on={metrics.on} by="day" className="h-72" compared={over} marks={marks} areas={over || !fair ? [] : [{ ...edge(before), color: "var(--color-bad)" }, { ...edge(now), color: "var(--color-series)" }]} />
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-faint">{!over && fair && [["Before", "bad"], ["Now", "series"]].map(([l, c]) => <span key={l} className="flex items-center gap-1.5 text-muted"><span aria-hidden className="size-2.5 rounded-sm border" style={{ borderColor: `var(--color-${c})`, background: `color-mix(in srgb, var(--color-${c}) 35%, transparent)` }} />{l}</span>)}<span>Click a box to hide or show its line. Every line has its own scale.{marks.length > 0 && " A dashed upright line marks the day a change went live."}</span></div></div></Card>;
}

function Lines({ lines, more = 0, code }: { lines: string[]; more?: number; code?: boolean }) {
  const [all, setAll] = useState(false), shown = all ? lines : lines.slice(0, 4), rest = lines.length - shown.length;
  return <><ul className={cx("max-w-3xl space-y-2 leading-relaxed [overflow-wrap:anywhere]", code && "font-mono text-xs")}>{shown.map((l) => <li key={l}>{l}</li>)}</ul>
    {rest > 0 && <button type="button" className="mt-2.5 text-gold hover:underline" onClick={() => setAll(true)}>Show {rest} more</button>}{all && more > 0 && <p className="mt-2.5 text-xs text-faint">And {more} more lines. Open the page to read all of it.</p>}</>;
}
const Box = ({ title, after, children }: { title: string; after?: boolean; children: React.ReactNode }) => <section className={cx("min-w-0 rounded-lg border p-4", after ? "border-good/30 bg-good/5" : "border-bad/30 bg-bad/5")}><h4 className={cx("mb-2.5 text-xs font-semibold", after ? "text-good" : "text-bad")}>{title}</h4>{children}</section>;
/** Two boxes only when there is something on both sides. */
function Words({ r }: { r: Row }) {
  const two = r.code ?? r.words;
  if (!two || (!two.before.length && !two.after.length)) return null;
  const code = !!r.code, w = r.words, title = (when: string) => `${when}, ${code ? "in the code" : "on the page"}`;
  return <div><h3 className="font-semibold">What changed</h3><p className="mb-3 mt-0.5 text-muted">{code ? "The words on the page stay the same. The code behind it changed." : r.isNew ? "This page did not exist before." : !two.before.length ? "New text was added. Nothing was removed." : !two.after.length ? "Text was removed." : "Old words were replaced with new ones."}</p>
    <div className={cx("grid gap-3", two.before.length > 0 && two.after.length > 0 && "lg:grid-cols-2")}>{two.before.length > 0 && <Box title={title("Before")}><Lines code={code} lines={two.before} more={w?.moreBefore} /></Box>}{two.after.length > 0 && <Box after title={r.isNew ? "The new page" : title("After")}><Lines code={code} lines={two.after} more={w?.moreAfter} /></Box>}</div></div>;
}
function Google({ r }: { r: Row }) {
  const g = r.google;
  if (!g) return null;
  const start = r.live === "yes" ? "Measuring" : "Starts when live";
  return <div><h3 className="font-semibold">This page in Google</h3><p className="mb-3 mt-0.5 text-muted">{r.isNew ? "New page, so there are no numbers from before." : `Before: ${span(g.period.before)}.`} {g.period.after ? `After: ${span(g.period.after)}.` : ""}</p>
    <dl className="grid gap-3 sm:grid-cols-3">{METRICS.map(([m, l]) => { const b = g.before?.[m], a = g.after?.[m]; return <div key={m} className="rounded-lg border border-line p-4"><dt className="flex items-center justify-between gap-2 text-muted">{l}<Diff m={m} before={b} after={a} /></dt><dd className="mt-2.5 flex items-end gap-3"><span><span className="block text-xs text-faint">Before</span><span className="text-xl tabular-nums text-muted">{b == null ? "None" : show1(m, b)}</span></span><ArrowRight size={16} aria-hidden className="mb-1.5 text-faint" /><span><span className="block text-xs text-faint">After</span>{a == null ? <span className="block pb-0.5 text-muted">{g.after ? "None" : start}</span> : <span className="text-xl font-semibold tabular-nums">{show1(m, a)}</span>}</span></dd></div>; })}</dl></div>;
}

/** The kind is shown beside it, so the title does not repeat it. */
const shortTitle = (r: Row) => r.title.replace(/^New (?:page|tool): /, "").replace(/^Improve \/\S*: /, "");
/** One side of a change: what the page says, and its numbers in Google. */
function Half({ r, after }: { r: Row; after?: boolean }) {
  const two = r.code ?? r.words, lines = (after ? two?.after : two?.before) ?? [], g = r.google, n = after ? g?.after : g?.before, period = after ? g?.period.after : g?.period.before;
  const none = after ? (r.words ? "The old text was removed." : "Done as advised.") : r.isNew ? "This page did not exist." : two?.after.length ? "This text was not on the page." : "As it was.";
  const when = after ? (period ? span(period) : r.live === "yes" ? `Measuring, ${g?.days ?? 0} of 7 days` : r.live === "no" ? "Starts when live" : "Live not confirmed") : r.isNew ? "New page" : period ? span(period) : "";
  return <div className={cx("flex min-w-0 flex-col rounded-lg border", after ? "border-good/30 bg-good/5" : "border-bad/30 bg-bad/5")}>
    <div className="flex-1 px-4 pb-3.5 pt-3"><p className="flex flex-wrap items-baseline justify-between gap-x-3"><span className={cx("font-semibold", after ? "text-good" : "text-bad")}>{after ? "After" : "Before"}</span><span className="text-xs text-muted">{when}</span></p>
      <p className={cx("mt-2 line-clamp-2 leading-relaxed [overflow-wrap:anywhere]", !lines.length && "text-muted", r.code && lines.length > 0 && "font-mono text-xs")}>{lines.length ? lines.slice(0, 2).join(r.code ? " " : " · ") : none}</p></div>
    <dl className={cx("grid grid-cols-3 border-t", after ? "border-good/20" : "border-bad/20")}>{METRICS.map(([m, l]) => { const x = n?.[m]; return <div key={m} className="min-w-0 px-4 py-2.5"><dt className="truncate text-xs text-muted">{m === "position" ? "Position" : l}</dt><dd className="mt-0.5 flex flex-wrap items-baseline gap-x-2"><span className={cx("text-lg font-semibold tabular-nums", x == null && "text-faint")}>{x == null ? <>–<span className="sr-only">No number yet</span></> : show1(m, x)}</span>{after && <Diff m={m} before={g?.before?.[m]} after={x} />}</dd></div>; })}</dl></div>;
}
function Item({ r, many, open }: { r: Row; many: boolean; open: () => void }) {
  const [label, tone] = NAMES[stateOf(r)], [Icon, kind] = kindOf(r);
  return <li><button type="button" aria-haspopup="dialog" onClick={open} className="group block w-full px-5 py-5 text-left transition-colors hover:bg-raised/40 sm:px-6">
    <span className="flex items-start gap-3.5"><span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-raised text-muted"><Icon size={16} aria-hidden /></span>
      <span className="min-w-0 flex-1 sm:flex sm:items-start sm:justify-between sm:gap-4"><span className="block min-w-0"><span className="block font-medium [overflow-wrap:anywhere]">{shortTitle(r)}</span><span className="mt-0.5 block text-xs text-faint [overflow-wrap:anywhere]">{kind} · {many && `${r.site} · `}{r.url ? pathOf(r.url) : "Whole website"} · {when(r.at)}</span></span><span className="mt-2 block shrink-0 sm:mt-0.5"><Badge tone={tone}>{label}</Badge></span></span>
      <ChevronRight size={16} aria-hidden className="mt-1.5 shrink-0 text-faint transition-transform group-hover:translate-x-0.5" /></span>
    <div className="mt-4 grid gap-3 md:grid-cols-2"><Half r={r} /><Half r={r} after /></div>
  </button></li>;
}
function Detail({ r, close }: { r: Row; close: () => void }) {
  const [label, tone] = NAMES[stateOf(r)], [, kind] = kindOf(r);
  return <Panel reading="medium" title={shortTitle(r)} onClose={close}><div className="space-y-7 p-5 sm:p-7">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2"><Badge tone={tone}>{label}</Badge><span className="text-muted">{kind}</span><span className="text-muted">{r.kind === "advice" ? "Done" : "Approved"} {when(r.at)}</span>{r.url && <a className="inline-flex items-center gap-1.5 text-gold [overflow-wrap:anywhere] hover:underline" href={r.url} target="_blank" rel="noreferrer">{pathOf(r.url)}<ExternalLink size={13} aria-hidden className="shrink-0" /></a>}</div>
    <p className="rounded-lg bg-raised px-4 py-3.5 leading-relaxed">{meaning(r)}</p>
    <Google r={r} />
    <Words r={r} />
    {r.summary && <div><h3 className="font-semibold">What RankPilot did</h3><p className="mt-1 leading-relaxed text-muted [overflow-wrap:anywhere]">{r.summary}</p></div>}
  </div></Panel>;
}

export function Results() {
  const { withSite, site } = useSite(), q = useApi<View>(withSite("results")), [show, setShow] = useState<Show>("all"), [open, setOpen] = useState<string | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const check = async () => { setBusy(true); setError(""); try { await send("POST", "results/check", site ? { site } : {}); await q.mutate(); } catch (e) { setError((e as Error).message); } setBusy(false); };
  return <><PageHeader title="Results" text="What your approved changes did: before, after, and the effect in Google."><Button busy={busy} onClick={() => void check()}>Check now</Button></PageHeader>
    {error && <div className="mb-5"><ErrorNote>{error}</ErrorNote></div>}
    <Loaded q={q}>{(v) => {
      const groups: Record<Show, State[]> = { all: ["off", "unknown", "measuring", "better", "worse", "same", "little"], off: ["off"], measuring: ["measuring", "unknown"], better: ["better"], worse: ["worse"], same: ["same", "little"] };
      const of = (id: Show) => v.rows.filter((r) => groups[id].includes(stateOf(r))), rows = of(show);
      if (!v.rows.length) return <div className="space-y-6"><Card><Empty title="No results yet">Approve a change, and its effect is measured here. <Link className="text-gold" href={withSite("/approvals")}>Open Approvals</Link></Empty></Card><Performance v={v} /></div>;
      return <div className="space-y-6">
        {v.daily.length > 1 ? <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_21rem]"><Performance v={v} /><Journey rows={v.rows} checkedAt={v.checkedAt} withSite={withSite} /></div> : <Journey rows={v.rows} checkedAt={v.checkedAt} withSite={withSite} />}
        <Card><div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6"><div><h2 className="font-semibold">Before and after each change</h2><p className="mt-0.5 text-muted">The page text and its Google numbers. Open a change to read all of it.</p></div><Chips value={show} onChange={setShow} items={([["all", "All"], ["off", "Not live yet"], ["measuring", "Measuring"], ["better", "Better"], ["worse", "Worse"], ["same", "No clear change"]] as [Show, string][]).map(([id, l]): [Show, string, number] => [id, l, of(id).length]).filter(([id, , n]) => id === "all" || id === show || n > 0)} /></div>
          {rows.length ? <ul className="divide-y divide-line">{rows.map((r) => <Item key={r.id} r={r} many={!site} open={() => setOpen(r.id)} />)}</ul> : <Empty title="Nothing here" />}</Card>
        {v.rows.filter((r) => r.id === open).map((r) => <Detail key={r.id} r={r} close={() => setOpen(null)} />)}
      </div>;
    }}</Loaded></>;
}
