"use client";
import { Printer } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { day, money, num, pathOf, SEVERITIES, useApi, useSite, type Comparison, type Named, type Severity } from "@/lib";
import { Part, RangeReport, Sheet } from "@/report";
import { Button, Card, Empty, Loaded, PageHeader, SeverityBadge, Tabs } from "@/ui";

interface Report extends Named { id: string; websiteId: string; date: string; content: {
  aiSummary: string | null; metrics: Record<"gsc" | "ga4" | "adsense", Comparison>; openIssues: Partial<Record<Severity, number>>;
  newIssues: { title: string; url: string; severity: Severity }[]; fixedIssues: { title: string; url: string }[];
  recommendations: { title: string; impact: string; action: string }[]; steps: { agent: string; status: string; summary: string | null }[] } }

function Metric({ label, c, field, name }: { label: string; c: Comparison; field: string; name: string }) {
  const fmt = (n: number) => (field === "earnings" ? money(n, c.currency) : num(n));
  return <div><p className="text-xs text-faint">{label}</p>{c.current ? <><p className="text-lg font-semibold">{fmt(c.current[field])}</p><p className="text-xs text-faint">{c.previous ? `${fmt(c.previous[field])} the week before` : "No earlier week to compare"}; to {day(c.through!)}{c.state === "error" && ". Latest sync failed"}</p></> : <p className="text-muted">{c.state === "not_connected" ? `${name} not connected` : c.state === "error" ? "Sync failed" : "No data yet"}</p>}</div>;
}

function Daily() {
  const { site, withSite } = useSite();
  const q = useApi<Report[]>(withSite("reports"));
  const [selected, setSelected] = useState("");
  return (
      <Loaded q={q}>{(list) => {
        if (!list.length) return <Card><Empty title="No reports yet">A report is written each time the agents finish a website.</Empty></Card>;
        const r = list.find((x) => x.id === selected) ?? list[0];
        const c = r.content;
        const failed = c.steps.filter((s) => s.status === "failed");
        const long = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
        return <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 print:hidden"><select aria-label="Report" className="input !w-auto max-w-full" value={r.id} onChange={(e) => setSelected(e.target.value)}>{list.map((x) => <option key={x.id} value={x.id}>{long(x.date)}{site ? "" : `, ${x.website.name}`}</option>)}</select><Button onClick={() => print()}><Printer size={14} />Print or save as PDF</Button></div>
          <Sheet site={{ id: r.websiteId, ...r.website }} title="Daily report" period="Last 7 complete days" made={long(r.date)}>
            <Part title="Summary">{c.aiSummary ? <p className="max-w-3xl text-[15px] leading-relaxed [overflow-wrap:anywhere]">{c.aiSummary}</p> : <p className="text-muted">No AI summary: {c.steps.find((s) => s.agent === "growth")?.summary ?? "the analysis did not run"}.</p>}</Part>
            <Part title="Key results"><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Google clicks" c={c.metrics.gsc} field="clicks" name="Search Console" /><Metric label="Impressions" c={c.metrics.gsc} field="impressions" name="Search Console" /><Metric label="Visits" c={c.metrics.ga4} field="sessions" name="Google Analytics" /><Metric label="Estimated earnings" c={c.metrics.adsense} field="earnings" name="AdSense" /></div></Part>
            <Part title="Website problems"><div className="space-y-5"><div className="flex flex-wrap gap-x-5 gap-y-2">{SEVERITIES.map((s) => <span key={s} className="flex items-center gap-1.5"><SeverityBadge s={s} />{c.openIssues[s] ?? 0}</span>)}</div>
              {([["New", c.newIssues], ["Fixed since last time", c.fixedIssues]] as const).map(([h, items]) => <div key={h}><h4 className="mb-1 font-medium">{h}</h4>{items.length ? <ul className="space-y-1 text-muted">{items.map((i, n) => <li key={n} className="[overflow-wrap:anywhere]">{i.title}: <span className="text-text">{pathOf(i.url)}</span></li>)}</ul> : <p className="text-faint">None</p>}</div>)}</div></Part>
            {c.recommendations.length > 0 && <Part title="New recommendations"><ol className="list-decimal space-y-3 pl-5 marker:text-faint">{c.recommendations.map((x, i) => <li key={i} className="break-inside-avoid pl-1"><p className="font-medium">{x.title} <span className="font-normal text-faint">({x.impact} impact)</span></p><p className="mt-0.5 max-w-3xl text-muted">{x.action}</p></li>)}</ol></Part>}
            {failed.length > 0 && <Part title="Could not complete"><ul className="space-y-1 text-muted">{failed.map((s) => <li key={s.agent}>{s.summary}</li>)}</ul></Part>}
          </Sheet></div>;
      }}</Loaded>
  );
}

type Show = "daily" | "weekly" | "monthly" | "custom";
const SHOWS: [Show, string, string][] = [
  ["daily", "Daily", "One report per website per day. Metrics cover the last 7 complete days."],
  ["weekly", "Weekly", "Results and completed work for each full week, Monday to Sunday."],
  ["monthly", "Monthly", "Results and completed work for each full month."],
  ["custom", "Custom dates", "Results and completed work between any two dates."],
];
export default function Reports() {
  const router = useRouter(), params = useSearchParams();
  const [show, , text] = SHOWS.find((s) => s[0] === params.get("show")) ?? SHOWS[0];
  const go = (id: Show) => { const p = new URLSearchParams(params); if (id === "daily") p.delete("show"); else p.set("show", id); router.replace(`/reports${p.size ? `?${p}` : ""}`, { scroll: false }); };
  return <><div className="print:hidden"><PageHeader title="Reports" text={text} /></div>
    <div className="print:hidden"><Tabs value={show} onChange={go} items={SHOWS.map(([id, label]) => [id, label])} /></div>
    {show === "daily" ? <Daily /> : <RangeReport key={show} kind={show} />}</>;
}
