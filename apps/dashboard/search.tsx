"use client";
import { AlertTriangle, ArrowDown, ArrowUp, Check } from "lucide-react";
import { useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { day, num, type Comparison } from "@/lib";
import { axisDate, groupDays, span, type By } from "@/period";
import { cx } from "@/ui";

export interface Totals { clicks: number; impressions: number; ctr: number | null; position: number | null }
export interface Day { date: string; clicks: number; impressions: number; position: number | null }
export interface Key { key: string; clicks: number; impressions: number; position: number | null; prevClicks: number; prevImpressions: number; prevPosition: number | null }
export interface Lists { top: Key[]; losses: Key[]; gains: Key[] }
export interface Data {
  issues: number; others: Record<"ga4" | "adsense", Comparison[]>;
  search: null | Search;
}
export interface Search { period: { from: string; to: string; prevFrom: string | null; prevTo: string | null }; available: { from: string; to: string }; websites: number; current: Totals; previous: Totals | null; daily: (Day & { previous: Day | null })[]; queries: Lists; pages: Lists; positions: { label: string; current: number; previous: number | null }[]; drop: { date: string; before: number; after: number } | null };
export interface Split { rows: { key: string; clicks: number; impressions: number }[]; error: string | null }
export type Metric = "clicks" | "impressions" | "ctr" | "position";

export const pct = (n: number) => `${num(n * 100, 1)}%`;
export const METRICS: Record<Metric, { label: string; help: string; format: (n: number) => string }> = {
  clicks: { label: "Clicks", help: "Visits from Google Search", format: (n) => num(n) },
  impressions: { label: "Impressions", help: "Times you appeared in Google", format: (n) => num(n) },
  ctr: { label: "Click rate", help: "Clicks out of impressions", format: pct },
  position: { label: "Average position", help: "1 is the top result", format: (n) => num(n, 1) },
};
export const valueOf = (m: Metric, d: Day | null) => (!d ? null : m === "ctr" ? (d.impressions ? d.clicks / d.impressions : null) : d[m]);

/** `plain` is for coloured boxes, where green and red text cannot be read. */
export function Delta({ metric, now, before, plain }: { plain?: boolean; metric: Metric; now: number | null; before: number | null }) {
  if (now === null || before === null) return <span className={plain ? "" : "text-faint"}>No earlier data to compare</span>;
  // A lower position number is better, and rates and positions are compared by difference.
  const diff = now - before, better = metric === "position" ? diff < 0 : diff > 0;
  const text = metric === "position" ? num(Math.abs(diff), 1) : metric === "ctr" ? `${num(Math.abs(diff) * 100, 1)} points` : before ? `${num((Math.abs(diff) / before) * 100, Math.abs(diff) / before < 0.1 ? 1 : 0)}%` : num(Math.abs(diff));
  // Differences that would be shown as 0 are not a change.
  if (Math.abs(diff) < (metric === "ctr" ? 0.0005 : metric === "position" ? 0.05 : 1)) return <span className={plain ? "" : "text-faint"}>No change</span>;
  const Icon = diff > 0 ? ArrowUp : ArrowDown;
  return <span className={cx("flex flex-wrap items-center gap-x-1", !plain && "text-faint")}><span className={cx("flex items-center gap-0.5 font-medium", !plain && (better ? "text-good" : "text-bad"))}><Icon size={12} />{text}<span className="sr-only">{better ? " better" : " worse"}</span></span>from {METRICS[metric].format(before)}</span>;
}

const ORDER = Object.keys(METRICS) as Metric[];
/** Which numbers are on the chart. At least one always stays on. */
export function useMetrics(start: Metric[] = ["clicks", "impressions"]) {
  const [on, setOn] = useState<Metric[]>(start);
  return { on, toggle: (m: Metric) => setOn((was) => (was.includes(m) ? (was.length > 1 ? was.filter((x) => x !== m) : was) : ORDER.filter((x) => x === m || was.includes(x)))) };
}

/** Coloured boxes like the ones in Search Console. A click adds or removes that line. */
export function MetricBoxes({ s, metrics, className }: { s: Pick<Search, "current" | "previous">; metrics: ReturnType<typeof useMetrics>; className?: string }) {
  return ORDER.map((k) => { const on = metrics.on.includes(k), v = s.current[k]; return <button key={k} type="button" aria-pressed={on} title={`${METRICS[k].help}. Click to ${on ? "hide" : "show"} it on the chart`} onClick={() => metrics.toggle(k)} style={on ? { background: `var(--color-${k}-box)` } : undefined} className={cx("p-4 text-left transition-colors", on ? "text-white" : "hover:bg-raised/50", className)}>
    <span className={cx("flex items-center gap-2 text-xs", !on && "text-muted")}><span aria-hidden className={cx("grid size-4 shrink-0 place-items-center rounded border", on ? "border-white" : "border-faint")}>{on && <Check size={12} strokeWidth={3} />}</span>{METRICS[k].label}</span>
    <span className={cx("mt-1.5 block text-2xl font-semibold", v === null && !on && "text-faint")}>{v === null ? "No data" : METRICS[k].format(v)}</span>
    <span className="mt-1 block text-xs"><Delta plain={on} metric={k} now={v} before={s.previous?.[k] ?? null} /></span>
  </button>; });
}

interface Row extends Partial<Record<Metric | `${Metric}Before`, number | null>> { date: string; label: string; prevLabel: string | null }
export function chartRows(s: Pick<Search, "daily">, by: By): Row[] {
  const groups = groupDays(s.daily, by), first = new Map(s.daily.flatMap((d) => (d.previous ? [[d.previous.date, d.date] as const] : [])));
  // Earlier days join the group of the day they are compared with.
  const earlier = groupDays(s.daily.flatMap((d) => (d.previous ? [d.previous] : [])), by, (d) => first.get(d.date)!);
  return groups.map((d, i) => { const p = earlier[i] ?? null; return { date: d.date, label: span(d.date, d.to), prevLabel: p && span(p.date, p.to), ...Object.fromEntries(ORDER.flatMap((m) => [[m, valueOf(m, d)], [`${m}Before`, valueOf(m, p)]])) }; });
}

const Mark = ({ m, dashed }: { m: Metric; dashed?: boolean }) => <svg width="16" height="4" aria-hidden className="shrink-0"><path d="M0 2h16" stroke={`var(--color-${m})`} strokeWidth="2" strokeDasharray={dashed ? "4 3" : undefined} /></svg>;
/** The Search Console chart: every number has its own scale, so only the shapes can be compared. With one or two lines the scales are shown at the sides. */
export function PerformanceChart({ s, on, by, className, compared = false, areas = [], marks = [] }: { s: Pick<Search, "daily" | "period" | "previous">; on: Metric[]; by: By; className: string; compared?: boolean; /** Coloured spans of days. */ areas?: { from: string; to: string; color: string }[]; /** Days with something to point at, and what it was. */ marks?: { date: string; text: string[] }[] }) {
  const [compare, setCompare] = useState(compared);
  const data = chartRows(s, by), both = compare && !!s.previous;
  const side = (m: Metric) => (on.length > 2 ? null : on[0] === m ? "left" : on[1] === m ? "right" : null);
  const show = (m: Metric, n?: number | null) => (n == null ? "None" : METRICS[m].format(n));
  const line = { isAnimationActive: false, type: "linear", strokeWidth: 2, connectNulls: true, activeDot: { r: 4, stroke: "var(--color-card)", strokeWidth: 2 }, dot: data.length === 1 } as const;
  return <div>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-muted">
      <span>{span(s.period.from, s.period.to)}, per {by}</span>
      {s.previous && <label className={cx("flex cursor-pointer items-center gap-2", !compare && "print:hidden")}><input type="checkbox" className="size-4 accent-gold" checked={compare} onChange={(e) => setCompare(e.target.checked)} />Compare with {span(s.period.prevFrom!, s.period.prevTo!)} (dashed)</label>}
    </div>
    <div className="flex justify-between text-xs text-muted">{on.length <= 2 ? on.map((m) => <span key={m} className="flex items-center gap-1.5"><Mark m={m} />{METRICS[m].label}</span>) : <span className="flex flex-wrap gap-x-4 gap-y-1">{on.map((m) => <span key={m} className="flex items-center gap-1.5"><Mark m={m} />{METRICS[m].label}</span>)}</span>}</div>
    <div className={cx("mt-1", className)} role="img" aria-label={`${on.map((m) => METRICS[m].label).join(", ")} per ${by}, ${span(s.period.from, s.period.to)}`}><ResponsiveContainer><LineChart data={data} margin={{ left: on.length > 2 ? 12 : 0, right: on.length === 2 ? 0 : 16, top: 8 }}>
      {areas.map((a) => <ReferenceArea key={a.from} yAxisId={on[0]} x1={a.from} x2={a.to} fill={a.color} fillOpacity={0.14} ifOverflow="hidden" />)}
      <CartesianGrid vertical={false} stroke="var(--color-line)" yAxisId={on[0]} />
      <XAxis dataKey="date" tickFormatter={axisDate(by, s.daily.length > 200)} tick={{ fill: "var(--color-faint)", fontSize: 11 }} tickLine={false} axisLine={{ stroke: "var(--color-line)" }} minTickGap={48} />
      {on.map((m) => <YAxis key={m} yAxisId={m} hide={!side(m)} orientation={side(m) ?? "left"} reversed={m === "position"} domain={m === "position" ? [1, "auto"] : [0, "auto"]} allowDecimals={m === "ctr"} tickFormatter={(n: number) => (m === "position" ? num(n) : METRICS[m].format(n))} tick={{ fill: "var(--color-faint)", fontSize: 11 }} tickLine={false} axisLine={false} width={52} />)}
      <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--color-faint)" }} content={({ active, payload }) => { const r = active && (payload?.[0]?.payload as Row | undefined); return r ? <div className="rounded-lg border border-line bg-raised px-3 py-2 text-xs shadow-xl"><p className="mb-1.5 text-muted">{r.label}</p>{on.map((m) => <p key={m} className="flex items-center gap-2 py-0.5"><Mark m={m} /><span className="flex-1 pr-4">{METRICS[m].label}</span><b className="font-semibold tabular-nums">{show(m, r[m])}</b></p>)}{both && r.prevLabel && <><p className="mb-1 mt-2 text-muted">{r.prevLabel}</p>{on.map((m) => <p key={m} className="flex items-center gap-2 py-0.5 text-muted"><Mark m={m} dashed /><span className="flex-1 pr-4">{METRICS[m].label}</span><span className="tabular-nums">{show(m, r[`${m}Before`])}</span></p>)}</>}{marks.find((x) => x.date === r.date)?.text.slice(0, 4).map((x) => <p key={x} className="mt-1.5 max-w-64">Live: {x}</p>)}</div> : null; }} />
      {both && on.map((m) => <Line key={`${m}Before`} {...line} yAxisId={m} dataKey={`${m}Before`} stroke={`var(--color-${m})`} strokeOpacity={0.7} strokeDasharray="4 3" />)}
      {marks.map((x) => <ReferenceLine key={x.date} yAxisId={on[0]} x={x.date} stroke="var(--color-muted)" strokeDasharray="6 4" />)}
      {on.map((m) => <Line key={m} {...line} yAxisId={m} dataKey={m} stroke={`var(--color-${m})`} />)}
    </LineChart></ResponsiveContainer></div>
  </div>;
}

export function PerformanceTable({ s, by }: { s: Search; by: By }) {
  return <details className="border-t border-line px-4 py-2 text-xs text-muted"><summary className="cursor-pointer">Show as table</summary><div className="mt-2 max-h-56 overflow-auto"><table className="w-full"><thead><tr><th className="py-1 text-left font-medium">{by === "day" ? "Day" : by === "week" ? "Week" : "Month"}</th>{ORDER.map((m) => <th key={m} className="num font-medium">{METRICS[m].label}</th>)}</tr></thead><tbody>{chartRows(s, by).reverse().map((r) => <tr key={r.date}><td className="py-1">{r.label}</td>{ORDER.map((m) => <td key={m} className="num">{r[m] == null ? "None" : METRICS[m].format(r[m]!)}</td>)}</tr>)}</tbody></table></div></details>;
}

export function Bars({ rows, note }: { rows: { label: string; value: number; extra?: string }[]; note?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return <div className="space-y-3 p-4">{rows.map((r) => <div key={r.label}><div className="mb-1 flex justify-between gap-3"><span className="min-w-0 truncate">{r.label}</span><span className="whitespace-nowrap tabular-nums"><b className="font-semibold">{num(r.value)}</b>{r.extra && <span className="ml-2 text-xs text-faint">{r.extra}</span>}</span></div><div className="h-2 rounded-r bg-raised"><div className="h-2 rounded-r bg-series" style={{ width: `${(r.value / max) * 100}%` }} /></div></div>)}{note && <p className="text-xs text-faint">{note}</p>}</div>;
}

export const shares = (rows: Split["rows"], label: (k: string) => string, top = 7) => { const all = rows.reduce((a, r) => a + r.impressions, 0); return rows.slice(0, top).map((r) => ({ label: label(r.key), value: r.impressions, extra: `${all ? num((r.impressions / all) * 100) : 0}% · ${num(r.clicks)} click${r.clicks === 1 ? "" : "s"}` })); };

export function DropNote({ s }: { s: Search }) {
  return s.drop && <section role="alert" className="flex gap-3 rounded-xl border border-bad/40 bg-bad/10 p-4"><AlertTriangle size={20} className="mt-0.5 shrink-0 text-bad" /><div><h2 className="font-medium">Google traffic dropped on {day(s.drop.date)} and has not recovered</h2><p className="mt-1 text-muted">Impressions went from about {num(s.drop.before)} a day to {num(s.drop.after)} a day. In <a className="text-gold" href="https://search.google.com/search-console" target="_blank" rel="noreferrer">Search Console</a>, check Manual actions, Security issues, Removals and Pages.</p></div></section>;
}
