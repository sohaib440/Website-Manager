"use client";
import Link from "next/link";
import { Metrics, num, money, SEVERITIES, Site, total, useApi, useSite, when, day, type Rec } from "@/lib";
import { Badge, Card, Change, Empty, Loaded, PageHeader, SeverityBadge, Stat, Trend } from "@/ui";

export default function Overview() {
  const { site, withSite } = useSite();
  const sites = useApi<Site[]>("websites");
  const metrics = useApi<Metrics>(withSite("metrics"));
  const recs = useApi<Rec[]>(withSite("recommendations"));
  return (
    <>
      <PageHeader title="Dashboard" text="How your websites are doing, and what needs you." />
      <Loaded q={sites}>{(all) => {
        const list = site ? all.filter((s) => s.id === site) : all;
        if (!all.length) return <Card><Empty title="Add your first website">RankPilot will open its pages, check for SEO problems and write a report. You can connect Google afterwards.<br /><Link href="/websites?add=1" className="mt-4 inline-block rounded-lg bg-accent px-4 py-2 font-medium text-black">Add website</Link></Empty></Card>;
        const issues = SEVERITIES.map((s) => [s, list.reduce((a, x) => a + (x.issues[s] ?? 0), 0)] as const);
        const top = recs.data?.filter((r) => r.status === "proposed").slice(0, 5);
        return (
          <div className="space-y-6">
            <Loaded q={metrics}>{(m) => {
              const currencies = [...new Set(m.sites.map((s) => s.sources.adsense.currency).filter(Boolean))] as string[];
              const card = (label: string, t: ReturnType<typeof total>, fmt = (n: number) => num(n)) => <Stat key={label} label={label} value={t.current === null ? null : fmt(t.current)}>{t.current !== null ? <><Change current={t.current} previous={t.previous} /><p className="mt-0.5 text-xs text-faint">28 days to {day(t.through!)}{t.included < m.sites.length && ` · ${t.included} of ${m.sites.length} websites`}</p></> : <span className="text-xs text-faint">{t.failed ? "Sync failed. See Websites" : t.connected ? "Waiting for data" : "Not connected"}</span>}</Stat>;
              return <>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {card("Google clicks", total(m.sites, "gsc", "clicks"))}
                  {card("Google impressions", total(m.sites, "gsc", "impressions"))}
                  {card("Visits (GA4 sessions)", total(m.sites, "ga4", "sessions"))}
                  {currencies.length ? currencies.map((c) => card(`Estimated earnings${currencies.length > 1 ? ` (${c})` : ""}`, total(m.sites, "adsense", "earnings", c), (n) => money(n, c))) : card("Estimated earnings", total(m.sites, "adsense", "earnings"))}
                </div>
                {m.daily.gsc.length > 1 && <Trend title="Google clicks per day" data={m.daily.gsc} field="clicks" />}
              </>;
            }}</Loaded>
            <div className="grid gap-6 xl:grid-cols-3">
              <Card title="Websites" className="xl:col-span-2" action={<Link href="/websites" className="text-xs text-gold">Manage</Link>}>
                <div className="overflow-x-auto"><table className="table"><thead><tr><th>Website</th><th>Status</th><th>Open issues</th><th>Last crawl</th></tr></thead><tbody>
                  {list.map((s) => { const n = SEVERITIES.reduce((a, k) => a + (s.issues[k] ?? 0), 0); return <tr key={s.id}>
                    <td><Link href={`/?site=${s.id}`} className="font-medium hover:text-gold">{s.name}</Link><p className="text-xs text-faint">{s.domain}</p></td>
                    <td>{s.running.length ? <Badge tone="good">Working</Badge> : s.status === "paused" ? <Badge>Paused</Badge> : s.lastCrawl?.status === "failed" ? <Badge tone="bad">Crawl failed</Badge> : s.syncErrors.length ? <Badge tone="warn">Sync problem</Badge> : s.lastCrawl ? <Badge tone="good">OK</Badge> : <Badge>Waiting</Badge>}</td>
                    <td><Link href={`/audits?site=${s.id}`} className="hover:text-gold">{s.lastCrawl ? num(n) : "Not checked"}{s.issues.critical ? <span className="text-bad"> ({s.issues.critical} critical)</span> : ""}</Link></td>
                    <td className="whitespace-nowrap text-muted">{when(s.lastCrawl?.createdAt)}</td></tr>; })}
                </tbody></table></div>
              </Card>
              <Card title="Open issues" action={<Link href={withSite("/audits")} className="text-xs text-gold">View all</Link>}>
                <ul className="divide-y divide-line">{issues.map(([s, n]) => <li key={s} className="flex items-center justify-between px-4 py-3"><SeverityBadge s={s} /><span className="text-lg font-semibold">{num(n)}</span></li>)}</ul>
              </Card>
            </div>
            <Card title="Waiting for your decision" action={<Link href={withSite("/recommendations")} className="text-xs text-gold">View all</Link>}>
              {!top?.length ? <Empty title="Nothing waiting" /> : <ul className="divide-y divide-line">{top.map((r) => <li key={r.id} className="px-4 py-3"><Link href={withSite("/recommendations")} className="font-medium hover:text-gold">{r.title}</Link><p className="text-xs text-faint">{r.website.name} · {r.impact} impact</p></li>)}</ul>}
            </Card>
          </div>
        );
      }}</Loaded>
    </>
  );
}
