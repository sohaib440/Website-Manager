"use client";
import { useState } from "react";
import { day, money, num, send, total, useApi, useSite, type Metrics, type Named } from "@/lib";
import { Button, Card, Change, cx, Empty, ErrorNote, Field, Loaded, Stat, Trend } from "@/ui";

const pos = (n: number) => num(n, 1);
type Point = { date: string; position: number };

export function Tracked() {
  const { site, withSite } = useSite();
  const q = useApi<(Named & { websiteId: string; keyword: string; data: { clicks: number; impressions: number; position: number; prevPosition: number | null } | null })[]>(withSite("tracked"));
  const [open, setOpen] = useState("");
  const [error, setError] = useState("");
  const [websiteId, keyword] = open.split("\n");
  const h = useApi<Point[]>(open ? `position-history?site=${websiteId}&keyword=${encodeURIComponent(keyword)}` : null);
  return <div className="space-y-6"><p className="text-muted">The best keywords, chosen by RankPilot every week. You can remove any of them or add your own. Positions are Google's own average from Search Console, updated every day.</p>
    {site ? <Card title="Add keywords"><form className="space-y-3 p-4" onSubmit={async (e) => { e.preventDefault(); const form = e.currentTarget; setError(""); try { await send("POST", "tracked", { websiteId: site, keywords: String(new FormData(form).get("k")).split("\n").map((x) => x.trim()).filter(Boolean) }); form.reset(); q.mutate(); } catch (err) { setError((err as Error).message); } }}><Field label="Keywords" hint="One on each line"><textarea className="input" name="k" rows={3} required dir="auto" /></Field>{error && <ErrorNote>{error}</ErrorNote>}<Button kind="primary" type="submit">Track</Button></form></Card> : <p className="text-muted">To add keywords, choose one website at the top of the menu.</p>}
    {open && h.data && <Trend title={`Position for "${keyword}" (1 is best)`} data={h.data as never} field="position" format={pos} reversed />}
    <Card><Loaded q={q}>{(l) => !l.length ? <Empty title="No tracked keywords yet" /> : <div className="overflow-x-auto"><table className="table"><thead><tr><th>Keyword</th><th className="num">Position</th><th className="num">28 days before</th><th className="num">Clicks</th><th className="num">Impressions</th><th /></tr></thead><tbody>{l.map((t) => <tr key={t.websiteId + t.keyword}><td dir="auto">{t.keyword}{!site && <p className="text-xs text-faint">{t.website.name}</p>}</td><td className="num">{t.data?.impressions ? pos(t.data.position) : "Not seen"}</td><td className="num text-faint">{t.data?.prevPosition ? pos(t.data.prevPosition) : "-"}</td><td className="num">{num(t.data?.clicks ?? 0)}</td><td className="num">{num(t.data?.impressions ?? 0)}</td><td className="num space-x-2 whitespace-nowrap"><Button disabled={!t.data} onClick={() => setOpen(`${t.websiteId}\n${t.keyword}`)}>History</Button><Button kind="danger" onClick={async () => { await send("POST", "tracked/remove", { websiteId: t.websiteId, keyword: t.keyword }); q.mutate(); }}>Remove</Button></td></tr>)}</tbody></table></div>}</Loaded></Card></div>;
}
const SOURCE = { gsc: "Search Console", ga4: "Google Analytics", adsense: "AdSense" } as const;
export function Analytics({ view }: { view: string }) {
  const { withSite } = useSite();
  const q = useApi<Metrics>(withSite("metrics"));
  return <Loaded q={q}>{(m) => {
    const currencies = [...new Set(m.sites.map((s) => s.sources.adsense.currency).filter(Boolean))] as string[];
    const sessions = total(m.sites, "ga4", "sessions"), engaged = total(m.sites, "ga4", "engagedSessions"), events = total(m.sites, "ga4", "keyEvents");
    const stat = (label: string, t: ReturnType<typeof total>, value?: string) => <Stat key={label} label={label} value={t.current === null ? null : value ?? num(t.current)}>{t.current !== null && !value && <Change current={t.current} previous={t.previous} />}</Stat>;
    const rate = (a: number | null, b: number | null, d = 1) => (b ? `${num(((a ?? 0) / b) * 100, d)}%` : "0%");
    const cur = currencies.length ? currencies : [""];
    const [source, stats, charts] = ({
      engagement: ["ga4", [stat("Visits (sessions)", sessions), stat("Engaged visits", engaged), stat("Engagement rate", sessions, rate(engaged.current, sessions.current, 0))], [<Trend key="s" title="Visits per day" data={m.daily.ga4} field="sessions" />, <Trend key="e" title="Engaged visits per day" data={m.daily.ga4 as never} field="engagedSessions" />]],
      conversions: ["ga4", [stat("Key events", events), stat("Key events per 100 visits", sessions, sessions.current ? num(((events.current ?? 0) / sessions.current) * 100, 1) : "0")], [<Trend key="k" title="Key events per day" data={m.daily.ga4 as never} field="keyEvents" />]],
      adsense: ["adsense", cur.map((c) => { const t = total(m.sites, "adsense", "earnings", c || undefined); return <Stat key={c} label={`Estimated earnings${currencies.length > 1 ? ` (${c})` : ""}`} value={t.current === null ? null : money(t.current, c)}>{t.current !== null && <Change current={t.current} previous={t.previous} />}</Stat>; }), cur.map((c) => <Trend key={c} title={`Estimated earnings per day${c && ` (${c})`}`} data={m.daily.adsense.filter((r) => r.currency === c)} field="earnings" format={(n) => money(n, c)} />)],
    } as Record<string, [keyof typeof SOURCE, React.ReactNode[], React.ReactNode[]]>)[view];
    return <div className="space-y-6"><p className="text-muted">{view === "conversions" ? "Key events are the actions you marked as important in Google Analytics, such as a form sent or a call. " : view === "adsense" ? "AdSense figures are estimates and can differ from final payments. " : ""}Last 28 complete days against the 28 before.</p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{stats}</div><div className={cx("grid gap-6", charts.length > 1 && "xl:grid-cols-2")}>{charts}</div>
      <Card title={`${SOURCE[source]} by website`}><ul className="divide-y divide-line">{m.sites.map((s) => { const c = s.sources[source]; return <li key={s.id} className="flex flex-wrap justify-between gap-3 px-4 py-3"><span>{s.name}</span><span className="text-muted [overflow-wrap:anywhere]">{c.current ? `${source === "adsense" ? money(c.current.earnings, c.currency) : source === "ga4" ? `${num(c.current.sessions)} visits` : `${num(c.current.clicks)} clicks`}, to ${day(c.through!)}` : { not_connected: "Not connected", waiting: "Waiting for the first sync", ok: "No data yet", error: "" }[c.state]}{c.state === "error" && <span className="text-bad"> Sync failed: {c.error}</span>}</span></li>; })}</ul></Card></div>;
  }}</Loaded>;
}
