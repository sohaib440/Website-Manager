"use client";
import { Check, ChevronDown, ChevronRight, CircleAlert, CircleCheck, Clock, ExternalLink, FileText, Hammer, Loader2, Minus, Plug, TrendingDown, Undo2, Wrench } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { num, pathOf, send, useApi, useSite, when, type Site } from "@/lib";
import { Badge, Button, Card, cx, Empty, ErrorNote, Loaded, PageHeader } from "@/ui";

interface Step { agent: string; name: string; status: string; summary: string | null; startedAt: string }
interface Service { id: string; name: string; text: string; needs: "page" | "tool" | "business"; seenOn: string[]; status: "asked" | "yes" }
interface Waiting { id: string; kind: string; title: string; summary: string | null; createdAt: string; draft: boolean }
interface Work { id: string; type: "fix" | "page"; topic: "drop" | "setup" | null; title: string; reason: string | null; state: string; error: string | null; createdAt: string }
interface Competitor { id: string; domain: string; rank: number; position: number; url: string; searches: string[]; services: { url: string; text: string }[]; newPages: { url: string; title: string; foundAt: string }[]; error: string | null; checkedAt: string | null }
interface Chance { kind: "title" | "content"; query: string; page: string; clicks: number; impressions: number; position: number }
interface Today { running: boolean; steps: Step[]; services: Service[]; waiting: Waiting[]; work: Work[]; competitors: Competitor[]; chances: Chance[]; serpapi: boolean }

const Out = ({ url, children }: { url: string; children: React.ReactNode }) => <a href={url} target="_blank" rel="noreferrer" title={url} className="inline-flex items-center gap-1 text-gold hover:underline [overflow-wrap:anywhere]">{children}<ExternalLink size={12} className="shrink-0" /></a>;
const host = (u: string) => new URL(u).hostname.replace(/^www\./, "");
const NEEDS = { page: "New page", tool: "Working tool", business: "Real service" };
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** One line in a list: an icon, what it is, and what the owner can press. */
function Row({ icon: Icon, tone = "text-muted", title, badge, children, action }: { icon: typeof Check; tone?: string; title: string; badge?: React.ReactNode; children?: React.ReactNode; action?: React.ReactNode }) {
  return <li className="flex flex-wrap items-start gap-x-4 gap-y-3 px-5 py-4 sm:flex-nowrap"><span className={cx("grid size-9 shrink-0 place-items-center rounded-lg bg-raised", tone)}><Icon size={17} aria-hidden /></span>
    <div className="min-w-0 flex-1 basis-52"><h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium [overflow-wrap:anywhere]">{title}{badge}</h3>{children && <div className="mt-0.5 max-w-3xl text-muted [overflow-wrap:anywhere]">{children}</div>}</div>{action && <div className="flex shrink-0 gap-2 self-center">{action}</div>}</li>;
}
const LINK = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-line px-3 py-1.5 font-medium hover:bg-raised";

function Question({ s, done }: { s: Service; done: () => void }) {
  const [busy, setBusy] = useState(""), [error, setError] = useState("");
  const answer = async (yes: boolean) => { setBusy(yes ? "yes" : "no"); setError(""); try { await send("POST", `services/${s.id}`, { yes }); done(); } catch (e) { setError((e as Error).message); } setBusy(""); };
  return <Row icon={s.needs === "tool" ? Hammer : FileText} title={`Do you want this: ${s.name}?`} badge={<Badge>{NEEDS[s.needs]}</Badge>} action={<><Button kind="primary" busy={busy === "yes"} disabled={!!busy} onClick={() => answer(true)}>{s.needs === "tool" ? "Yes, build it" : "Yes, make its page"}</Button><Button busy={busy === "no"} disabled={!!busy} onClick={() => answer(false)}>No</Button></>}>
    {s.text}{s.needs === "business" && " Say yes only if you really offer it."}<OfferedBy s={s} />{error && <ErrorNote>{error}</ErrorNote>}</Row>;
}
const OfferedBy = ({ s }: { s: Service }) => <p className="mt-1 flex flex-wrap gap-x-3 text-xs"><span className="text-faint">Offered by</span>{s.seenOn.map((u) => <Out key={u} url={u}>{host(u)}</Out>)}</p>;

const KIND: Record<string, [typeof Check, string]> = { fix: [Wrench, "Fix"], article: [FileText, "Page"], tool: [Hammer, "New tool"], rollback: [Undo2, "Undo"] };
const FIRST = 5;
/** Everything only the owner can do, the most important first. */
function YourTurn({ d, withSite, reload }: { d: Today; withSite: (p: string) => string; reload: () => void }) {
  const [all, setAll] = useState(false), asked = d.services.filter((s) => s.status === "asked"), shown = all ? d.waiting : d.waiting.slice(0, FIRST);
  const drop = d.work.some((w) => w.topic === "drop" && w.state === "failed"), off = ([["analytics", "Google Analytics", "Shows how many people visit and what they look at."], ["revenue", "Google AdSense", "Shows what your adverts earn."]] as const).filter(([a]) => d.steps.some((s) => s.agent === a && /not connected/.test(s.summary ?? "")));
  const total = d.waiting.length + asked.length + off.length + (drop ? 1 : 0);
  return <div id="your-turn" className="scroll-mt-20"><Card title={total ? `Your turn: ${plural(total, "thing")} to do` : "Your turn"} action={d.waiting.length > 0 && <Link href={withSite("/approvals")} className="text-gold">Open Approvals</Link>}>
    {!total ? <Empty title="You are all caught up">RankPilot needs nothing from you now.</Empty> : <ul className="divide-y divide-line">
      {drop && <Row icon={TrendingDown} tone="text-bad" title="Your visitors from Google dropped" badge={<Badge tone="bad">Most important</Badge>} action={<a href="https://search.google.com/search-console/manual-actions" target="_blank" rel="noreferrer" className={LINK}>Open Manual actions<ExternalLink size={13} aria-hidden /></a>}>Changing code cannot solve this. First see in Search Console whether Google has given your website a penalty.</Row>}
      {asked.map((s) => <Question key={s.id} s={s} done={reload} />)}
      {shown.map((w) => { const [Icon, label] = KIND[w.kind] ?? KIND.fix; return <Row key={w.id} icon={Icon} tone="text-warn" title={w.title} badge={<Badge>{label}</Badge>} action={<Link href={withSite(w.kind === "article" ? `/content/writer?read=${w.id}` : "/approvals")} className={LINK}>{w.draft ? "Read draft" : w.kind === "article" ? "Read and decide" : "Review"}</Link>}>{w.summary && w.kind !== "article" && <p className="line-clamp-2">{w.summary}</p>}<p className="text-xs text-faint">{w.draft ? "Draft is written but not added to your website code yet" : "Waiting for your approval"}, since {when(w.createdAt)}</p></Row>; })}
      {d.waiting.length > FIRST && <li><button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="flex w-full items-center justify-center gap-1.5 px-5 py-3 font-medium text-gold hover:bg-raised/50">{all ? "Show fewer" : `Show ${num(d.waiting.length - FIRST)} more waiting for you`}<ChevronDown size={15} aria-hidden className={cx(all && "rotate-180")} /></button></li>}
      {off.map(([id, name, why]) => <Row key={id} icon={Plug} title={`Connect ${name}`} badge={<Badge>Optional</Badge>} action={<Link href={`/system/seo-tools?tool=${id === "revenue" ? "adsense" : "analytics"}`} className={LINK}>Connect</Link>}>{why}</Row>)}
    </ul>}</Card></div>;
}

/** Ideas the owner said yes to. They are built one after another. */
function Queue({ d }: { d: Today }) {
  const list = d.services.filter((s) => s.status === "yes"); if (!list.length) return null;
  const tools = d.waiting.filter((w) => w.kind === "tool").length, held = tools >= 2 && list.some((s) => s.needs === "tool");
  return <Card title={`Next to be built: ${num(list.length)}`}><p className="max-w-4xl px-5 pt-4 text-muted">You said yes to these. RankPilot builds them one by one and tests each on a copy of your website. You approve it before it goes live.</p>
    {held && <p className="mx-5 mt-3 flex items-start gap-2 rounded-lg bg-warn/10 px-3 py-2 text-warn"><Clock size={16} aria-hidden className="mt-0.5 shrink-0" /><span>On hold: {plural(tools, "finished tool")} must be approved or rejected before the next one starts.</span></p>}
    <ol className="grid gap-3 p-5 md:grid-cols-2 xl:grid-cols-3">{list.map((s, i) => <li key={s.id} className="flex min-w-0 gap-3 rounded-lg border border-line p-4"><span className="w-5 shrink-0 font-semibold tabular-nums text-faint">{i + 1}</span><div className="min-w-0"><h3 className="font-medium">{s.name}</h3><p className="mt-0.5 text-muted">{s.text}</p><OfferedBy s={s} /></div></li>)}</ol></Card>;
}

const STATES: Record<string, [string, "good" | "warn" | "bad" | "plain"]> = { writing: ["Writing", "plain"], preparing: ["Preparing", "plain"], pending: ["Waiting for you", "warn"], waiting: ["Waiting for you", "warn"], ready: ["Draft ready", "warn"], merged: ["Live", "good"], published: ["Live", "good"], rejected: ["Rejected", "plain"], failed: ["Not solved", "bad"] };
/** The newest try of each piece of work. Tries for the same thing count as one. */
function results(work: Work[]) {
  const out = new Map<string, Work & { tries: number }>();
  for (const w of work) { if (w.topic === "setup") continue; const k = w.topic ?? w.title, old = out.get(k); if (old) old.tries++; else out.set(k, { ...w, title: w.topic === "drop" ? "Find out why visitors dropped" : w.title, tries: 1 }); }
  return [...out.values()];
}
function Results({ list }: { list: ReturnType<typeof results> }) {
  return <Card title="Work in the last 24 hours">{!list.length ? <Empty title="Nothing else in the last 24 hours">Changes that wait for you are in Your turn above. Finished work appears here.</Empty> : <ul className="divide-y divide-line">{list.map((w) => { const [label, tone] = STATES[w.state] ?? [w.state, "plain"], failed = w.state === "failed";
    return <li key={w.id} className="px-5 py-3.5"><div className="flex items-start justify-between gap-4"><p className="min-w-0 font-medium [overflow-wrap:anywhere]">{w.title}</p><Badge tone={tone}>{label}</Badge></div>
      {failed ? <><p className="mt-0.5 text-muted">{w.topic === "drop" ? "The answer is not in the code. See Your turn above." : "The AI could not make this change safely, so nothing was changed."}{w.tries > 1 && ` Tried ${w.tries} times.`}</p>{w.error && <details className="mt-1 text-xs text-faint"><summary className="cursor-pointer">What the AI said</summary><p className="mt-1.5 leading-relaxed [overflow-wrap:anywhere]">{w.error.replace(/^Needs you: /, "")}</p></details>}</> : w.reason && <p className="mt-0.5 line-clamp-2 text-muted [overflow-wrap:anywhere]" title={w.reason}>{w.reason}</p>}</li>; })}</ul>}</Card>;
}

const AREAS: [string, string[]][] = [["Your website", ["crawler", "setup", "seo", "speed", "developer"]], ["Google and Bing", ["search", "index", "bing", "analytics", "revenue"]], ["Keywords and content", ["keywords", "content", "architect", "improver", "gaps", "writer"]], ["Competitors and advice", ["competitors", "growth", "reporter"]]];
const STEP = { completed: [Check, "text-good", "Done"], failed: [CircleAlert, "text-bad", "Not solved"], running: [Loader2, "text-gold animate-spin", "Working"], skipped: [Minus, "text-faint", "Not needed now"] } as const;
function Checks({ steps }: { steps: Step[] }) {
  if (!steps.length) return <Card title="What was checked"><Empty title="Nothing was checked in the last 24 hours">Press Run now at the top, or leave RankPilot running for tonight.</Empty></Card>;
  const known = AREAS.flatMap(([, a]) => a), areas = [...AREAS, ["Other", steps.map((s) => s.agent).filter((a) => !known.includes(a))] as [string, string[]]].map(([name, ids]) => [name, steps.filter((s) => ids.includes(s.agent))] as const).filter(([, l]) => l.length);
  return <Card title="What was checked"><div className="grid gap-px overflow-hidden rounded-b-xl bg-line md:grid-cols-2">{areas.map(([name, l]) => <section key={name} className="min-w-0 bg-card p-5"><h3 className="mb-3 flex justify-between gap-3 font-semibold">{name}<span className="text-xs font-normal text-faint">{num(l.filter((s) => s.status === "completed").length)} of {num(l.length)} done</span></h3>
    <ul className="space-y-3">{l.map((s) => { const [Icon, tone, word] = STEP[s.status as keyof typeof STEP] ?? [Clock, "text-faint", s.status]; return <li key={s.agent} className="flex items-start gap-3"><Icon size={16} className={cx("mt-0.5 shrink-0", tone)} aria-label={word} /><div className="min-w-0 flex-1"><p className="flex flex-wrap justify-between gap-x-3"><span className="font-medium">{s.name}</span><span className="text-xs text-faint">{when(s.startedAt)}</span></p>{s.summary && <p className="line-clamp-2 text-muted [overflow-wrap:anywhere]" title={s.summary}>{s.summary.replace(/^Needs you: /, "")}</p>}</div></li>; })}</ul></section>)}</div></Card>;
}

function Rival({ c }: { c: Competitor }) {
  const [open, setOpen] = useState(false);
  return <li><button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-raised/50">
    <span className="w-5 shrink-0 text-right font-semibold tabular-nums text-faint">{c.rank}</span>
    <span className="min-w-0 flex-1"><span className="block font-medium [overflow-wrap:anywhere]">{c.domain}</span><span className="block text-xs text-faint [overflow-wrap:anywhere]">Best place {c.position} for {c.searches.join(", ")}</span></span>
    {c.newPages.length > 0 ? <Badge tone="warn">{c.newPages.length} new</Badge> : c.error ? <Badge>Not readable</Badge> : <span className="text-xs text-faint">Nothing new</span>}<ChevronDown size={16} className={cx("shrink-0 text-faint transition-transform", open && "rotate-180")} /></button>
    {open && <div className="space-y-3 px-5 pb-4 pl-14"><p className="flex flex-wrap gap-x-3 text-xs text-faint"><Out url={c.url}>Its page in Google</Out><span>Checked {when(c.checkedAt)}</span></p>
      {c.error && <p className="text-muted">{c.error}</p>}
      {c.newPages.length > 0 && <div><p className="mb-1 font-medium">New in the last 30 days</p><ul className="space-y-1">{c.newPages.map((p) => <li key={p.url}><Out url={p.url}>{p.title}</Out> <span className="text-xs text-faint">{when(p.foundAt)}</span></li>)}</ul></div>}
      {c.services.length > 0 && <div><p className="mb-1.5 font-medium">In its menu</p><p className="flex flex-wrap gap-1.5">{c.services.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="rounded-md bg-raised px-2 py-0.5 text-xs text-muted hover:text-text">{l.text}</a>)}</p></div>}</div>}
  </li>;
}

function Day({ site, withSite }: { site: Site; withSite: (p: string) => string }) {
  const q = useApi<Today>(`today?site=${site.id}`, { refreshInterval: 5000 });
  const next = useApi<{ nextNightlyRun: number | null }>("system").data?.nextNightlyRun;
  return <><PageHeader title="Today's Work" text={`What RankPilot did for ${site.name} in the last 24 hours, and what it needs from you.`}></PageHeader>
    <Loaded q={q}>{(d) => { const work = results(d.work), fresh = d.competitors.reduce((a, c) => a + c.newPages.length, 0), count = (s: string) => d.steps.filter((x) => x.status === s).length, last = d.steps.map((s) => s.startedAt).sort().at(-1), live = work.filter((w) => STATES[w.state]?.[0] === "Live").length, failed = work.filter((w) => w.state === "failed").length;
      const [Icon, tone, title] = d.running ? [Loader2, "text-gold", "RankPilot is checking your website"] as const : d.steps.length ? [CircleCheck, "text-good", "The check is finished"] as const : [Clock, "text-faint", "No check in the last 24 hours"] as const;
      return <div className="space-y-6">
        <section className="overflow-hidden rounded-xl border border-line bg-card"><div className="flex items-start gap-4 p-5 sm:items-center"><span className={cx("grid size-12 shrink-0 place-items-center rounded-full bg-raised", tone)}><Icon size={24} aria-hidden className={cx(d.running && "animate-spin")} /></span><div className="min-w-0"><h2 className="text-lg font-semibold">{title}</h2><p className="text-muted">{d.steps.length > 0 && <>{plural(count("completed"), "check")} done{count("skipped") > 0 && `, ${num(count("skipped"))} not needed now`}{count("failed") > 0 && `, ${num(count("failed"))} not solved`}. Last one {when(last)}. </>}{next && `Next daily check ${when(next)}.`}</p></div></div>
          <dl className="grid grid-cols-2 gap-px border-t border-line bg-line lg:grid-cols-4">{([["Waiting for your decision", d.waiting.length, "Fixes, pages and tools", d.waiting.length > 0 ? "text-warn" : ""], ["Went live", live, "In the last 24 hours", ""], ["Not solved", failed, "Nothing was changed", ""], ["New competitor pages", fresh, "In the last 30 days", ""]] as const).map(([l, v, note, ink]) => <div key={l} className="bg-card px-5 py-4"><dt className="text-muted">{l}</dt><dd className={cx("mt-1 text-2xl font-semibold tabular-nums", ink)}>{num(v)}</dd><p className="text-xs text-faint">{note}</p></div>)}</dl></section>
        <YourTurn d={d} withSite={withSite} reload={() => q.mutate()} />
        <Results list={work.filter((w) => STATES[w.state]?.[1] !== "warn")} />
        <Queue d={d} />
        <Checks steps={d.steps} />
        <Rivals list={d.competitors} serpapi={d.serpapi} />
        <Card title="Searches close to the top">{!d.chances.length ? <p className="max-w-4xl px-5 py-4 text-muted">None yet. Searches appear here when Google shows your page at positions 5 to 20, or shows it often without clicks.</p> : <div className="overflow-x-auto"><table className="table"><thead><tr><th>Search</th><th>Your page</th><th className="num">Position</th><th className="num">Impressions</th><th className="num">Clicks</th><th>What helps</th></tr></thead><tbody>{d.chances.map((c) => <tr key={c.page}><td>{c.query}</td><td><Out url={c.page}>{pathOf(c.page)}</Out></td><td className="num">{num(c.position, 1)}</td><td className="num">{num(c.impressions)}</td><td className="num">{num(c.clicks)}</td><td>{c.kind === "title" ? "A clearer title" : "Better content"}</td></tr>)}</tbody></table></div>}</Card>
        <p className="text-xs text-faint"><Link href={withSite("/structure")} className="inline-flex items-center text-gold">See the structure of your website<ChevronRight size={13} aria-hidden /></Link></p>
      </div>; }}</Loaded></>;
}

function Rivals({ list, serpapi }: { list: Competitor[]; serpapi: boolean }) {
  return <Card title="Top 10 competitors in Google">{!list.length ? <Empty title="No competitors found yet">{serpapi ? "They appear after the next check." : <>RankPilot reads Google&apos;s top 10 through SerpApi. <Link className="text-gold" href="/system/seo-tools">Connect it in SEO Tools</Link>.</>}</Empty> : <div className="grid gap-px overflow-hidden rounded-b-xl bg-line xl:grid-cols-2">{[list.slice(0, Math.ceil(list.length / 2)), list.slice(Math.ceil(list.length / 2))].filter((l) => l.length).map((l, i) => <ol key={i} start={i ? Math.ceil(list.length / 2) + 1 : 1} className="min-w-0 divide-y divide-line bg-card">{l.map((c) => <Rival key={c.id} c={c} />)}</ol>)}</div>}</Card>;
}

function useOneSite() { const { site, withSite } = useSite(), q = useApi<Site[]>("websites"); return { q, withSite, pick: (l: Site[]) => l.find((x) => x.id === site) ?? (l.length === 1 ? l[0] : null) }; }
export function TodayPage() {
  const { q, withSite, pick } = useOneSite();
  return <Loaded q={q}>{(l) => { const w = pick(l); return w ? <Day key={w.id} site={w} withSite={withSite} /> : <><PageHeader title="Today's Work" /><Card><Empty title="Choose one website first">Use the website switcher at the top of the menu.</Empty></Card></>; }}</Loaded>;
}
/** The same list on the Competitors page. */
export function TopCompetitors() {
  const { q, pick } = useOneSite();
  return <Loaded q={q}>{(l) => { const w = pick(l); return w ? <TopFor id={w.id} /> : <Card><Empty title="Choose one website first">Use the website switcher at the top of the menu.</Empty></Card>; }}</Loaded>;
}
function TopFor({ id }: { id: string }) { const q = useApi<Today>(`today?site=${id}`); return <Loaded q={q}>{(d) => <Rivals list={d.competitors} serpapi={d.serpapi} />}</Loaded>; }
