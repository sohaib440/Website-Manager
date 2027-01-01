"use client";
import Link from "next/link";
import { useState } from "react";
import { Download } from "lucide-react";
import { Bars, DropNote, MetricBoxes, PerformanceChart, PerformanceTable, shares, useMetrics, type Data, type Lists, type Split } from "@/search";
import { country } from "@/countries";
import { SearchPlaces } from "@/google-index";
import { day, money, num, pathOf, useApi, useSite, type Comparison, type Site } from "@/lib";
import { ByPicker, PeriodPicker, span, usePeriod } from "@/period";
import { Button, Card, cx, Empty, ErrorNote, Loaded, PageHeader, Tabs } from "@/ui";

function KeyTable({ s }: { s: NonNullable<Data["search"]> }) {
  const [kind, setKind] = useState<"queries" | "pages">("queries");
  const [chosen, setList] = useState<keyof Lists>("top");
  const list = s.previous ? chosen : "top"; // losses and gains need an earlier period
  const rows = s[kind][list];
  return <Card title={kind === "queries" ? "Keywords" : "Pages"} className="xl:col-span-2" action={<div className="flex gap-1">{([["queries", "Keywords"], ["pages", "Pages"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={cx("rounded-md px-2 py-1 text-xs font-medium", kind === k ? "bg-raised" : "text-muted hover:text-text")}>{l}</button>)}</div>}>
    <div className="px-4 pt-3">{s.previous && <Tabs value={list} onChange={setList} items={[["top", "Most clicks"], ["losses", "Biggest losses"], ["gains", "Biggest gains"]]} />}</div>
    {!rows.length ? <Empty title={list === "gains" ? "Nothing gained in this period" : list === "losses" ? "Nothing lost in this period" : "No data in this period"} /> : <div className="overflow-x-auto"><table className="table"><thead><tr><th>{kind === "queries" ? "Keyword" : "Page"}</th><th className="num">Clicks</th><th className="num">Impressions</th>{s.previous && <th className="num">Before</th>}<th className="num">Position</th></tr></thead><tbody>{rows.map((r) => <tr key={r.key}><td className="min-w-48 max-w-md [overflow-wrap:anywhere]">{kind === "pages" ? <a className="hover:text-gold" href={r.key} target="_blank" rel="noreferrer">{pathOf(r.key)}</a> : r.key}</td><td className="num">{num(r.clicks)}</td><td className="num">{num(r.impressions)}</td>{s.previous && <td className="num text-muted">{num(r.prevImpressions)}</td>}<td className="num whitespace-nowrap">{r.position === null ? <span className="text-faint">Not shown</span> : num(r.position, 1)}</td></tr>)}</tbody></table></div>}
    {(s.previous || kind === "queries") && <p className="border-t border-line px-4 py-2 text-xs text-faint">{s.previous && "\"Before\" is impressions in the period before. "}{kind === "queries" && "Google hides rare searches, so keywords add up to less than the totals."}</p>}
  </Card>;
}

function Source({ title, name, list, fields, href }: { title: string; name: string; list: Comparison[]; href: string; fields: [string, string, ((n: number, c?: string) => string)?][] }) {
  const on = list.filter((c) => c.state !== "not_connected"), ready = on.filter((c) => c.current), error = on.find((c) => c.error)?.error;
  const groups = [...new Set(ready.map((c) => c.currency))];
  return <Card title={title} action={on.length > 0 && <Link href={href} className="text-xs text-gold">Details</Link>}>
    {error && <div className="p-4 pb-0"><ErrorNote>{error}</ErrorNote></div>}
    {!ready.length ? <Empty title={on.length ? "Waiting for the first data" : `${name} is not connected`}>{!on.length && <Link href={`/system/seo-tools?tool=${name === "AdSense" ? "adsense" : "analytics"}`} className="text-gold">Connect it</Link>}</Empty> : groups.map((g) => { const l = ready.filter((c) => c.currency === g), fair = l.every((c) => c.previous); return <dl key={g ?? ""} className="grid grid-cols-3 gap-4 p-4">{fields.map(([k, label, f = (n: number) => num(n)]) => { const now = l.reduce((a, c) => a + (c.current![k] ?? 0), 0), was = fair ? l.reduce((a, c) => a + (c.previous![k] ?? 0), 0) : null; return <div key={k}><dt className="text-xs text-muted">{label}</dt><dd className="mt-1 text-lg font-semibold">{f(now, g)}</dd>{was !== null && <dd className="text-xs text-faint">{f(was, g)} before</dd>}</div>; })}</dl>; })}
  </Card>;
}

interface BingSite { websiteId: string; website: { name: string }; createdAt: string; data: { from: string | null; through: string | null; clicks: number; impressions: number; queries: { key: string; clicks: number; impressions: number; position: number | null }[]; links: { url: string; count: number }[] } }
/** Bing has its own dates, so it does not follow the period chosen above. */
function Bing() {
  const { withSite } = useSite(), q = useApi<{ connected: boolean; sites: BingSite[] }>(withSite("bing"));
  return <Loaded q={q}>{(b) => !b.connected || !b.sites.length ? <Card title="Bing search"><Empty title={b.connected ? "Waiting for the first data" : "Bing Webmaster Tools is not connected"}>{b.connected ? "If this stays empty, add your website in Bing Webmaster Tools." : <Link href="/system/seo-tools?tool=bing" className="text-gold">Connect it</Link>}</Empty></Card> : <>{b.sites.map((s) => <Card key={s.websiteId} title={b.sites.length > 1 ? `Bing search: ${s.website.name}` : "Bing search"} action={<span className="text-xs text-faint">{s.data.from && s.data.through ? span(s.data.from, s.data.through) : "No visitors yet"}</span>}>
    <dl className="grid grid-cols-3 gap-4 p-4">{([["Clicks", s.data.clicks], ["Impressions", s.data.impressions], ["Links from other websites", s.data.links.reduce((a, l) => a + l.count, 0)]] as const).map(([l, n]) => <div key={l}><dt className="text-xs text-muted">{l}</dt><dd className="mt-1 text-lg font-semibold">{num(n)}</dd></div>)}</dl>
    {s.data.queries.length > 0 && <div className="overflow-x-auto border-t border-line"><table className="table"><thead><tr><th>Search in Bing</th><th className="num">Clicks</th><th className="num">Impressions</th><th className="num">Position</th></tr></thead><tbody>{s.data.queries.slice(0, 10).map((r) => <tr key={r.key}><td className="[overflow-wrap:anywhere]">{r.key}</td><td className="num">{num(r.clicks)}</td><td className="num">{num(r.impressions)}</td><td className="num">{r.position === null ? "-" : num(r.position, 1)}</td></tr>)}</tbody></table></div>}
  </Card>)}</>}</Loaded>;
}

function download(s: NonNullable<Data["search"]>) {
  const text = ["Date,Clicks,Impressions,Click rate,Average position", ...s.daily.map((d) => [d.date, d.clicks, d.impressions, d.impressions ? (d.clicks / d.impressions).toFixed(4) : "", d.position?.toFixed(1) ?? ""].join(","))].join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  Object.assign(document.createElement("a"), { href: url, download: `analytics-${s.period.from}-to-${s.period.to}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Analytics() {
  const { site, withSite } = useSite();
  const { period, setPeriod, by, setBy, query } = usePeriod();
  const metrics = useMetrics();
  const keep = { keepPreviousData: true };
  const q = useApi<Data>(withSite(`analytics?${query}`), keep);
  const countries = useApi<Split>(withSite(`analytics/country?${query}`), keep);
  const devices = useApi<Split>(withSite(`analytics/device?${query}`), keep);
  const sites = useApi<Site[]>("websites");
  const s = q.data?.search;
  const where = site ? sites.data?.find((x) => x.id === site)?.name : "All websites";
  const none = <Empty title="No data in this period" />;
  return <>
    <PageHeader title="Analytics" text={s ? `${where ?? "Website"} · ${span(s.period.from, s.period.to)}${s.period.prevFrom ? `, compared with ${span(s.period.prevFrom, s.period.prevTo!)}` : ""}` : "Search, visitors and income in one place."}>
      <PeriodPicker value={period} onChange={setPeriod} available={s?.available} />
      {s && <Button onClick={() => download(s)}><Download size={14} />Download</Button>}
    </PageHeader>
    <Loaded q={q}>{(d) => <div className="space-y-6">
      {!d.search ? <Card><Empty title="No search data yet">Connect Google Search Console to see clicks, impressions, keywords and pages.<br /><Link href="/system/seo-tools?tool=search-console" className="mt-4 inline-block rounded-lg bg-accent px-4 py-2 font-medium text-black">Connect Google</Link></Empty></Card> : <>
        <DropNote s={d.search} />
        <Card title="Google Search performance" action={<ByPicker value={by} onChange={setBy} />}>
          <div className="grid grid-cols-2 border-b border-line xl:grid-cols-4" role="group" aria-label="Choose what the chart shows"><MetricBoxes s={d.search} metrics={metrics} /></div>
          <div className="p-4"><PerformanceChart s={d.search} on={metrics.on} by={by} className="h-72" /></div>
          <PerformanceTable s={d.search} by={by} />
        </Card>
        <div className="grid items-start gap-6 xl:grid-cols-3">
          <KeyTable s={d.search} />
          <div className="space-y-6">
            <Card title="Where your keywords rank"><Bars rows={d.search.positions.map((p) => ({ label: p.label, value: p.current, extra: p.previous === null ? undefined : `${num(p.previous)} before` }))} note="Number of keywords at each average position. The first page of Google is about 1 to 10." /></Card>
            <Card title="Devices"><Loaded q={devices}>{(x) => x.error ? <div className="p-4"><ErrorNote>{x.error}</ErrorNote></div> : x.rows.length ? <Bars rows={shares(x.rows, (k) => k[0] + k.slice(1).toLowerCase())} note="Impressions" /> : none}</Loaded></Card>
          </div>
        </div>
        <Card title="Countries"><Loaded q={countries}>{(x) => x.error ? <div className="p-4"><ErrorNote>{x.error}</ErrorNote></div> : x.rows.length ? <Bars rows={shares(x.rows, country)} note={`Impressions${x.rows.length > 7 ? `. Top 7 of ${x.rows.length} countries` : ""}`} /> : none}</Loaded></Card>
        <SearchPlaces query={query} />
      </>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Source title="Visitors" name="Google Analytics" list={d.others.ga4} href={withSite("/analytics/engagement")} fields={[["sessions", "Visits"], ["engagedSessions", "Engaged visits"], ["keyEvents", "Conversions"]]} />
        <Source title="AdSense income" name="AdSense" list={d.others.adsense} href={withSite("/analytics/adsense")} fields={[["earnings", "Estimated earnings", money], ["pageViews", "Page views"], ["clicks", "Ad clicks"]]} />
      </div>
      <Bing />
      <Card title="Website problems" action={<Link href={withSite("/audits")} className="text-xs text-gold">View all</Link>}><p className="p-4"><b className="text-lg font-semibold">{num(d.issues)}</b> <span className="text-muted">open SEO {d.issues === 1 ? "issue" : "issues"} found by RankPilot</span></p></Card>
    </div>}</Loaded>
  </>;
}
