"use client";
import { Check, ChevronRight, ExternalLink, MoreHorizontal, Pause, Pencil, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { mutate } from "swr";
import { money, num, pathOf, send, SEVERITIES, useApi, when, type Comparison, type Site } from "@/lib";
import { BranchField } from "@/branches";
import { country } from "@/countries";
import { ByPicker, PeriodPicker, usePeriod, type By } from "@/period";
import { Bars, MetricBoxes, PerformanceChart, shares, useMetrics, type Data, type Key, type Search, type Split } from "@/search";
import { useDismiss } from "@/topbar";
import { Badge, Button, Card, cx, Empty, ErrorNote, Field, Loaded, Panel, SiteLogo } from "@/ui";

interface Settings { configured: Record<string, boolean>; googleConnections: { id: string; email: string; lastError: string | null }[] }
interface List { items: { id: string; name: string }[]; error: string | null }

/** Only the domain is needed. The Setup Agent works out everything else. */
export function AddForm({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const found = useApi<string[]>("google/new-sites", { revalidateOnFocus: false });
  const add = async (domains: string[]) => {
    setBusy(true); setErrors([]);
    const failed: [string, string][] = [];
    for (const domain of domains) try { await send("POST", "websites", { domain }); } catch (e) { failed.push([domain, (e as Error).message]); }
    await Promise.all([mutate("websites"), found.mutate()]);
    setBusy(false);
    if (!failed.length) return onDone();
    setText(failed.map(([d]) => d).join("\n"));
    setErrors(failed.map(([d, m]) => `${d}: ${m}`));
  };
  const domains = [...new Set(text.split(/[\s,]+/).filter(Boolean))];
  return (
    <Panel title="Add website" onClose={onDone}>
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); add(domains); }}>
        <Field label="Website address" hint="That is all you need to enter. For several websites, put each one on its own line."><textarea className="input" rows={Math.min(8, Math.max(2, text.split("\n").length))} autoFocus required value={text} onChange={(e) => setText(e.target.value)} placeholder="example.com" spellCheck={false} /></Field>
        <p className="text-muted">RankPilot detects the name, language, country, topic, goal and framework, and matches your connected Google and GitHub accounts. You can correct anything later with Edit.</p>
        {errors.map((e) => <ErrorNote key={e}>{e}</ErrorNote>)}
        <div className="flex gap-2"><Button kind="primary" type="submit" busy={busy} disabled={!domains.length}>{domains.length > 1 ? `Add ${domains.length} websites` : "Add website"}</Button><Button onClick={onDone}>Cancel</Button></div>
      </form>
      {!!found.data?.length && <div className="border-t border-line p-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="font-medium">Found in your Google account</p><Button busy={busy} onClick={() => add(found.data!)}>Add all {found.data.length}</Button></div><div className="flex flex-wrap gap-2">{found.data.map((d) => <Button key={d} disabled={busy} onClick={() => add([d])}>+ {d}</Button>)}</div></div>}
    </Panel>
  );
}

export function SiteForm({ site, groups, onDone }: { site: Site; groups: string[]; onDone: () => void }) {
  const settings = useApi<Settings>("settings");
  const [google, setGoogle] = useState(site.googleConnectionId ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [repo, setRepo] = useState(site.repo ?? "");
  const props = useApi<{ gsc: List; ga4: List; adsense: List }>(google ? `google/${google}/properties` : null, { revalidateOnFocus: false });
  const repos = useApi<{ name: string; branch: string }[]>(settings.data?.configured.githubToken ? "github/repos" : null, { revalidateOnFocus: false });

  const pick = (label: string, name: "gscProperty" | "ga4Property" | "adsenseAccount", list?: List) => {
    const saved = site.googleConnectionId === google ? site[name] ?? "" : "";
    const items = list?.items ?? [];
    return <Field label={label} hint={list?.error ? <span className="text-bad">{list.error}</span> : list && !items.length ? "This Google account has none" : undefined}>
      <select className="input" name={name} key={`${google}${items.length}`} defaultValue={saved} disabled={!list}><option value="">{list ? "Not connected" : "Loading..."}</option>{saved && !items.some((i) => i.id === saved) && <option value={saved}>{saved}</option>}{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>;
  };
  return (
    <Panel title={`Edit ${site.name}`} onClose={onDone}>
      <form className="space-y-6 p-5" onSubmit={async (e) => {
        e.preventDefault();
        const { maxPages, ...f } = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
        const ready = !google || props.data;
        const body = { ...f, maxPages: Number(maxPages), googleConnectionId: google, ...(google ? (ready ? {} : { gscProperty: undefined }) : { gscProperty: "", ga4Property: "", adsenseAccount: "" }) };
        setBusy(true); setError("");
        try { await send("PATCH", `websites/${site.id}`, body); await mutate("websites"); onDone(); }
        catch (err) { setError((err as Error).message); setBusy(false); }
      }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Website name"><input className="input" name="name" required defaultValue={site.name} placeholder="My Business" /></Field>
          <Field label="Domain"><input className="input" name="domain" required defaultValue={site.domain} placeholder="example.com" /></Field>
          <Field label="What is it about?"><input className="input" name="niche" defaultValue={site.niche ?? ""} placeholder="CCTV installation" /></Field>
          <Field label="Main goal"><input className="input" name="objective" defaultValue={site.objective ?? ""} placeholder="More phone enquiries" /></Field>
          <Field label="Target country"><input className="input" name="country" defaultValue={site.country ?? ""} placeholder="Pakistan" /></Field>
          <Field label="Language"><input className="input" name="language" defaultValue={site.language ?? ""} placeholder="English" /></Field>
          <Field label="Group (optional)" hint="Such as a client or a country. Websites with the same group can be shown together."><input className="input" name="groupName" list="groups" defaultValue={site.groupName ?? ""} /><datalist id="groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></Field>
          <Field label="Pages to check each time" hint="1 to 2,000. More pages take longer."><input className="input" name="maxPages" type="number" min={1} max={2000} required defaultValue={site.maxPages ?? 200} /></Field>
        </div>
        <fieldset><legend className="mb-3 font-medium">Google data (optional)</legend>
          {settings.data && !settings.data.googleConnections.length ? <p className="text-muted">No Google account connected yet. <Link href="/system/seo-tools?tool=search-console" className="text-gold">Connect one in SEO Tools</Link>.</p> :
            <div className="grid gap-4 sm:grid-cols-2"><Field label="Google account"><select className="input" value={google} onChange={(e) => setGoogle(e.target.value)}><option value="">None</option>{settings.data?.googleConnections.map((c) => <option key={c.id} value={c.id}>{c.email}</option>)}</select></Field>
              {google && <>{pick("Search Console property", "gscProperty", props.data?.gsc)}{pick("Google Analytics property", "ga4Property", props.data?.ga4)}{pick("AdSense account", "adsenseAccount", props.data?.adsense)}</>}</div>}
          {props.error && <div className="mt-3"><ErrorNote>{props.error.message}</ErrorNote></div>}
          <p className="mt-2 text-xs text-faint">Choosing a different property removes the history saved from the old one.</p>
        </fieldset>
        <fieldset><legend className="mb-3 font-medium">Source code (optional)</legend>
          {settings.data && !settings.data.configured.githubToken ? <><input type="hidden" name="repo" value={site.repo ?? ""} /><p className="text-muted">GitHub is not connected yet. <Link href="/system/seo-tools?tool=github" className="text-gold">Connect it with a link</Link>.</p></> :
            <div className="grid gap-4 sm:grid-cols-2"><Field label="GitHub repository" hint={repos.error ? <span className="text-bad">{repos.error.message}</span> : "Lets your AIs prepare fixes for you to approve"}><input className="input" name="repo" list="repos" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/name" /><datalist id="repos">{repos.data?.map((r) => <option key={r.name} value={r.name} />)}</datalist></Field>
              {site.repo && repo.trim() === site.repo && <BranchField site={site} />}</div>}
        </fieldset>
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex gap-2"><Button kind="primary" type="submit" busy={busy} disabled={!settings.data || (!!google && !props.data)}>Save</Button><Button onClick={onDone}>Cancel</Button></div>
      </form>
    </Panel>
  );
}

interface Health { id: string; pages: number | null; broken: number | null; ms: number | null; speed: number | null }
/** One line that says how the website is, worst news first. */
function status(s: Site): [tone: "good" | "warn" | "bad" | "plain", text: string] {
  if (s.running.length) return ["good", "Agents working"];
  if (s.status === "paused") return ["plain", "Paused"];
  if (s.lastCrawl?.status === "failed") return ["bad", "Could not be opened"];
  if (s.syncErrors.length) return ["warn", "Google data not updated"];
  return s.lastCrawl ? ["good", "Active"] : ["plain", "Waiting for first check"];
}
const DOT = { good: "bg-good", warn: "bg-warn", bad: "bg-bad", plain: "bg-faint" };
const ICON = "grid size-9 shrink-0 place-items-center rounded-lg border border-line text-muted transition-colors hover:bg-raised hover:text-text";

function Menu({ site, act }: { site: Site; act: (f: () => Promise<unknown>) => void }) {
  const [open, setOpen] = useState(false);
  const box = useDismiss<HTMLDivElement>(open, () => setOpen(false));
  const item = "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left hover:bg-raised";
  const paused = site.status !== "active";
  return <div ref={box} className="relative">
    <button type="button" className={ICON} aria-expanded={open} aria-label={`More for ${site.name}`} title="More" onClick={() => setOpen(!open)}><MoreHorizontal size={16} /></button>
    {open && <div className="absolute right-0 top-11 z-20 w-52 rounded-xl border border-line bg-card p-1 shadow-xl">
      <button type="button" className={item} onClick={() => { setOpen(false); act(() => send("PATCH", `websites/${site.id}`, { status: paused ? "active" : "paused" })); }}>{paused ? <Play size={16} className="text-muted" /> : <Pause size={16} className="text-muted" />}{paused ? "Resume nightly checks" : "Pause nightly checks"}</button>
      <button type="button" className={cx(item, "text-bad")} onClick={() => { setOpen(false); if (confirm(`Remove ${site.name} and all its history from RankPilot? The website itself is not affected.`)) act(() => send("DELETE", `websites/${site.id}`)); }}><Trash2 size={16} />Remove website</button>
    </div>}
  </div>;
}

const LIST = "min-w-0 border-line p-5";
/** The API sends the ten best rows. */
function Keys({ title, rows, page }: { title: string; rows: Key[]; page?: boolean }) {
  return <section className={LIST}><h3 className="mb-2 font-medium">{title}</h3>
    {!rows.length ? <p className="text-faint">None in this period</p> : <table className="w-full table-fixed"><thead><tr className="text-xs text-faint"><th className="pb-1 text-left font-normal">{page ? "Page" : "Keyword"}</th><th className="num w-16 pb-1 font-normal">Clicks</th><th className="num w-16 pb-1 font-normal">Shown</th><th className="num w-16 pb-1 font-normal">Position</th></tr></thead><tbody>{rows.map((r) => <tr key={r.key}><td className="py-1.5 pr-3 align-top [overflow-wrap:anywhere]">{page ? <a href={r.key} target="_blank" rel="noreferrer" className="hover:text-gold">{pathOf(r.key)}</a> : r.key}</td><td className="num py-1.5 align-top">{num(r.clicks)}</td><td className="num py-1.5 align-top">{num(r.impressions)}</td><td className="num py-1.5 align-top text-muted">{r.position === null ? "None" : num(r.position, 1)}</td></tr>)}</tbody></table>}
  </section>;
}

/** Every number here follows the period and the daily, weekly or monthly choice above the cards. The lists are only on the details page. */
function SiteAnalytics({ site, query, by, onAvailable, facts, detail }: { detail?: boolean; site: Site; query: string; by: By; onAvailable: (a: Search["available"]) => void; facts: React.ReactNode }) {
  const metrics = useMetrics();
  const at = (path: string) => `${path}?site=${site.id}&${query}`, opts = { refreshInterval: 300_000, keepPreviousData: true };
  const q = useApi<Data>(at("analytics"), opts);
  const countries = useApi<Split>(detail && site.gscProperty ? at("analytics/country") : null, opts), devices = useApi<Split>(detail && site.gscProperty ? at("analytics/device") : null, opts);
  const from = q.data?.search?.available.from, to = q.data?.search?.available.to;
  useEffect(() => { if (from && to) onAvailable({ from, to }); }, [from, to, onAvailable]);
  return <div className="border-t border-line"><Loaded q={q}>{({ search: s, others }) => {
    const ga = others.ga4[0], ads = others.adsense[0];
    const other = (label: string, c: Comparison | undefined, k: string, page: string, format: (n: number) => string) => <div key={label} className="p-4"><p className="text-xs text-muted">{label}</p>{c?.current ? <><p className="mt-1.5 text-2xl font-semibold">{format(c.current[k] ?? 0)}</p><p className="mt-1 text-xs text-faint">{c.previous ? `${format(c.previous[k] ?? 0)} before` : "No earlier data to compare"}</p></> : <><p className="mt-1.5 text-2xl font-semibold text-faint">No data</p><p className="mt-1 text-xs">{!c || c.state === "not_connected" ? <Link href={`/system/seo-tools?tool=${page}`} className="text-gold hover:underline">Connect {page === "adsense" ? "AdSense" : "Analytics"}</Link> : <span className="text-faint">{c.error ?? "Waiting for the first data"}</span>}</p></>}</div>;
    const split = (title: string, x: typeof countries, label: (k: string) => string) => <section className={LIST}><h3 className="font-medium">{title}</h3><div className="-mx-4 -mb-4"><Loaded q={x}>{(d) => d.error ? <div className="p-4"><ErrorNote>{d.error}</ErrorNote></div> : d.rows.length ? <Bars rows={shares(d.rows, label)} /> : <p className="p-4 text-faint">None in this period</p>}</Loaded></div></section>;
    return <div aria-busy={q.isLoading} className={cx("transition-opacity", q.isLoading && "opacity-60")}>
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6">
        {s && <MetricBoxes s={s} metrics={metrics} />}
        {other("Visits", ga, "sessions", "analytics", (n) => num(n))}
        {other("Estimated income", ads, "earnings", "adsense", (n) => money(n, ads?.currency))}
      </div>
      <div className="grid border-t border-line lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 p-5">{!s ? <Empty title={site.gscProperty ? "Waiting for Google data" : "No Google traffic yet"}>{site.gscProperty ? "It appears after the next check." : <><Link href="/system/seo-tools?tool=search-console" className="text-gold">Connect Search Console</Link> to see how people find this website.</>}</Empty> : <PerformanceChart s={s} on={metrics.on} by={by} className="h-56" />}</div>
        {facts}
      </div>
      {detail && s && <div className="grid border-t border-line max-lg:divide-y lg:grid-cols-2 lg:divide-x divide-line">
        <Keys title="Top keywords" rows={s.queries.top} />
        <Keys title="Top pages" rows={s.pages.top} page />
      </div>}
      {detail && s && <div className="grid border-t border-line max-lg:divide-y lg:grid-cols-2 lg:divide-x divide-line">
        {split("Countries", countries, country)}
        {split("Devices", devices, (k) => k[0] + k.slice(1).toLowerCase())}
      </div>}
    </div>;
  }}</Loaded></div>;
}

/** The filter row above the cards. */
export function Filters({ view, available }: { view: View; available: Search["available"] | null }) {
  return <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><PeriodPicker value={view.period} onChange={view.setPeriod} available={available} /><ByPicker value={view.by} onChange={view.setBy} /></div>;
}
type View = ReturnType<typeof usePeriod>;

export function SiteCard({ site: s, view, onAvailable, detail, act, onEdit }: { site: Site; view: View; onAvailable: (a: Search["available"]) => void; detail?: boolean; act: (f: () => Promise<unknown>) => void; onEdit: () => void }) {
  const health = useApi<{ tables: { rows: Health[] }[] }>("view/websites/health", { refreshInterval: 60_000 });
  const h = health.data?.tables[0]?.rows.find((x) => x.id === s.id);
  const next = useApi<{ nextNightlyRun: number | null }>("system").data?.nextNightlyRun;
  const details = `/websites/details?site=${s.id}&${view.query}&by=${view.by}`;
  const [tone, text] = status(s);
  const issues = SEVERITIES.reduce((a, k) => a + (s.issues[k] ?? 0), 0), serious = (s.issues.critical ?? 0) + (s.issues.high ?? 0);
  const facts: [string, string | null, string?, string?][] = [
    ["Open issues", s.lastCrawl ? `${num(issues)}${serious ? ` (${num(serious)} serious)` : ""}` : null, `/audits?site=${s.id}`, serious ? "text-bad" : ""],
    ["Suggestions to review", num(s.proposed), `/recommendations?site=${s.id}`],
    ["Pages checked", h?.pages == null ? null : num(h.pages)],
    ["Pages with errors", h?.broken == null ? null : num(h.broken), undefined, h?.broken ? "text-bad" : ""],
    ["Response time", h?.ms == null ? null : h.ms >= 1000 ? `${num(h.ms / 1000, 1)} s` : `${num(h.ms)} ms`],
    ["Home page speed", h?.speed == null ? null : `${h.speed} of 100`],
  ];
  const links: [string, string | null, string][] = [["Search Console", s.gscProperty, "search-console"], ["Analytics", s.ga4Property, "analytics"], ["AdSense", s.adsenseAccount, "adsense"], ["GitHub", s.repo, "github"]];
  const problems = [...(s.lastCrawl?.status === "failed" && s.lastCrawl.error ? [s.lastCrawl.error] : []), ...s.syncErrors.map((e) => e.error)];
  return <Card>
    <div className="flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="flex min-w-0 items-center gap-3.5">
        <SiteLogo site={s} className="size-14 rounded-xl border border-line p-1 text-lg" />
        <div className="min-w-0"><h2 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-base font-semibold">{detail ? s.name : <Link href={details} className="hover:text-gold">{s.name}</Link>}{s.groupName && <Badge>{s.groupName}</Badge>}</h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted"><a href={`https://${s.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-text [overflow-wrap:anywhere]">{s.domain}<ExternalLink size={12} className="shrink-0" aria-label="opens in a new tab" /></a><span className="inline-flex items-center gap-1.5"><span className={cx("size-2 rounded-full", DOT[tone])} />{text}</span></p></div>
      </div>
      <div className="flex gap-2"><Button className="h-9" busy={s.running.length > 0} onClick={() => act(() => send("POST", `websites/${s.id}/run`))}>{!s.running.length && <RefreshCw size={14} />}{s.running.length ? "Checking" : "Check now"}</Button><Button className="h-9" onClick={onEdit}><Pencil size={14} />Edit</Button><Menu site={s} act={act} /></div>
    </div>
    {problems.length > 0 && <div className="space-y-2 px-5 pb-5">{problems.map((p) => <ErrorNote key={p}>{p}</ErrorNote>)}</div>}
    <SiteAnalytics site={s} query={view.query} by={view.by} onAvailable={onAvailable} detail={detail} facts={<dl className="border-line px-5 py-3 max-lg:border-t lg:border-l">{facts.map(([l, v, href, color]) => <div key={l} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 last:border-0"><dt className="text-muted">{l}</dt><dd className={cx("text-right tabular-nums", v === null ? "text-faint" : "font-semibold", color)}>{v === null ? "Not checked" : href ? <Link href={href} className="underline decoration-line underline-offset-4 hover:text-gold">{v}</Link> : v}</dd></div>)}</dl>} />
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line px-5 py-3 text-xs">
      <ul className="flex flex-wrap gap-x-5 gap-y-2">{links.map(([l, v, page]) => <li key={l}>{v ? <span className="inline-flex items-center gap-1.5 text-muted"><Check size={14} className="text-good" aria-label="Connected:" />{l}{l === "GitHub" && s.branch && ` (${s.branch})`}</span> : <Link href={`/system/seo-tools?tool=${page}`} className="inline-flex items-center gap-1.5 text-gold hover:underline"><Plus size={14} aria-hidden />Connect {l}</Link>}</li>)}</ul>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><p className="text-faint">{s.gscProperty && <span title="RankPilot asks Google every 30 minutes and downloads anything new">Google data checked: {when(s.googleChecked)} · </span>}Full check: {when(s.lastCrawl?.createdAt)} · Next: {s.status === "paused" ? "paused" : next ? when(next) : "not planned"}</p>{detail ? <Link href={`/analytics?site=${s.id}&${view.query}&by=${view.by}`} className="text-gold hover:underline">Full analytics</Link> : <Link href={details} className="inline-flex h-8 items-center gap-1 rounded-lg border border-line px-3 text-sm font-medium hover:bg-raised">View details<ChevronRight size={14} /></Link>}</div>
    </div>
  </Card>;
}

