"use client";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { num, pathOf, send, useApi, useSite, when, type Site } from "@/lib";
import { span } from "@/period";
import { Bars, shares, type Split } from "@/search";
import { Badge, Button, Card, Empty, ErrorNote, Loaded, Stat, Tabs, TrendChart } from "@/ui";

type State = "in" | "out" | "error";
interface IndexedPage { url: string; state: State; reason: string; crawledAt: string | null; canonical: string | null; rich: string[]; checkedAt: string }
interface Sitemap { url: string; readAt: string | null; submittedAt: string | null; pending: boolean; errors: number; warnings: number; pages: number }
interface Report { websiteId: string; createdAt: string; website: { name: string }; data: { pages: IndexedPage[]; sitemaps: Sitemap[]; history: { date: string; in: number; checked: number }[]; total: number; problem: string | null } }

/** Google's own words, and what they mean for the owner. */
const MEANING: [RegExp, string][] = [
  [/^submitted and indexed/i, "Can appear in search results."],
  [/not submitted in sitemap/i, "Can appear in search results. Add it to the sitemap too."],
  [/^crawled/i, "Google read the page but did not keep it. Usually the text is too thin or too close to another page."],
  [/^discovered/i, "Google knows the address but has not read the page yet. More links to it from your own pages help."],
  [/unknown to google/i, "Google has never seen this address. Add it to the sitemap and link to it."],
  [/google chose different/i, "Google shows another page instead, because it thinks both are the same."],
  [/duplicate/i, "Google sees this as a copy of another page."],
  [/alternate page/i, "Fine: this page itself names another page as the main one."],
  [/redirect/i, "The address sends visitors to another page."],
  [/soft 404/i, "The page looks empty or like an error page to Google."],
  [/404/, "Google could not find this page."],
  [/5xx|server error/i, "Your website gave an error when Google visited."],
  [/robots\.txt/i, "Your robots.txt file does not let Google read this page."],
  [/noindex/i, "The page itself tells Google not to show it."],
  [/401|403|forbidden|unauthorized/i, "Your website refused to let Google in."],
];
const meaning = (reason: string) => MEANING.find(([r]) => r.test(reason))?.[1] ?? "";
const TONE = { in: "good", out: "warn", error: "bad" } as const, NAME = { in: "In Google", out: "Not in Google", error: "Error" };
const none = <Empty title="No data in this period" />;

function Pages({ pages }: { pages: IndexedPage[] }) {
  const count = (s: State) => pages.filter((p) => p.state === s).length;
  const [chosen, setShow] = useState<State | "all" | null>(null), [find, setFind] = useState(""), [all, setAll] = useState(false);
  // The pages with a problem are what the owner came for.
  const show = chosen ?? (count("error") ? "error" : count("out") ? "out" : "all");
  const rows = pages.filter((p) => (show === "all" || p.state === show) && p.url.toLowerCase().includes(find.trim().toLowerCase())), seen = all ? rows : rows.slice(0, 50);
  return <Card title="Every page">
    <div className="flex flex-wrap items-start justify-between gap-x-4 px-4 pt-3"><Tabs value={show} onChange={(v) => { setShow(v); setAll(false); }} items={[["all", `All (${pages.length})`], ["out", `Not in Google (${count("out")})`], ["error", `Errors (${count("error")})`], ["in", `In Google (${count("in")})`]]} /><input className="input mb-4 max-w-60" type="search" aria-label="Find a page address" placeholder="Find a page address" value={find} onChange={(e) => setFind(e.target.value)} /></div>
    {!rows.length ? <Empty title="No pages here" /> : <div className="overflow-x-auto"><table className="table"><thead><tr><th>Page</th><th>Status</th><th>Google says</th><th>Last read by Google</th></tr></thead><tbody>{seen.map((p) => <tr key={p.url}><td className="min-w-52 max-w-sm [overflow-wrap:anywhere]"><a href={p.url} target="_blank" rel="noreferrer" className="hover:text-gold">{pathOf(p.url)}</a>{p.rich.length > 0 && <span className="mt-0.5 block text-xs text-faint">Special result: {p.rich.join(", ")}</span>}</td><td><Badge tone={TONE[p.state]}>{NAME[p.state]}</Badge></td><td className="min-w-64">{p.reason}<span className="mt-0.5 block text-xs text-muted">{meaning(p.reason)}</span>{p.canonical && <span className="mt-0.5 block text-xs text-warn [overflow-wrap:anywhere]">Google shows {pathOf(p.canonical)} instead</span>}</td><td className="whitespace-nowrap text-muted">{when(p.crawledAt)}</td></tr>)}</tbody></table></div>}
    {rows.length > seen.length && <div className="border-t border-line p-3 text-center"><Button onClick={() => setAll(true)}>Show all {num(rows.length)}</Button></div>}
  </Card>;
}

function OneSite({ r, named }: { r: Report; named: boolean }) {
  const { pages, sitemaps, history, total, problem } = r.data, n = (s: State) => pages.filter((p) => p.state === s).length;
  const reasons = new Map<string, number>(); for (const p of pages) if (p.state !== "in") reasons.set(p.reason, (reasons.get(p.reason) ?? 0) + 1);
  // Read by Google in the last 30 days: a sign that Google still visits.
  const month = pages.filter((p) => p.crawledAt && Date.parse(r.createdAt) - Date.parse(p.crawledAt) < 30 * 864e5).length;
  return <section className="space-y-6">
    {named && <h2 className="text-base font-semibold">{r.website.name}</h2>}
    {problem && <ErrorNote>The last check stopped early: {problem}. The rest follows with the next daily run.</ErrorNote>}
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4"><Stat label="In Google" value={num(n("in"))}><span className="text-xs text-faint">{pages.length ? num((n("in") / pages.length) * 100) : 0}% of checked pages</span></Stat><Stat label="Not in Google" value={num(n("out") + n("error"))}>{n("error") > 0 && <span className="text-xs text-bad">{num(n("error"))} with an error</span>}</Stat><Stat label="Read by Google in 30 days" value={num(month)} /><Stat label="Pages checked" value={num(pages.length)}><span className="text-xs text-faint">of {num(total)}</span></Stat></div>
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Why pages are not in Google">{reasons.size ? <Bars rows={[...reasons].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }))} note="Number of pages for each reason" /> : <Empty title="Every checked page is in Google" />}</Card>
      <Card title="Pages in Google per day">{history.length < 2 ? <Empty title="The chart starts tomorrow">RankPilot checks every day. One day alone makes no line.</Empty> : <div className="h-60 px-2 pt-4" role="img" aria-label="Pages in Google per day"><TrendChart data={history.map((h) => ({ date: h.date, in: h.in }))} field="in" /></div>}</Card>
    </div>
    <Card title="Sitemaps">{!sitemaps.length ? <Empty title="No sitemap was sent to Google">Add your sitemap address in Search Console under Sitemaps.</Empty> : <div className="overflow-x-auto"><table className="table"><thead><tr><th>Sitemap</th><th>Status</th><th className="num">Pages in it</th><th className="num">Errors</th><th className="num">Warnings</th><th>Last read by Google</th></tr></thead><tbody>{sitemaps.map((s) => <tr key={s.url}><td className="min-w-44 [overflow-wrap:anywhere]"><a href={s.url} target="_blank" rel="noreferrer" className="hover:text-gold">{pathOf(s.url)}</a></td><td><Badge tone={s.errors ? "bad" : s.pending || !s.readAt ? "warn" : "good"}>{s.errors ? "Has errors" : s.pending || !s.readAt ? "Waiting for Google" : "Read by Google"}</Badge></td><td className="num">{num(s.pages)}</td><td className="num">{num(s.errors)}</td><td className="num">{num(s.warnings)}</td><td className="whitespace-nowrap text-muted">{when(s.readAt)}</td></tr>)}</tbody></table></div>}</Card>
    <Pages pages={pages} />
  </section>;
}

export function GoogleIndex() {
  const { site, withSite } = useSite(), sites = useApi<Site[]>("websites", { refreshInterval: 5000 }), q = useApi<Report[]>(withSite("google-index"), { refreshInterval: 10_000 }), [error, setError] = useState("");
  const mine = sites.data?.filter((s) => !site || s.id === site) ?? [], working = mine.some((s) => s.running.includes("index"));
  const run = async () => { setError(""); try { await send("POST", "agents/run", { ...(site && { site }), agent: "index" }); await sites.mutate(); } catch (e) { setError((e as Error).message); } };
  const button = <Button busy={working} onClick={run}>{working ? "Asking Google" : "Check now"}</Button>;
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><p className="max-w-3xl text-muted">Google&apos;s own answer for each of your pages: is it in the search index, and if not, why. RankPilot asks again every day. Manual actions, security issues and removals are only shown in <a className="text-gold" href="https://search.google.com/search-console" target="_blank" rel="noreferrer">Search Console</a> itself.</p>{button}</div>
    {error && <ErrorNote>{error}</ErrorNote>}
    <Loaded q={q}>{(l) => !l.length ? <Card><Empty title={working ? "Asking Google about every page" : "Not checked yet"}>{working ? "This takes a few minutes. You can leave this page." : "This comes with the next daily run. Search Console must be connected."}</Empty></Card> : <div className="space-y-12">{l.map((r) => <OneSite key={r.websiteId} r={r} named={l.length > 1} />)}</div>}</Loaded>
  </div>;
}

const TYPES: Record<string, string> = { web: "Web search", image: "Image search", video: "Video search", news: "News tab in Search", discover: "Discover", googleNews: "Google News" };
const nice = (k: string) => { const s = k.replace(/^AMP_/, "AMP ").replaceAll("_", " ").toLowerCase(); return s[0].toUpperCase() + s.slice(1); };
/** The other places where Google shows a website. It follows the period chosen on the page. */
export function SearchPlaces({ query }: { query: string }) {
  const { withSite } = useSite(), q = useApi<{ types: Split["rows"]; appearance: Split["rows"]; error: string | null }>(withSite(`search-extras?${query}`), { keepPreviousData: true });
  const card = (title: string, body: (d: NonNullable<typeof q.data>) => React.ReactNode) => <Card title={title}><Loaded q={q}>{(d) => d.error ? <div className="p-4"><ErrorNote>{d.error}</ErrorNote></div> : body(d)}</Loaded></Card>;
  return <div className="grid gap-6 lg:grid-cols-2">
    {card("Where in Google you appear", (d) => d.types.some((t) => t.impressions) ? <Bars rows={shares(d.types, (k) => TYPES[k] ?? k)} note="Impressions" /> : none)}
    {card("Special results", (d) => d.appearance.length ? <Bars rows={d.appearance.slice(0, 7).map((r) => ({ label: nice(r.key), value: r.impressions, extra: `${num(r.clicks)} click${r.clicks === 1 ? "" : "s"}` }))} note="Impressions with extra details such as prices, ratings or a video. These are part of the web search number." /> : <Empty title="None in this period">Results with extra details, such as prices or ratings, are counted here.</Empty>)}
  </div>;
}

interface Visits { key: string; visits: number; engaged: number; events: number }
interface Visitors { connected: boolean; from: string; to: string; channels: Visits[]; sources: Visits[]; pages: { site: string; key: string; views: number; people: number; seconds: number; events: number }[]; error: string | null }
const time = (s: number) => (s < 60 ? `${num(s)}s` : `${Math.floor(s / 60)}m ${num(Math.floor(s % 60))}s`);
const source = (k: string) => (k === "(direct)" ? "Typed the address or a saved link" : k === "(not set)" ? "Unknown" : k);
export function VisitorDetails() {
  const { site, withSite } = useSite(), q = useApi<Visitors>(withSite("visitor-extras"));
  return <Loaded q={q}>{(d) => !d.connected ? <Card title="Where visitors come from, and what they look at"><Empty title="Google Analytics is not connected"><a href="/system/seo-tools?tool=analytics" className="text-gold">Connect it</a> to see Google, Facebook, direct visits and your most visited pages.</Empty></Card> : d.error ? <ErrorNote>{d.error}</ErrorNote> : <div className="space-y-6">
    <div className="grid gap-6 lg:grid-cols-2">{([["Where visitors come from", d.channels, (k: string) => k], ["Exact sources", d.sources.slice(0, 8), source]] as const).map(([title, list, label]) => <Card key={title} title={title}>{list.length ? <Bars rows={list.map((r) => ({ label: label(r.key), value: r.visits, extra: `${r.visits ? num((r.engaged / r.visits) * 100) : 0}% engaged · ${num(r.events)} key events` }))} note={`Visits, ${span(d.from, d.to)}`} /> : none}</Card>)}</div>
    <Card title="Most visited pages">{!d.pages.length ? none : <div className="overflow-x-auto"><table className="table"><thead><tr><th>Page</th>{!site && <th>Website</th>}<th className="num">Views</th><th className="num">People</th><th className="num">Time per person</th><th className="num">Key events</th></tr></thead><tbody>{d.pages.map((p) => <tr key={p.site + p.key}><td className="min-w-52 [overflow-wrap:anywhere]">{p.key}</td>{!site && <td className="whitespace-nowrap">{p.site}</td>}<td className="num">{num(p.views)}</td><td className="num">{num(p.people)}</td><td className="num">{time(p.seconds)}</td><td className="num">{num(p.events)}</td></tr>)}</tbody></table></div>}</Card>
  </div>}</Loaded>;
}
