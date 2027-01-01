"use client";
import { ChevronLeft, ChevronRight, Printer } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { day, money, num, pathOf, SEVERITIES, useApi, useSite, type Comparison, type Severity } from "@/lib";
import { span } from "@/period";
import { METRICS, PerformanceChart, type Data, type Key, type Metric, type Search } from "@/search";
import { Button, Card, cx, Empty, ErrorNote, Field, Loaded, SeverityBadge, SiteLogo } from "@/ui";

type Kind = "weekly" | "monthly" | "custom";
interface Range { id: string; name: string; domain: string; since: string; metrics: Comparison[]; found: number; fixed: number; done: { title: string; decidedAt: string }[]; open: Partial<Record<Severity, number>>; pending: number; next: { id: string; title: string; action: string; impact: string }[] }

const iso = (d: Date) => d.toISOString().slice(0, 10);
const shift = (n: number, base = new Date()) => { const d = new Date(base); d.setUTCDate(d.getUTCDate() + n); return d; };
/** Full weeks from Monday to Sunday, or full months. 1 is the newest one that is over. */
function periodOf(kind: string, back: number): [string, string] {
  const now = new Date(iso(new Date()) + "T00:00:00Z");
  if (kind === "weekly") { const monday = shift(-((now.getUTCDay() + 6) % 7) - 7 * back, now); return [iso(monday), iso(shift(6, monday))]; }
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
  return [iso(first), iso(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)))];
}
const month = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const times = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** The paper every report is written on: who it is about, what it covers and when it was made. */
export function Sheet({ site, title, period, made, children }: { site: { id: string; name: string; domain: string }; title: string; period: string; made: string; children: React.ReactNode }) {
  return <article className="break-after-page rounded-xl border border-line bg-card last:break-after-auto print:rounded-none print:border-0">
    <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-5 border-b border-line p-6 sm:px-8 print:px-0 print:pt-0">
      <div className="flex min-w-0 items-center gap-4"><SiteLogo site={site} className="size-11 rounded-lg text-lg" /><div className="min-w-0"><h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{site.name}</h2><p className="text-muted [overflow-wrap:anywhere]">{site.domain}</p></div></div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1"><dt className="text-faint">Report</dt><dd className="font-medium">{title}</dd><dt className="text-faint">Period</dt><dd className="font-medium">{period}</dd><dt className="text-faint">Prepared</dt><dd>{made}</dd></dl>
    </header>
    <div className="divide-y divide-line px-6 sm:px-8 print:px-0">{children}</div>
  </article>;
}
export const Part = ({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) => <section className="py-6"><div className="mb-4 break-inside-avoid break-after-avoid"><h3 className="text-base font-semibold">{title}</h3>{note && <p className="mt-0.5 text-muted">{note}</p>}</div>{children}</section>;

/** The change between two periods, with a word next to the colour. */
function Change({ now, before, kind }: { now: number; before: number | null | undefined; kind: "count" | "ctr" | "position" }) {
  if (before == null) return <span className="text-faint">-</span>;
  const diff = now - before, small = Math.abs(diff) < (kind === "ctr" ? 0.0005 : kind === "position" ? 0.05 : 0.005);
  if (small) return <span className="text-muted">No change</span>;
  const good = kind === "position" ? diff < 0 : diff > 0;
  const size = kind === "ctr" ? `${num(Math.abs(diff) * 100, 1)} points` : kind === "position" ? `${num(Math.abs(diff), 1)} places` : before ? `${num((Math.abs(diff) / before) * 100)}%` : num(Math.abs(diff));
  return <span className={cx("font-medium", good ? "text-good" : "text-bad")}>{kind === "position" ? `${size} ${good ? "better" : "worse"}` : `${diff > 0 ? "+" : "−"}${size}`}</span>;
}

/** A few plain sentences made from the measured numbers, without AI. */
function summary(s: Range, g: Search | null, from: string, to: string, partly: boolean): string[] {
  if (!g) return [`There is no Google Search data for ${s.name} in this period.`];
  const { current: c, previous: p } = g, out: string[] = [], when = span(g.period.from, g.period.to);
  if (!c.impressions) out.push(`${s.name} did not appear in Google Search from ${when}${p?.impressions ? `. In the period before it appeared ${times(p.impressions, "time")}` : ""}.`);
  else {
    const change = p && p.impressions ? (c.impressions - p.impressions) / p.impressions : null;
    out.push(`${s.name} appeared ${times(c.impressions, "time")} in Google Search${change === null ? "" : Math.abs(change) < 0.03 ? ", about the same as in the period before" : `, ${num(Math.abs(change) * 100)}% ${change > 0 ? "more" : "less"} than in the period before`}. This brought ${times(c.clicks, "visit")}${p ? `, compared with ${num(p.clicks)} before` : ""}.`);
    if (g.drop && g.drop.date >= from && g.drop.date <= to) out.push(`On ${day(g.drop.date)} its impressions fell from about ${num(g.drop.before)} to ${num(g.drop.after)} a day and did not recover. This is the most important point to look into.`);
    if (c.position !== null) out.push(`Its average position was ${num(c.position, 1)}. ${c.position <= 10 ? "That is on the first page of the results." : `The first page of the results ends at about position 10${c.clicks / c.impressions < 0.01 ? ", so most people do not see these results yet" : ""}.`}`);
    const top = [...g.queries.top].sort((a, b) => b.impressions - a.impressions)[0];
    if (top) out.push(`Among the main searches, the one it was shown for most was “${top.key}”, ${times(top.impressions, "time")}.`);
  }
  if (partly) out.push(`Google has data for this website from ${day(g.available.from)} to ${day(g.available.to)}, so this report covers only a part of ${span(from, to)}.`);
  else if (!p) out.push(`Google's data for this website starts on ${day(g.available.from)}, so there is no complete earlier period to compare with yet.`);
  return out;
}

function Keys({ title, rows, name }: { title: string; rows: Key[]; name: (k: string) => string }) {
  return <div className="min-w-0 break-inside-avoid"><h4 className="mb-2 font-medium">{title}</h4>{!rows.length ? <p className="text-muted">Google gave no details for this period.</p> : <div className="overflow-x-auto rounded-lg border border-line"><table className="table"><thead><tr><th>{title === "Pages" ? "Page" : "Search"}</th><th className="num">Impressions</th><th className="num">Clicks</th><th className="num">Position</th></tr></thead><tbody>{rows.map((r) => <tr key={r.key}><td className="min-w-44 !py-2 [overflow-wrap:anywhere]" dir="auto">{name(r.key)}</td><td className="num !py-2">{num(r.impressions)}</td><td className="num !py-2">{num(r.clicks)}</td><td className="num !py-2">{r.position === null ? "-" : num(r.position, 1)}</td></tr>)}</tbody></table></div>}</div>;
}

function SiteReport({ s, from, to, title }: { s: Range; from: string; to: string; title: string }) {
  const { withSite } = useSite(), q = useApi<Data>(`analytics?site=${s.id}&from=${from}&to=${to}`), m = (k: string) => s.metrics.find((x) => x.source === k);
  const made = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  return <Sheet site={s} title={title} period={span(from, to)} made={made}><Loaded q={q}>{(d) => {
    // Outside the days Google has, the API answers with the nearest day. That day is not part of this report.
    const found = d.search, g = found && found.available.from <= to && found.available.to >= from ? found : null, partly = !!g && (g.period.from !== from || g.period.to !== to);
    const ga = m("ga4"), ads = m("adsense"), top = (l: Key[]) => [...l].sort((a, b) => b.impressions - a.impressions).slice(0, 7);
    type Line = [label: string, now: string, before: string, change: React.ReactNode];
    const rows: Line[] = [];
    if (g) for (const k of ["impressions", "clicks", "ctr", "position"] as Metric[]) { const a = g.current[k], b = g.previous?.[k]; if (a !== null) rows.push([k === "clicks" ? "Clicks from Google" : k === "impressions" ? "Impressions in Google" : METRICS[k].label, METRICS[k].format(a), b == null ? "-" : METRICS[k].format(b), <Change key={k} now={a} before={b} kind={k === "ctr" || k === "position" ? k : "count"} />]); }
    const extra = (c: Comparison | undefined, k: string, label: string, f: (n: number) => string) => { if (c?.current) rows.push([label, f(c.current[k]), c.previous ? f(c.previous[k]) : "-", <Change key={k} now={c.current[k]} before={c.previous?.[k]} kind="count" />]); };
    extra(ga, "sessions", "Visits", num); extra(ga, "keyEvents", "Conversions", num); extra(ads, "earnings", "Estimated AdSense income", (n) => money(n, ads?.currency));
    const off = [[ga, "Google Analytics"], [ads, "AdSense"], [m("gsc"), "Search Console"]].flatMap(([c, n]) => ((c as Comparison)?.state === "not_connected" ? [n as string] : []));
    const early = s.since > to, compared = rows.some((r) => r[2] !== "-"), open = SEVERITIES.filter((x) => s.open[x]);
    return <>
      <Part title="Summary"><div className="max-w-3xl space-y-2 text-[15px] leading-relaxed">{summary(s, g, from, to, partly).map((t) => <p key={t}>{t}</p>)}</div></Part>
      {rows.length > 0 && <Part title="Key results"><div className="overflow-x-auto rounded-lg border border-line"><table className="table"><thead><tr><th>Result</th><th className="num">This period</th>{compared && <><th className="num">Period before</th><th className="num">Change</th></>}</tr></thead><tbody>{rows.map(([l, a, b, c]) => <tr key={l}><td>{l}</td><td className="num text-base font-semibold">{a}</td>{compared && <><td className="num text-muted">{b}</td><td className="num whitespace-nowrap">{c}</td></>}</tr>)}</tbody></table></div>
        {g?.period.prevFrom && <p className="mt-2 text-xs text-faint">Period before: {span(g.period.prevFrom, g.period.prevTo!)}.</p>}</Part>}
      {g && g.daily.length > 1 && <Part title="Google Search per day"><div className="break-inside-avoid"><PerformanceChart s={g} on={["impressions", "clicks"]} by={g.daily.length > 120 ? "week" : "day"} className="h-64" /></div></Part>}
      {g && g.current.impressions > 0 && <Part title="Where the website appeared" note="The searches and pages Google showed most, taken from those with the most clicks."><div className="grid gap-6 xl:grid-cols-2 print:grid-cols-1"><Keys title="Searches" rows={top(g.queries.top)} name={(k) => k} /><Keys title="Pages" rows={top(g.pages.top)} name={pathOf} /></div></Part>}
      <Part title="Work on the website">{early ? <p className="text-muted">RankPilot started looking after this website on {span(s.since, s.since)}, after this period.</p> : <>
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-3">{([["New problems found", s.found], ["Problems fixed", s.fixed], ["Changes and tasks completed", s.done.length]] as const).map(([l, n]) => <div key={l} className="flex justify-between gap-3 border-b border-line pb-2"><dt className="text-muted">{l}</dt><dd className="font-semibold tabular-nums">{num(n)}</dd></div>)}</dl>
        {s.done.length > 0 && <ul className="mt-4 divide-y divide-line">{s.done.map((x, i) => <li key={i} className="flex justify-between gap-4 py-2"><span className="[overflow-wrap:anywhere]">{x.title}</span><span className="shrink-0 text-faint">{day(x.decidedAt.slice(0, 10))}</span></li>)}</ul>}</>}</Part>
      <Part title="Open points and next steps" note={`As of ${made}`}>
        <div className="space-y-4"><div className="flex flex-wrap items-center gap-x-5 gap-y-2"><span className="text-muted">Open website problems</span>{open.length ? open.map((x) => <span key={x} className="flex items-center gap-1.5"><SeverityBadge s={x} /><span className="tabular-nums">{num(s.open[x]!)}</span></span>) : <span>None</span>}</div>
          {s.pending > 0 && <p>{times(s.pending, "prepared change waits", "prepared changes wait")} for your approval. <Link href={`/approvals?site=${s.id}`} className="text-gold print:hidden">Open approvals</Link></p>}
          {s.next.length > 0 && <ol className="list-decimal space-y-3 pl-5 marker:text-faint">{s.next.map((x) => <li key={x.id} className="break-inside-avoid pl-1"><p className="font-medium">{x.title} <span className="font-normal text-faint">({x.impact} impact)</span></p><p className="mt-0.5 max-w-3xl text-muted [overflow-wrap:anywhere]">{x.action}</p></li>)}</ol>}
          {!s.next.length && <p className="text-muted">There are no new recommendations.</p>}</div></Part>
      <footer className="py-5 text-xs leading-relaxed text-faint"><p>Search data comes from Google Search Console and is complete about two to three days after each day. An impression means the website was shown in a search result. The average position covers all searches, and 1 is the top result.</p>{off.length > 0 && <p className="mt-1">Not in this report, because it is not connected: {off.join(", ")}. <Link href={withSite("/system/seo-tools")} className="text-gold print:hidden">Connect</Link></p>}</footer>
    </>;
  }}</Loaded></Sheet>;
}

export function RangeReport({ kind }: { kind: Kind }) {
  const { withSite } = useSite(), [back, setBack] = useState(1), [custom, setCustom] = useState<[string, string]>([iso(shift(-31)), iso(shift(-4))]);
  const [from, to] = kind === "custom" ? custom : periodOf(kind, back), max = kind === "weekly" ? 26 : 12;
  const q = useApi<Range[]>(withSite(`report-range?from=${from}&to=${to}`)), title = `${kind === "weekly" ? "Weekly" : kind === "monthly" ? "Monthly" : "Performance"} ${kind === "custom" ? "report" : "performance report"}`;
  const arrow = "grid size-9 place-items-center rounded-lg border border-line text-muted hover:bg-raised hover:text-text disabled:opacity-40";
  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
      {kind === "custom" ? <div className="flex flex-wrap gap-3"><Field label="From"><input className="input" type="date" value={from} max={to} onChange={(e) => e.target.value && setCustom([e.target.value, to])} /></Field><Field label="To"><input className="input" type="date" value={to} min={from} max={iso(new Date())} onChange={(e) => e.target.value && setCustom([from, e.target.value])} /></Field></div>
        : <div className="flex items-center gap-2"><button type="button" aria-label={`Earlier ${kind === "weekly" ? "week" : "month"}`} className={arrow} disabled={back >= max} onClick={() => setBack(back + 1)}><ChevronLeft size={16} /></button><select aria-label="Period" className="input !w-auto" value={back} onChange={(e) => setBack(Number(e.target.value))}>{Array.from({ length: max }, (_, i) => { const [a, b] = periodOf(kind, i + 1); return <option key={i} value={i + 1}>{kind === "monthly" ? month(a) : span(a, b)}</option>; })}</select><button type="button" aria-label={`Later ${kind === "weekly" ? "week" : "month"}`} className={arrow} disabled={back === 1} onClick={() => setBack(back - 1)}><ChevronRight size={16} /></button></div>}
      <Button onClick={() => print()}><Printer size={14} />Print or save as PDF</Button>
    </div>
    {q.error && !q.data ? <ErrorNote>{q.error.message}</ErrorNote> : <Loaded q={q}>{(l) => !l.length ? <Card><Empty title="No websites yet" /></Card> : <div className="space-y-6">{l.map((s) => <SiteReport key={s.id} s={s} from={from} to={to} title={title} />)}</div>}</Loaded>}
  </div>;
}
