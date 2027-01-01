"use client";
import { AlertTriangle, Check, ExternalLink, Loader2, OctagonAlert, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Switch } from "@/keywords-ui";
import { num, pathOf, send, useApi, useSite, when, type Site } from "@/lib";
import { Badge, Button, Card, cx, Empty, ErrorNote, Loaded, PageHeader, TrendChart } from "@/ui";

type Tone = "good" | "warn" | "bad";
interface Real { value: number; verdict: Tone }
type Device = "mobile" | "desktop";
interface Culprit { name: string; note: string | null; ms: number; kib: number }
interface Audit { id: string; title: string; ms: number; kib: number; files: Culprit[] }
interface Page { site: string; siteId: string; url: string; device: Device; score: number; before: number | null; scores: Record<string, number | null> | null; failed: { area: string; id: string; title: string }[]; at: string; lcp: number | null; tbt: number | null; cls: number | null; audits: Audit[]; real: { wholeSite: boolean; lcp: Real | null; inp: Real | null; cls: Real | null } | null }
interface Server { siteId: string; site: string; at: string; pages: number; typical: number | null; slow: number; slowest: { url: string; ms: number }[] }
interface Round { siteId: string; date: string; device: Device; score: number }
interface Up { siteId: string; site: string; down: boolean; since: string; reason: string | null; checkedAt: string; checks: number; percent: number | null; incidents: { from: string; to: string; reason: string }[] }
interface Data { connected: boolean; daysBetween: number; pages: Page[]; history: Round[]; servers: Server[]; uptime: Up[] }

const scoreTone = (n: number): Tone => (n >= 90 ? "good" : n >= 50 ? "warn" : "bad");
const WORD: Record<Tone, string> = { good: "Fast", warn: "Could be faster", bad: "Slow" }, OK: Record<Tone, string> = { good: "Good", warn: "Could be better", bad: "Poor" };
const INK: Record<Tone, string> = { good: "text-good", warn: "text-warn", bad: "text-bad" };
const limit = (v: number, good: number, poor: number): Tone => (v <= good ? "good" : v <= poor ? "warn" : "bad");
/** Google calls a first answer within 0.8 s good and above 1.8 s poor. */
const answer = (ms: number) => limit(ms, 800, 1800);
const size = (kib: number) => (kib >= 1024 ? `${num(kib / 1024, 1)} MB` : `${num(kib)} KB`);
const seconds = (ms: number) => `${num(ms / 1000, 1)} s`;
const name = (url: string) => (pathOf(url) === "/" ? "Home page" : pathOf(url));
const ICON = { good: Check, warn: AlertTriangle, bad: OctagonAlert };
const Verdict = ({ tone, children }: { tone: Tone; children?: React.ReactNode }) => { const I = ICON[tone]; return <Badge tone={tone}><I size={12} aria-hidden />{children ?? OK[tone]}</Badge>; };

/** The score out of 100 as a ring. */
function Ring({ score, size }: { score: number; size: number }) {
  const w = size > 90 ? 9 : 5, r = (size - w) / 2, c = 2 * Math.PI * r;
  return <div className={cx("relative shrink-0", INK[scoreTone(score)])} style={{ width: size, height: size }} role="img" aria-label={`${score} out of 100`}>
    <svg width={size} height={size} className="-rotate-90" aria-hidden><circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={w} className="stroke-raised" /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} /></svg>
    <span aria-hidden className={cx("absolute inset-0 grid place-items-center font-semibold text-text tabular-nums", size > 90 ? "text-4xl" : "text-base")}>{score}</span>
  </div>;
}

function Measure({ label, help, value, tone }: { label: string; help: string; value: string | null; tone: Tone | null }) {
  return <div className="flex items-start justify-between gap-3 py-2.5"><div className="min-w-0"><dt>{label}</dt><p className="text-xs text-faint">{help}</p></div><dd className="flex shrink-0 flex-col items-end gap-1"><span className="font-semibold tabular-nums">{value ?? "-"}</span>{tone && <span className={cx("text-xs", INK[tone])}>{OK[tone]}</span>}</dd></div>;
}
function PageCard({ p, showSite }: { p: Page; showSite: boolean }) {
  const t = scoreTone(p.score), d = p.before === null ? 0 : p.score - p.before;
  return <article className="min-w-0 rounded-xl border border-line bg-card p-5">
    <div className="flex items-center gap-4"><Ring score={p.score} size={60} /><div className="min-w-0"><h3 className="font-medium"><a href={p.url} target="_blank" rel="noreferrer" className="[overflow-wrap:anywhere] hover:text-gold">{name(p.url)}<ExternalLink size={12} aria-hidden className="ml-1.5 inline text-faint" /></a></h3>{showSite && <p className="text-xs text-faint">{p.site}</p>}<p className={cx("mt-0.5 text-xs", INK[t])}>{WORD[t]}{p.before !== null && <span className="text-faint">{d ? `, ${Math.abs(d)} ${d > 0 ? "better" : "worse"} than last time` : ", same as last time"}</span>}</p></div></div>
    <dl className="mt-4 divide-y divide-line border-t border-line">
      <Measure label="Opens in" help="Until the main content shows" value={p.lcp === null ? null : seconds(p.lcp)} tone={p.lcp === null ? null : limit(p.lcp, 2500, 4000)} />
      <Measure label="Reacts to taps" help="How long the page is too busy to react" value={p.tbt === null ? null : seconds(p.tbt)} tone={p.tbt === null ? null : limit(p.tbt, 200, 600)} />
      <Measure label="Stays still" help="How much the page jumps while it opens (0 is best)" value={p.cls === null ? null : num(p.cls, 2)} tone={p.cls === null ? null : limit(p.cls, 0.1, 0.25)} />
    </dl>
  </article>;
}

/** What Google's findings mean, in plain words. */
const PLAIN: Record<string, [title: string, why: string]> = {
  "redirects": ["Visitors are sent on to another address first", "The address that was tested sends people to a different one. Each jump costs time. Link to the final address directly."],
  "document-latency-insight": ["The server answers slowly or sends people on", "The page starts to open later than it could. Fewer redirects, and saved copies of pages on the server, help."],
  "server-response-time": ["The server answers slowly", "The page cannot start before the server answers. Saved copies of pages on the server help."],
  "render-blocking-insight": ["Files that hold the page back", "Style and script files must load before anything shows. Load the less important ones later."],
  "image-delivery-insight": ["Images are bigger than they need to be", "Smaller sizes and modern formats such as WebP look the same and load faster."],
  "cls-culprits-insight": ["The page jumps while it opens", "Something loads late and pushes the text down, often an image, an advert or a font. Reserve its space from the start."],
  "unused-javascript": ["Code that this page does not use", "Visitors download scripts that do nothing on this page."],
  "unused-css-rules": ["Styles that this page does not use", "Visitors download styles that do nothing on this page."],
  "legacy-javascript-insight": ["Code for very old browsers", "Extra code that modern phones do not need."],
  "duplicated-javascript-insight": ["The same code is sent twice", "The same script is included more than once."],
  "modern-http-insight": ["Files come over an older connection type", "The hosting can send files faster with HTTP/2 or HTTP/3."],
  "cache-insight": ["Returning visitors download files again", "Let browsers keep files that rarely change."],
  "font-display-insight": ["Text waits for its font", "Show the text in a standard font until the real one has loaded."],
  "third-parties-insight": ["Code from other companies", "Adverts, chats and trackers take time to load."],
  "dom-size-insight": ["The page has very many parts", "A simpler page shows faster on cheap phones."],
};
function Improvements({ pages, showSite }: { pages: Page[]; showSite: boolean }) {
  const groups = new Map<string, { id: string; title: string; ms: number; kib: number; pages: Page[]; files: Map<string, Culprit> }>();
  for (const p of pages) for (const a of p.audits) { const g = groups.get(a.id) ?? { id: a.id, title: a.title, ms: 0, kib: 0, pages: [] as Page[], files: new Map<string, Culprit>() }; g.ms = Math.max(g.ms, a.ms); g.kib = Math.max(g.kib, a.kib); g.pages.push(p); for (const f of a.files) { const o = g.files.get(f.name); g.files.set(f.name, { ...f, note: f.note ?? o?.note ?? null, ms: Math.max(f.ms, o?.ms ?? 0), kib: Math.max(f.kib, o?.kib ?? 0) }); } groups.set(a.id, g); }
  const jumps = (g: { id: string; pages: Page[] }) => g.id === "cls-culprits-insight" && g.pages.some((p) => (p.cls ?? 0) > 0.1);
  const level = (g: { id: string; ms: number; kib: number; pages: Page[] }) => (jumps(g) || g.ms >= 500 ? 0 : g.ms >= 150 || g.kib >= 100 ? 1 : 2);
  const list = [...groups.values()].filter((g) => g.ms || g.kib || jumps(g)).sort((a, b) => level(a) - level(b) || Number(jumps(b)) - Number(jumps(a)) || b.ms - a.ms || b.kib - a.kib);
  const LEVEL = [["bad", "Most useful"], ["warn", "Useful"], ["plain", "Small"]] as const;
  return <Card title="What would make it faster">{!list.length ? <Empty title="Nothing to improve">Google found no clear way to make these pages faster.</Empty> : <ul className="divide-y divide-line">{list.map((g) => { const [title, why] = PLAIN[g.id] ?? [g.title, "Found by Google's speed test."], [tone, l] = LEVEL[level(g)]; return <li key={g.id} className="grid gap-x-6 gap-y-2 px-5 py-4 md:grid-cols-[7rem_minmax(0,1fr)_9rem]">
    <div><Badge tone={tone}>{l}</Badge></div>
    <div className="min-w-0"><p className="font-medium">{title}</p><p className="mt-0.5 max-w-2xl text-muted">{why}</p><p className="mt-1.5 text-xs text-faint [overflow-wrap:anywhere]">{g.pages.length === pages.length && pages.length > 1 ? "On all tested pages" : g.pages.map((p) => (showSite ? `${p.site}: ` : "") + name(p.url)).join(", ")}</p>{g.files.size > 0 && <ul aria-label="Where" className="mt-2.5 max-w-2xl divide-y divide-line rounded-lg border border-line bg-bg/60">{[...g.files.values()].sort((a, b) => b.ms - a.ms || b.kib - a.kib).slice(0, 5).map((f) => <li key={f.name} className="flex items-baseline justify-between gap-4 px-3 py-2 text-xs"><span className="min-w-0 [overflow-wrap:anywhere]">{f.name}{f.note && <span className="block text-faint">{f.note}</span>}</span>{(f.ms > 0 || f.kib > 0) && <span className="shrink-0 text-muted tabular-nums">{f.ms ? seconds(f.ms) : size(f.kib)}</span>}</li>)}</ul>}</div>
    <p className="md:text-right">{g.ms || g.kib ? <><span className="font-semibold tabular-nums">{g.ms ? seconds(g.ms) : size(g.kib)}</span><span className="block text-xs text-faint">{g.ms ? "up to this much faster" : "less to download"}</span></> : <span className="text-xs text-faint">No time saved, but easier to read</span>}</p>
  </li>; })}</ul>}<p className="border-t border-line px-5 py-3 text-xs text-faint">Savings are Google&apos;s estimates on a slow connection. They overlap, so do not add them up.</p></Card>;
}

function RealVisitors({ pages, showSite }: { pages: Page[]; showSite: boolean }) {
  const list = pages.filter((p) => p.real);
  if (!list.length) return <Card title="Speed for real visitors"><p className="max-w-3xl px-5 py-4 text-muted">Google has too few visitors in Chrome to measure this yet. That is normal for a small website and not an error. Until then, the test above is the best guide.</p></Card>;
  const cell = (r: Real | null, f: (n: number) => string) => (r ? <span className="flex items-center gap-2"><span className="tabular-nums">{f(r.value)}</span><Verdict tone={r.verdict} /></span> : <span className="text-faint">-</span>);
  return <Card title="Speed for real visitors"><div className="relative overflow-x-auto"><table className="table"><thead><tr><th>Page</th><th>Opens in</th><th>Reacts to taps</th><th>Stays still</th></tr></thead><tbody>{list.map((p) => <tr key={p.siteId + p.url}><td className="min-w-48">{p.real!.wholeSite ? "Whole website" : name(p.url)}{showSite && <span className="block text-xs text-faint">{p.site}</span>}</td><td>{cell(p.real!.lcp, seconds)}</td><td>{cell(p.real!.inp, seconds)}</td><td>{cell(p.real!.cls, (n) => num(n, 2))}</td></tr>)}</tbody></table></div><p className="border-t border-line px-5 py-3 text-xs text-faint">Measured by Google in Chrome over 28 days (Core Web Vitals). Three of four visits were at least this good.</p></Card>;
}

const AREAS = [["accessibility", "Easy to use for everyone", "Contrast, labels and order, also for people who use a screen reader"], ["best-practices", "Safe and modern", "Security, working scripts and sharp images"], ["seo", "Readable for Google", "The basics a search engine needs on a page"]] as const;
function OtherChecks({ pages }: { pages: Page[] }) {
  const list = pages.filter((p) => p.scores); if (!list.length) return null;
  return <Card title="Google's other checks"><div className="grid gap-px overflow-hidden rounded-b-xl bg-line lg:grid-cols-3">{AREAS.map(([id, title, help]) => {
    const scores = list.flatMap((p) => p.scores![id] ?? []), avg = scores.length ? Math.round(scores.reduce((a, n) => a + n, 0) / scores.length) : null, failed = new Map<string, { title: string; pages: string[] }>();
    for (const p of list) for (const f of p.failed) if (f.area === id) failed.set(f.id, { title: f.title, pages: [...(failed.get(f.id)?.pages ?? []), name(p.url)] });
    return <div key={id} className="bg-card p-5"><div className="flex items-center gap-4">{avg !== null && <Ring score={avg} size={60} />}<div className="min-w-0"><h3 className="font-medium">{title}</h3><p className="text-xs text-faint">{help}</p></div></div>
      {failed.size ? <ul className="mt-4 space-y-3 border-t border-line pt-3">{[...failed.values()].map((f) => <li key={f.title} className="flex gap-2"><AlertTriangle size={14} aria-hidden className="mt-0.5 shrink-0 text-warn" /><span className="min-w-0 [overflow-wrap:anywhere]">{f.title.replaceAll("`", "")}<span className="block text-xs text-faint">{f.pages.length === list.length && list.length > 1 ? "On all tested pages" : f.pages.join(", ")}</span></span></li>)}</ul> : <p className="mt-4 flex items-center gap-2 border-t border-line pt-3 text-muted"><Check size={14} aria-hidden className="text-good" />No problems found</p>}</div>;
  })}</div></Card>;
}

function ServerSpeed({ servers, showSite }: { servers: Server[]; showSite: boolean }) {
  const rows = servers.flatMap((s) => s.slowest.map((p) => ({ ...p, site: s.site, siteId: s.siteId }))).sort((a, b) => b.ms - a.ms).slice(0, 8), max = Math.max(1, ...rows.map((r) => r.ms));
  return <Card title="Pages where the server answers slowest">{!rows.length ? <Empty title="No data yet">This comes with the next daily run.</Empty> : <><ul className="space-y-3.5 p-5">{rows.map((r) => { const t = answer(r.ms); return <li key={r.siteId + r.url}><div className="mb-1.5 flex items-baseline justify-between gap-3"><a href={r.url} target="_blank" rel="noreferrer" className="min-w-0 truncate hover:text-gold" title={r.url}>{showSite && <span className="text-faint">{r.site} </span>}{name(r.url)}</a><span className="shrink-0 tabular-nums">{num(r.ms / 1000, 2)} s<span className={cx("ml-2 text-xs", INK[t])}>{OK[t]}</span></span></div><div className={cx("h-1.5 rounded-r bg-current", INK[t])} style={{ width: `${(r.ms / max) * 100}%` }} /></li>; })}</ul><p className="border-t border-line px-5 py-3 text-xs text-faint">From the last check of all {num(servers.reduce((a, s) => a + s.pages, 0))} pages, measured once from this computer. Up to 0.8 s is good.</p></>}</Card>;
}

function History({ history, device }: { history: Round[]; device: Device }) {
  const days = new Map<string, number[]>(); for (const h of history) if (h.device === device) { const d = h.date.slice(0, 10); days.set(d, [...(days.get(d) ?? []), h.score]); }
  const data = [...days].map(([date, l]) => ({ date, score: Math.round(l.reduce((a, n) => a + n, 0) / l.length) })).sort((a, b) => a.date.localeCompare(b.date));
  return <Card title={`Score over time, ${device === "mobile" ? "phone" : "computer"}`} className="flex flex-col">{data.length < 2 ? <Empty title="The graph starts with the next test">Google tests your pages every week, and when you press Test now on another day.</Empty> : <><div className="h-64 px-2 pt-4 xl:h-auto xl:min-h-64 xl:flex-1" role="img" aria-label={`Average score per test: ${data.map((d) => `${d.date} ${d.score}`).join(", ")}`}><TrendChart data={data} field="score" /></div><p className="px-5 pb-4 pt-2 text-xs text-faint">Average of the tested pages, from 0 to 100.</p></>}</Card>;
}

const date = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
function lasted(from: string, to: string) { const m = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 60_000)); return m < 90 ? `${m} min` : `${num(m / 60, 1)} hours`; }
/** Is it open, how fast is the server, and how often was it down. */
function Facts({ uptime, servers, showSite }: { uptime: Up[]; servers: Server[]; showSite: boolean }) {
  const down = uptime.filter((u) => u.down), checks = uptime.reduce((a, u) => a + u.checks, 0), percent = checks ? uptime.reduce((a, u) => a + (u.percent ?? 0) * u.checks, 0) / checks : null, all = servers.flatMap((s) => (s.typical === null ? [] : [s.typical])), typical = all.length ? Math.max(...all) : null, slow = servers.reduce((a, s) => a + s.slow, 0), past = uptime.flatMap((u) => u.incidents.map((i) => ({ ...i, site: u.site }))).sort((a, b) => b.from.localeCompare(a.from));
  const box = "bg-card px-5 py-4", big = "mt-1.5 text-2xl font-semibold";
  return <section aria-label="Website and server" className="overflow-hidden rounded-xl border border-line bg-card">
    <dl className="grid gap-px bg-line sm:grid-cols-3">
      <div className={box}><dt className="text-muted">Right now</dt><dd><span className={cx("flex items-center gap-2", big)}>{uptime.length > 0 && <span aria-hidden className={cx("size-2.5 rounded-full bg-current", down.length ? "text-bad" : "text-good")} />}{!uptime.length ? "Not checked yet" : down.length ? "Down" : "Online"}</span><span className="mt-1 block text-xs text-faint">{uptime.length ? `Checked every 5 minutes, last ${when(uptime.reduce((a, u) => (u.checkedAt > a ? u.checkedAt : a), ""))}` : "The first check comes within 5 minutes"}</span></dd></div>
      <div className={box}><dt className="text-muted">Open, last 30 days</dt><dd><span className={cx("block", big)}>{percent === null ? "-" : `${num(Math.floor(percent * 100) / 100, 2)}%`}</span><span className="mt-1 block text-xs text-faint">{num(checks)} {checks === 1 ? "check" : "checks"}, only while this computer is on</span></dd></div>
      <div className={box}><dt className="text-muted">The server answers in</dt><dd><span className={cx("block", big)}>{typical === null ? "-" : seconds(typical)}</span><span className="mt-1 block text-xs text-faint">{typical === null ? "Comes with the next daily run" : slow ? `Typical page. ${num(slow)} ${slow === 1 ? "page takes" : "pages take"} longer than 1.8 s` : "Typical page. No page is slow"}</span></dd></div>
    </dl>
    {(down.length > 0 || past.length > 0) && <ul className="divide-y divide-line border-t border-line">{down.map((u) => <li key={u.siteId} className="flex gap-2 px-5 py-3 text-bad"><OctagonAlert size={16} aria-hidden className="mt-0.5 shrink-0" /><span className="[overflow-wrap:anywhere]">{showSite && `${u.site}: `}down since {when(u.since)}. {u.reason}</span></li>)}{past.slice(0, 5).map((i) => <li key={i.from + i.site} className="px-5 py-3 text-muted [overflow-wrap:anywhere]">{showSite && `${i.site}: `}was down on {when(i.from)} for about {lasted(i.from, i.to)}. {i.reason}</li>)}</ul>}
  </section>;
}

export default function Performance() {
  const { site, withSite } = useSite(), q = useApi<Data>(withSite("performance"), { refreshInterval: 15_000 }), sites = useApi<Site[]>("websites", { refreshInterval: 5_000 });
  const [device, setDevice] = useState<Device>("mobile"), [asked, setAsked] = useState(false), [error, setError] = useState("");
  const testing = !!sites.data?.some((s) => (!site || s.id === site) && s.running.includes("speed"));
  const test = async () => { setAsked(true); setError(""); try { const r = await send<{ started: number }>("POST", "agents/run", { agent: "speed", ...(site && { site }) }); if (!r.started) throw new Error("A check is already running. Try again when it is finished."); await sites.mutate(); } catch (e) { setError((e as Error).message); } setAsked(false); };
  const ready = !!q.data?.pages.length;
  return <><PageHeader title="Performance" text="How fast your website opens, and what slows it down. Google does the speed tests.">{ready && <div className="flex flex-wrap items-center gap-2"><Switch label="Device" value={device} onChange={setDevice} items={[["mobile", "Phone"], ["desktop", "Computer"]]} /><Button busy={testing || asked} onClick={test}>{testing ? <><Loader2 size={14} className="animate-spin" />Testing</> : <><RefreshCw size={14} />Test now</>}</Button></div>}</PageHeader>{error && <div className="mb-6"><ErrorNote>{error}</ErrorNote></div>}<Loaded q={q}>{({ pages: both, connected, daysBetween, uptime, servers, history }) => {
    const showSite = !site && new Set([...both, ...uptime].map((p) => p.siteId)).size > 1, facts = <Facts uptime={uptime} servers={servers} showSite={showSite} />;
    if (!both.length) return <div className="space-y-6"><Card>{connected ? <Empty title={testing ? "Google is testing your pages" : "The first speed test comes with the next daily run"}>{testing ? "This takes two or three minutes. You can leave this page." : "You do not have to do anything."}</Empty> : <Empty title="Connect PageSpeed Insights first">It is free.<br /><Link href="/system/seo-tools?tool=pagespeed" className="mt-4 inline-block rounded-lg bg-accent px-4 py-2 font-medium text-black">Connect</Link></Empty>}</Card>{facts}<ServerSpeed servers={servers} showSite={showSite} /></div>;
    const pages = both.filter((p) => p.device === device), newest = both.reduce((a, p) => (p.at > a ? p.at : a), ""), next = new Date(Date.parse(newest) + daysBetween * 864e5);
    const avg = pages.length ? Math.round(pages.reduce((a, p) => a + p.score, 0) / pages.length) : 0, t = scoreTone(avg), behind = pages.filter((p) => p.score < 90).sort((a, b) => a.score - b.score), who = showSite ? "Your websites are" : "Your website is", on = device === "mobile" ? "on a phone" : "on a computer";
    return <div className="space-y-6">
      {!pages.length ? <Card><Empty title="No computer tests yet">Press Test now to start them.</Empty></Card> : <section aria-label="Summary" className="flex flex-col gap-6 rounded-xl border border-line bg-card p-6 sm:flex-row sm:items-center">
        <Ring score={avg} size={128} />
        <div className="min-w-0"><h2 className="text-2xl font-semibold">{t === "good" ? `${who} fast ${on}` : t === "warn" ? `${who} a little slow ${on}` : `${who} slow ${on}`}</h2>
          <p className="mt-1.5 max-w-2xl text-muted">{!behind.length ? `All ${pages.length} tested pages score 90 or more. Speed is not holding you back.` : behind.length === pages.length ? "None of the tested pages scores 90 yet. Start with the first point in the list below." : `${pages.length - behind.length} of ${pages.length} tested pages score 90 or more. ${name(behind[0].url)} scores ${behind[0].score} and can be better.`}</p>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted">{([["good", "90 to 100: fast"], ["warn", "50 to 89: could be faster"], ["bad", "0 to 49: slow"]] as const).map(([x, l]) => <li key={x} className="flex items-center gap-1.5"><span aria-hidden className={cx("size-2.5 rounded-full bg-current", INK[x])} />{l}</li>)}</ul>
          <p className="mt-3 text-xs text-faint">{testing ? "Google is testing your pages now. New results appear here by themselves." : `Tested ${when(newest)}. Next test ${next.getTime() < Date.now() ? "with the next daily run" : `about ${date(next.toISOString())}`}. The big number is the average of these pages.`}</p></div>
      </section>}
      {facts}
      {pages.length > 0 && <><section aria-label="Tested pages" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{pages.map((p) => <PageCard key={p.siteId + p.url} p={p} showSite={showSite} />)}</section>
      <Improvements pages={pages} showSite={showSite} /></>}
      <OtherChecks pages={both} />
      <div className="grid gap-6 xl:grid-cols-2"><History history={history} device={device} /><ServerSpeed servers={servers} showSite={showSite} /></div>
      <RealVisitors pages={both.filter((p) => p.device === "mobile")} showSite={showSite} />
      <p className="text-xs text-faint">Images without a description and pages that do not fit a phone are in <Link href={withSite("/audits")} className="text-gold">Issues &amp; Fixes</Link>.</p>
    </div>;
  }}</Loaded></>;
}
