"use client";
import Link from "next/link";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { country } from "@/countries";
import { day, num, useApi, useSite } from "@/lib";
import { axisDate, ByPicker, PeriodPicker, span, usePeriod, type By } from "@/period";
import { Bars, chartRows, Delta, DropNote, METRICS, PerformanceTable, shares, type Data, type Metric, type Search, type Split } from "@/search";
import { Card, cx, Empty, ErrorNote, Loaded } from "@/ui";

interface Found { key: string; clicks: number; impressions: number; position: number }
interface Count { label: string; value: number }
interface Rank { from: string; to: string; bands: number[] }
interface Overview {
  site: { pages: number; depth: Count[]; checked: number; content: Count[]; issues: (Count & { type: string })[] };
  search: null | { days: number; ranks: Rank[]; keywords: number; pageOne: number; near: number; chances: Found[]; queries: Found[]; pages: Found[] };
}
const BANDS = ["Top 3", "4 to 10", "11 to 20", "21 to 50", "Below 50"];
const TICK = { fill: "var(--color-faint)", fontSize: 11 }, AXIS = { stroke: "var(--color-line)" };
const Tip = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="rounded-lg border border-line bg-raised px-3 py-2 text-xs shadow-xl"><p className="mb-1 text-muted">{title}</p>{children}</div>;
const More = ({ href, children = "View all" }: { href: string; children?: React.ReactNode }) => { const { withSite } = useSite(); return <Link href={withSite(href)} className="whitespace-nowrap text-xs text-gold">{children}</Link>; };
const none = <Empty title="No data in this period" />;
const compact = (n: number) => (n >= 10_000 ? n.toLocaleString("en-US", { notation: "compact" }) : num(n));

/** One number with its own chart and its own scale, so that nothing is compared that cannot be compared. */
function MetricCard({ m, s, by }: { m: Metric; s: Search; by: By }) {
  const rows = chartRows(s, by), v = s.current[m], M = METRICS[m], low = m === "position";
  // Weeks and months start before the drop, so the line stands at the group it belongs to.
  const drop = s.drop && s.drop.date >= s.period.from ? rows.filter((r) => r.date <= s.drop!.date).at(-1)?.date : null;
  return <section className="min-w-0 rounded-xl border border-line bg-card">
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-4 pt-4"><div><h2 className="text-muted">{M.label}</h2><p className={cx("mt-1 text-3xl font-semibold", v === null && "text-faint")}>{v === null ? "No data" : M.format(v)}</p></div><p className="pb-1 text-xs text-faint">{s.previous ? <Delta metric={m} now={v} before={s.previous[m]} /> : M.help}</p></div>
    <div className="mt-3 h-44 pr-2" role="img" aria-label={`${M.label} per ${by}, ${span(s.period.from, s.period.to)}. The same values are in the table below.`}><ResponsiveContainer><AreaChart data={rows} margin={{ left: 0, right: 20, top: 18, bottom: 4 }}>
      <CartesianGrid vertical={false} stroke="var(--color-line)" />
      <XAxis dataKey="date" tickFormatter={axisDate(by, s.daily.length > 200)} tick={TICK} tickLine={false} axisLine={AXIS} minTickGap={40} />
      <YAxis reversed={low} domain={low ? [1, "auto"] : [0, "auto"]} allowDecimals={m === "ctr"} tickCount={4} tickFormatter={(n: number) => (m === "ctr" ? M.format(n) : low && n < 1 ? "" : compact(n))} tick={TICK} tickLine={false} axisLine={false} width={52} />
      <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--color-faint)" }} content={({ active, payload }) => { const r = active && (payload?.[0]?.payload as (typeof rows)[number] | undefined); return r ? <Tip title={r.label}><p className="flex items-center gap-2"><span aria-hidden className="h-0.5 w-3" style={{ background: `var(--color-${m})` }} />{M.label}<b className="ml-auto pl-3 font-semibold tabular-nums">{r[m] == null ? "None" : M.format(r[m]!)}</b></p></Tip> : null; }} />
      <Area isAnimationActive={false} type="linear" dataKey={m} connectNulls stroke={`var(--color-${m})`} strokeWidth={2} strokeLinejoin="round" fill={`var(--color-${m})`} fillOpacity={low ? 0 : 0.1} dot={rows.length === 1} activeDot={{ r: 4, stroke: "var(--color-card)", strokeWidth: 2 }} />
      {drop && <ReferenceLine x={drop} stroke="var(--color-muted)" strokeWidth={1.5} strokeDasharray="6 4" label={{ value: `Drop, ${day(s.drop!.date)}`, position: "insideTopRight", offset: 6, dy: -16, fill: "var(--color-muted)", fontSize: 11 }} />}
    </AreaChart></ResponsiveContainer></div>
  </section>;
}

/** A part of a column: a small gap below the next part, and round corners only at the top of the whole column. */
function Part({ x = 0, y = 0, width = 0, height = 0, fill, payload, i }: { x?: number; y?: number; width?: number; height?: number; fill?: string; payload?: Rank; i: number }) {
  if (height <= 0) return null;
  const last = !payload?.bands.slice(i + 1).some(Boolean), h = last || height < 4 ? height : height - 2, top = y + height - h, r = last ? Math.min(4, width / 2, h) : 0;
  return <path fill={fill} d={`M${x} ${top + h}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + width - r}Q${x + width} ${top} ${x + width} ${top + r}V${top + h}Z`} />;
}
function Rankings({ s }: { s: NonNullable<Overview["search"]> }) {
  const Swatch = ({ i }: { i: number }) => <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ background: `var(--color-rank-${i + 1})` }} />, sum = (r: Rank) => r.bands.reduce((a, b) => a + b, 0), unit = s.days === 1 ? "day" : "week";
  return <Card title={`Keywords in Google, per ${unit}`} action={<More href="/rankings">Rankings</More>} className="flex flex-col xl:col-span-2">
    <dl className="grid grid-cols-3 border-b border-line">{([["Keywords you appear for", s.keywords], ["On page one", s.pageOne], ["Close to page one", s.near]] as const).map(([l, n]) => <div key={l} className="px-4 py-3"><dt className="text-xs text-muted">{l}</dt><dd className="mt-0.5 text-xl font-semibold">{num(n)}</dd></div>)}</dl>
    {!s.ranks.some(sum) ? none : <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pt-3 text-xs text-muted"><span>Average position:</span>{BANDS.map((b, i) => <span key={b} className="flex items-center gap-1.5"><Swatch i={i} />{b}</span>)}</div>
      <div className="h-72 pr-2 pt-3 xl:h-auto xl:min-h-72 xl:flex-1" role="img" aria-label={`Number of keywords in Google per ${unit}, by average position. The same values are in the table below.`}><ResponsiveContainer><BarChart data={s.ranks} margin={{ left: 0, right: 12, top: 4, bottom: 4 }} barCategoryGap="20%">
        <CartesianGrid vertical={false} stroke="var(--color-line)" />
        <XAxis dataKey="from" tickFormatter={(d: string) => day(d)} tick={TICK} tickLine={false} axisLine={AXIS} minTickGap={24} />
        <YAxis allowDecimals={false} tickFormatter={compact} tick={TICK} tickLine={false} axisLine={false} width={52} />
        <Tooltip isAnimationActive={false} cursor={{ fill: "var(--color-raised)" }} content={({ active, payload }) => { const r = active && (payload?.[0]?.payload as Rank | undefined); return r ? <Tip title={span(r.from, r.to)}>{BANDS.map((b, i) => <p key={b} className="flex items-center gap-2 py-0.5"><Swatch i={i} />{b}<b className="ml-auto pl-6 font-semibold tabular-nums">{num(r.bands[i])}</b></p>)}<p className="mt-1 flex border-t border-line pt-1">All<b className="ml-auto font-semibold tabular-nums">{num(sum(r))}</b></p></Tip> : null; }} />
        {BANDS.map((b, i) => <Bar key={b} name={b} dataKey={(r: Rank) => r.bands[i]} stackId="all" fill={`var(--color-rank-${i + 1})`} maxBarSize={24} isAnimationActive={false} shape={(p: object) => <Part {...p} i={i} />} />)}
      </BarChart></ResponsiveContainer></div>
      <details className="border-t border-line px-4 py-2 text-xs text-muted"><summary className="cursor-pointer">Show as table</summary><div className="mt-2 max-h-56 overflow-auto"><table className="w-full"><thead><tr><th className="py-1 text-left font-medium">{unit === "day" ? "Day" : "Week"}</th>{BANDS.map((b) => <th key={b} className="num whitespace-nowrap pl-3 font-medium">{b}</th>)}</tr></thead><tbody>{[...s.ranks].reverse().map((r) => <tr key={r.from}><td className="whitespace-nowrap py-1">{span(r.from, r.to)}</td>{r.bands.map((n, i) => <td key={i} className="num">{num(n)}</td>)}</tr>)}</tbody></table></div></details>
    </>}
  </Card>;
}

function Columns({ rows, unit, note }: { rows: Count[]; unit: string; note: string }) {
  return <div className="p-4"><div className="h-52" role="img" aria-label={rows.map((r) => `${r.label}: ${r.value} ${unit}`).join(", ")}><ResponsiveContainer><BarChart data={rows} margin={{ left: 0, right: 0, top: 20, bottom: 0 }}>
    <XAxis dataKey="label" interval={0} tick={TICK} tickLine={false} axisLine={AXIS} />
    <YAxis hide domain={[0, "auto"]} />
    <Tooltip isAnimationActive={false} cursor={{ fill: "var(--color-raised)" }} content={({ active, payload }) => { const r = active && (payload?.[0]?.payload as Count | undefined); return r ? <Tip title={r.label}><b className="font-semibold">{num(r.value)}</b> {unit}</Tip> : null; }} />
    <Bar dataKey="value" fill="var(--color-series)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}><LabelList dataKey="value" position="top" fill="var(--color-text)" fontSize={12} fontWeight={600} /></Bar>
  </BarChart></ResponsiveContainer></div><p className="mt-3 text-xs text-faint">{note}</p></div>;
}

const found = (rows: Found[], label: (k: string) => string) => rows.map((r) => ({ label: label(r.key), value: r.impressions, extra: `position ${num(r.position, 1)}` }));
export function SeoOverview() {
  const { site, withSite } = useSite(), { period, setPeriod, by, setBy, query } = usePeriod(90), keep = { keepPreviousData: true };
  const q = useApi<Data>(withSite(`analytics?${query}`), keep), o = useApi<Overview>(withSite(`seo-overview?${query}`), keep);
  const countries = useApi<Split>(withSite(`analytics/country?${query}`), keep), devices = useApi<Split>(withSite(`analytics/device?${query}`), keep);
  const page = (k: string) => { try { const u = new URL(k); return u.pathname + (site ? "" : ` · ${u.hostname.replace(/^www\./, "")}`); } catch { return k; } };
  const split = (x: typeof countries, label: (k: string) => string, note: string) => <Loaded q={x}>{(d) => d.error ? <div className="p-4"><ErrorNote>{d.error}</ErrorNote></div> : d.rows.length ? <Bars rows={shares(d.rows, label)} note={note} /> : none}</Loaded>;
  const problems = (list: Overview["site"]["issues"]) => <Card title="Open problems" className="flex-1" action={<More href="/audits" />}>{list.length ? <Bars rows={list.slice(0, 4)} note={`Places on your website with this problem${list.length > 4 ? `. Top 4 of ${list.length} kinds` : ""}`} /> : <Empty title="No open problems" />}</Card>;
  return <Loaded q={q}>{({ search: s }) => <div className="space-y-6">
    {!s ? <Card><Empty title="No search data yet">Connect Google Search Console to see your clicks, keywords and rankings here.<br /><Link href="/system/seo-tools?tool=search-console" className="mt-4 inline-block rounded-lg bg-accent px-4 py-2 font-medium text-black">Connect Google</Link></Empty></Card> : <>
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-muted">Google Search, {span(s.period.from, s.period.to)}{s.period.prevFrom && `, compared with ${span(s.period.prevFrom, s.period.prevTo!)}`}</p><div className="flex flex-wrap gap-2 print:hidden"><PeriodPicker value={period} onChange={setPeriod} available={s.available} /><ByPicker value={by} onChange={setBy} /></div></div>
      <DropNote s={s} />
      <div><div className="grid gap-4 lg:grid-cols-2">{(["clicks", "impressions", "ctr", "position"] as const).map((m) => <MetricCard key={m} m={m} s={s} by={by} />)}</div><div className="mt-4 rounded-xl border border-line bg-card [&>details]:border-0"><PerformanceTable s={s} by={by} /></div></div>
    </>}
    <Loaded q={o}>{(d) => <>
      {s && d.search && <>
        <div className="grid gap-6 xl:grid-cols-3"><Rankings s={d.search} /><Card title="Countries" action={<More href="/analytics">Analytics</More>}>{split(countries, country, "Impressions, the 7 biggest countries")}</Card></div>
        <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
          <Card title="Most seen keywords" action={<More href="/keywords/research">Keywords</More>}>{d.search.queries.length ? <Bars rows={found(d.search.queries, (k) => k)} note="Impressions and average position" /> : none}</Card>
          <Card title="Most seen pages" action={<More href="/analytics">Analytics</More>}>{d.search.pages.length ? <Bars rows={found(d.search.pages, page)} note="Impressions and average position" /> : none}</Card>
          <div className="flex flex-col gap-6 lg:max-xl:col-span-2"><Card title="Devices">{split(devices, (k) => k[0] + k.slice(1).toLowerCase(), "Impressions")}</Card>{problems(d.site.issues)}</div>
        </div>
        <Card title="Best chances to reach page one" action={<More href="/keywords/opportunities" />}>{!d.search.chances.length ? <Empty title="None in this period">Keywords at positions 8 to 20 with at least 20 impressions appear here.</Empty> : <><div className="overflow-x-auto"><table className="table"><thead><tr><th>Keyword</th><th className="num">Position</th><th className="num">Impressions</th><th className="num">Clicks</th></tr></thead><tbody>{d.search.chances.map((k) => <tr key={k.key}><td className="min-w-52 font-medium [overflow-wrap:anywhere]" dir="auto">{k.key}</td><td className="num">{num(k.position, 1)}</td><td className="num">{num(k.impressions)}</td><td className="num">{num(k.clicks)}</td></tr>)}</tbody></table></div>{s.drop && s.drop.date > s.period.from && <p className="border-t border-line px-4 py-3 text-xs text-faint">These are averages for the whole period, and include the days before the drop on {day(s.drop.date)}. Today&apos;s positions can be lower.</p>}</>}</Card>
      </>}
      <div><h2 className="mb-3 text-base font-semibold">Your website today</h2><div className="grid gap-6 lg:grid-cols-2">
        {!d.search && <div className="lg:col-span-2">{problems(d.site.issues)}</div>}
        <Card title="Content quality" action={<More href="/structure">Pages</More>}>{d.site.content.length ? <Columns rows={d.site.content} unit="pages" note={`Pages by score out of 100. ${num(d.site.checked)} pages checked so far, and 20 more are read every day. Below 65 is weak.`} /> : <Empty title="No scores yet">RankPilot reads 20 pages a day and scores each one.</Empty>}</Card>
        <Card title="Clicks from the home page" action={<More href="/structure">Site tree</More>}>{d.site.depth.length ? <Columns rows={d.site.depth} unit="pages" note="Pages by the number of clicks needed to reach them. Up to 3 is good for Google and visitors." /> : <Empty title="Not measured yet">This comes with the next crawl.</Empty>}</Card>
      </div></div>
    </>}</Loaded>
  </div>}</Loaded>;
}
