"use client";
import { ChevronDown, CircleAlert, CircleCheck, CornerDownRight, ExternalLink, Link2, Plus } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { num, send, useApi, useSite, when, type Site } from "@/lib";
import { healthOf, SiteTree } from "@/site-tree";
import { Badge, Button, Card, cx, Empty, ErrorNote, Loaded, PageHeader, Tabs } from "@/ui";

interface Fix { status: string; error: string | null }
interface Missing { title: string; keyword: string; kind: string; why: string; state: string | null }
interface Topic { name: string; about: string; main: string | null; pages: string[]; links: { up: string[]; down: string[] }; linkFix: Fix | null; missing: Missing[] }
interface Clash { pages: string[]; keep: string; search: string; why: string; fix: Fix | null }
interface Check { score: number; parts: Record<string, number>; verdict: string; problems: { text: string; quote: string }[]; missing: string[]; checkedAt: string }
export interface Row { path: string; url: string; title: string | null; words: number; other: boolean; topic: string | null; keyword: string | null; fromGoogle: boolean; google: { impressions: number; clicks: number; position: number } | null; linked: number | null; clicks: number | null; from: string | null; basics: { ok: boolean; text: string }[]; improving: string | null; check: Check | null }
export interface View { host: string; plannedAt: string | null; crawledAt: string | null; leftOut: number; searched: boolean; topics: Topic[]; clashes: Clash[]; pages: Row[]; runs: { agent: string; status: string; summary: string | null; startedAt: string }[] }

const STATES: Record<string, [string, "good" | "warn" | "bad" | "plain"]> = { writing: ["Writing", "plain"], preparing: ["Preparing", "plain"], pending: ["Waiting for you", "warn"], waiting: ["Waiting for you", "warn"], ready: ["Draft ready", "warn"], merged: ["Live", "good"], published: ["Live", "good"] };
const State = ({ s }: { s: string }) => { const [label, tone] = STATES[s] ?? [s, "plain"]; return <Badge tone={tone}>{label}</Badge>; };
const toneOf = (n: number) => (n >= 75 ? "good" : n >= 65 ? "warn" : "bad");
const Score = ({ n }: { n: number | null }) => n === null ? <span className="text-faint">-</span> : <Badge tone={toneOf(n)}><span className="tabular-nums">{n}</span></Badge>;
const name = (path: string) => path || "/";
const Out = ({ url, children }: { url: string; children: React.ReactNode }) => <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-gold hover:underline [overflow-wrap:anywhere]">{children}<ExternalLink size={12} className="shrink-0" /></a>;
const average = (l: Row[]) => { const s = l.flatMap((p) => p.check?.score ?? []); return s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : null; };

/** A button that asks for work, says why when that is not possible, and then shows how far the work is. */
function Ask({ label, state, run }: { label: string; state?: string | null; run: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  if (state && STATES[state]) return <State s={state} />;
  return <div className="flex shrink-0 flex-col items-end gap-1"><Button busy={busy} onClick={async () => { setBusy(true); setError(""); try { await run(); } catch (e) { setError((e as Error).message); } setBusy(false); }}>{label}</Button>{error && <p role="alert" className="max-w-64 text-right text-xs text-bad">{error}</p>}</div>;
}

function TopicCard({ t, rows, home, site, reload, first, searched }: { searched: boolean; t: Topic; rows: Map<string, Row>; home: string; site: string; reload: () => Promise<unknown>; first: boolean }) {
  const [open, setOpen] = useState(first), [all, setAll] = useState(false);
  const pages = t.pages.flatMap((p) => rows.get(p) ?? []), score = average(pages), rest = pages.filter((p) => p.path !== t.main).sort((a, b) => (b.google?.impressions ?? 0) - (a.google?.impressions ?? 0)), shown = all ? rest : rest.slice(0, 8), main = t.main === null ? null : rows.get(t.main);
  const line = (p: Row) => <li key={p.path} className="flex items-start justify-between gap-4 py-2"><div className="min-w-0"><p className="[overflow-wrap:anywhere]"><Out url={p.url}>{name(p.path)}</Out></p>{p.keyword && <p className="text-xs text-faint">{p.keyword}{p.google && `, position ${num(p.google.position, 0)}`}</p>}</div><Score n={p.check?.score ?? null} /></li>;
  return <section className="rounded-xl border border-line bg-card">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-4 px-5 py-4 text-left hover:bg-raised/50">
      <span className="min-w-0 flex-1"><span className="block font-semibold [overflow-wrap:anywhere]">{t.name}</span><span className="block text-muted">{t.about}</span></span>
      <span className="hidden shrink-0 text-xs text-muted sm:block">{pages.length} {pages.length === 1 ? "page" : "pages"}</span>{t.missing.length > 0 && <span className="hidden sm:block"><Badge tone="warn">{t.missing.length} missing</Badge></span>}{score !== null && <Score n={score} />}
      <ChevronDown size={16} className={cx("shrink-0 text-faint transition-transform", open && "rotate-180")} /></button>
    {open && <div className="grid gap-x-8 gap-y-6 border-t border-line px-5 py-5 lg:grid-cols-2">
      <div className="min-w-0"><h3 className="mb-1 font-medium">Main page</h3>{main ? <ul>{line(main)}</ul> : <p className="py-2 text-muted">{t.pages.length ? "No page leads this topic yet." : "Your website has no page about this yet."}</p>}
        {rest.length > 0 && <><h3 className="mb-1 mt-4 font-medium">Pages that support it</h3><ul className="divide-y divide-line">{shown.map(line)}</ul>{rest.length > 8 && <button type="button" onClick={() => setAll(!all)} className="mt-2 text-gold hover:underline">{all ? "Show fewer" : `Show all ${rest.length}`}</button>}</>}</div>
      <div className="min-w-0 space-y-6">
        {t.missing.length > 0 && <div><h3 className="mb-1 font-medium">Missing pages</h3><ul className="divide-y divide-line">{t.missing.map((m) => <li key={m.title} className="flex items-start justify-between gap-4 py-3"><div className="flex min-w-0 gap-2.5"><Plus size={16} className="mt-0.5 shrink-0 text-warn" /><div className="min-w-0"><p className="font-medium [overflow-wrap:anywhere]">{m.title}</p><p className="mt-0.5 text-muted">{m.why}</p><p className="mt-0.5 text-xs text-faint">Search: {m.keyword}</p></div></div><Ask label="Write it" state={m.state} run={async () => { await send("POST", "articles", { site, topic: m.title, keyword: m.keyword, kind: m.kind }); await reload(); }} /></li>)}</ul></div>}
        {t.main !== null && (t.links.up.length > 0 || t.links.down.length > 0 || t.linkFix) && <div><h3 className="mb-1 font-medium">Links inside this topic</h3><div className="flex items-start justify-between gap-4 py-2"><div className="flex min-w-0 gap-2.5"><Link2 size={16} className="mt-0.5 shrink-0 text-muted" /><div className="space-y-1 text-muted"><p>{t.links.up.length ? `${t.links.up.length} of ${rest.length} pages do not link to the main page in their text.` : "Every page links to the main page."}</p>{t.links.down.length > 0 && <p>The main page does not link to {t.links.down.length} of them.</p>}</div></div>{t.links.up.length > 0 && <Ask label="Add links" state={t.linkFix?.status} run={async () => { await send("POST", "structure/links", { site, topic: t.name }); await reload(); }} />}</div>
          {t.links.up.length > 0 && <details className="text-xs text-muted"><summary className="cursor-pointer">Which pages</summary><ul className="mt-1.5 space-y-1">{t.links.up.map((p) => <li key={p}><Out url={rows.get(p)?.url ?? home + p}>{name(p)}</Out></li>)}</ul></details>}</div>}
        {searched && !t.missing.length && !t.links.up.length && !t.links.down.length && <p className="flex items-center gap-2 text-good"><CircleCheck size={16} />This topic is complete.</p>}
      </div></div>}
  </section>;
}

const PARTS: [string, string][] = [["answers", "Answers the search"], ["depth", "Detail"], ["clarity", "Clear to read"], ["original", "Own value"]];
export function PageDetail({ p, site, reload, narrow }: { p: Row; site: string; reload: () => Promise<unknown>; narrow?: boolean }) {
  const c = p.check, facts: [string, string][] = [["Its one search", p.keyword ?? "-"], ["Shown in Google", p.google ? `${num(p.google.impressions)} ${p.google.impressions === 1 ? "time" : "times"}, position ${num(p.google.position, 0)}` : "Not yet"], ["Clicks from Google", num(p.google?.clicks ?? 0)], ["From the home page", p.clicks === null ? "Not known" : p.clicks === 1 ? "1 click" : `${p.clicks} clicks`], ["Links from other texts", p.linked === null ? "-" : num(p.linked)], ["Topic", p.topic ?? "-"]];
  return <div className={cx("grid gap-6", !narrow && "py-2 lg:grid-cols-[1fr_16rem]")}><div className="min-w-0 space-y-4">
      {narrow && <dl className="space-y-1.5">{facts.map(([k, x]) => <div key={k} className="flex justify-between gap-4"><dt className="shrink-0 text-muted">{k}</dt><dd className="text-right [overflow-wrap:anywhere]">{x}</dd></div>)}</dl>}
      <p><Out url={p.url}>Open the page</Out></p>
      {c ? <><p className="max-w-3xl">{c.verdict}</p>
        {c.problems.length > 0 && <div><h4 className="mb-1.5 font-medium">What is wrong</h4><ul className="space-y-2">{c.problems.map((x) => <li key={x.text} className="flex max-w-3xl gap-2"><CircleAlert size={15} className="mt-0.5 shrink-0 text-bad" /><span>{x.text}<span className="mt-0.5 block text-xs text-faint">&ldquo;{x.quote}&rdquo;</span></span></li>)}</ul></div>}
        {c.missing.length > 0 && <div><h4 className="mb-1.5 font-medium">What visitors still miss</h4><ul className="max-w-3xl space-y-1.5">{c.missing.map((x) => <li key={x} className="flex gap-2"><Plus size={15} className="mt-0.5 shrink-0 text-warn" />{x}</li>)}</ul></div>}
        {!c.problems.length && !c.missing.length && p.basics.every((b) => b.ok) && <p className="flex items-center gap-2 text-good"><CircleCheck size={16} />Nothing to change.</p>}
        <p className="text-xs text-faint">Checked {when(c.checkedAt)}. The score is an AI&apos;s opinion plus measured rules, and not a number from Google.</p></> : <p className="text-muted">{p.other ? "Legal, contact and account pages do not answer a search, so they get no score." : "This page has not been read yet. RankPilot reads 20 pages a day, the most shown in Google first."}</p>}
      {!p.other && (!!c?.problems.length || !!c?.missing.length || p.basics.some((b) => !b.ok)) && <div className="flex flex-wrap items-center gap-3"><Ask label="Fix this page" state={p.improving} run={async () => { await send("POST", "articles", { site, kind: "improve", page: p.url, topic: `Solve what the content check found on ${p.path || "the home page"}`.slice(0, 200), keyword: p.keyword?.slice(0, 100), points: c?.missing ?? [] }); await reload(); }} /><p className="text-xs text-faint">Rewrites the wrong parts, adds what is missing and sets the title, headings and searches. You approve it before it goes live.</p></div>}</div>
      <div className="space-y-4">{c && <dl className="space-y-1.5">{PARTS.map(([k, l]) => <div key={k} className="flex justify-between gap-3"><dt className="text-muted">{l}</dt><dd className="tabular-nums">{num(c.parts[k], 1)} / 10</dd></div>)}</dl>}
        <ul className="space-y-1 text-xs">{p.basics.map((b) => <li key={b.text} className="flex gap-1.5">{b.ok ? <CircleCheck size={14} aria-label="Good" className="mt-px shrink-0 text-good" /> : <CircleAlert size={14} aria-label="Improve" className="mt-px shrink-0 text-warn" />}<span className="text-muted">{b.text}</span></li>)}</ul></div></div>;
}

function PageLine({ p, site, reload }: { p: Row; site: string; reload: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false), c = p.check;
  return <><tr><td className="max-w-md"><button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-start gap-2 text-left hover:text-gold"><ChevronDown size={14} className={cx("mt-1 shrink-0 text-faint transition-transform", !open && "-rotate-90")} /><span className="min-w-0"><span className="block font-medium [overflow-wrap:anywhere]">{name(p.path)}</span>{p.title && <span className="block text-xs text-faint [overflow-wrap:anywhere]">{p.title}</span>}</span></button></td>
    <td>{p.keyword ?? <span className="text-faint">-</span>}{p.fromGoogle && <span className="block text-xs text-faint">From Google</span>}</td><td className="text-muted">{p.topic ?? "-"}</td><td className="num">{num(p.google?.impressions ?? 0)}</td><td className="num">{p.linked ?? "-"}</td><td className="num">{p.improving && STATES[p.improving] ? <State s={p.improving} /> : c ? <Score n={c.score} /> : <span className="whitespace-nowrap text-xs text-faint">{p.other ? "Not needed" : "Waiting"}</span>}</td></tr>
    {open && <tr><td colSpan={6} className="!bg-raised/40"><PageDetail p={p} site={site} reload={reload} /></td></tr>}</>;
}

type Show = "all" | "weak" | "wrong" | "alone" | "waiting";
function Pages({ v, site, reload }: { v: View; site: string; reload: () => Promise<unknown> }) {
  const [show, setShow] = useState<Show>("all"), [topic, setTopic] = useState(""), [text, setText] = useState(""), [max, setMax] = useState(50);
  const is: Record<Show, (p: Row) => boolean> = { all: () => true, weak: (p) => !!p.check && p.check.score < 65, wrong: (p) => !!p.check?.problems.length, alone: (p) => p.linked === 0 && !p.other && p.path !== "", waiting: (p) => !p.check && !p.other };
  const list = v.pages.filter((p) => is[show](p) && (!topic || p.topic === topic) && (!text || `${p.path} ${p.title} ${p.keyword}`.toLowerCase().includes(text.toLowerCase()))).sort((a, b) => (a.check?.score ?? 101) - (b.check?.score ?? 101) || (b.google?.impressions ?? 0) - (a.google?.impressions ?? 0));
  const count = (s: Show) => v.pages.filter(is[s]).length;
  return <Card><div className="flex flex-wrap gap-3 border-b border-line p-4">
    <input className="input min-w-48 flex-1" type="search" aria-label="Find a page" placeholder="Find a page or keyword" value={text} onChange={(e) => setText(e.target.value)} />
    <select className="input !w-auto max-w-full" aria-label="Which pages" value={show} onChange={(e) => setShow(e.target.value as Show)}>{([["all", "All pages"], ["weak", "Weak pages"], ["wrong", "With mistakes in the text"], ["alone", "No links from other texts"], ["waiting", "Not checked yet"]] as const).map(([k, l]) => <option key={k} value={k}>{l} ({count(k)})</option>)}</select>
    {v.topics.length > 0 && <select className="input !w-auto max-w-full" aria-label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)}><option value="">All topics</option>{v.topics.filter((t) => t.pages.length).map((t) => <option key={t.name}>{t.name}</option>)}</select>}</div>
    {!list.length ? <Empty title="No page matches" /> : <><div className="overflow-x-auto"><table className="table"><thead><tr><th>Page</th><th>Its one search</th><th>Topic</th><th className="num">Shown in Google</th><th className="num">Linked from</th><th className="num">Score</th></tr></thead><tbody>{list.slice(0, max).map((p) => <PageLine key={p.path} p={p} site={site} reload={reload} />)}</tbody></table></div>{list.length > max && <div className="border-t border-line p-3 text-center"><Button onClick={() => setMax(max + 100)}>Show more ({list.length - max})</Button></div>}</>}
  </Card>;
}

function Clashes({ v, rows, site, reload }: { v: View; rows: Map<string, Row>; site: string; reload: () => Promise<unknown> }) {
  if (!v.searched) return <Card><Empty title="Not checked yet">The next plan looks for pages that compete with each other.</Empty></Card>;
  if (!v.clashes.length) return <Card><Empty title="No pages compete with each other">Every page answers its own search.</Empty></Card>;
  return <Card><p className="max-w-4xl px-5 pt-4 text-muted">When two pages answer the same search, Google has to choose and both can rank lower. Make them different rewrites the title and start of the other pages. No page is deleted or moved.</p><ul className="divide-y divide-line">{v.clashes.map((c) => <li key={c.search} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4 sm:flex-nowrap"><div className="min-w-0 space-y-1.5"><h3 className="font-semibold">{c.search}</h3><p className="max-w-3xl text-muted">{c.why}</p><ul className="space-y-1">{[c.keep, ...c.pages.filter((p) => p !== c.keep)].map((p) => <li key={p} className="flex flex-wrap items-center gap-2">{p !== c.keep && <CornerDownRight size={14} className="text-faint" />}<Out url={rows.get(p)!.url}>{name(p)}</Out>{p === c.keep && <Badge tone="good">Keeps this search</Badge>}</li>)}</ul></div><Ask label="Make them different" state={c.fix?.status} run={async () => { await send("POST", "structure/clash", { site, search: c.search }); await reload(); }} /></li>)}</ul></Card>;
}

function Board({ site }: { site: Site }) {
  const q = useApi<View>(`structure?site=${site.id}`, { refreshInterval: 6000 }), asked = useSearchParams().get("tab");
  const [tab, setTab] = useState<"tree" | "topics" | "pages" | "clashes">(asked === "pages" || asked === "clashes" || asked === "topics" ? asked : "tree"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const rows = useMemo(() => new Map((q.data?.pages ?? []).map((p) => [p.path, p])), [q.data]), reload = () => q.mutate();
  const running = q.data?.runs.find((r) => r.status === "running");
  const run = async () => { setBusy(true); setError(""); try { const r = await Promise.all(["content", "architect"].map((agent) => send<{ started: number }>("POST", "agents/run", { site: site.id, agent }))); if (!r.some((x) => x.started)) throw new Error("A check is already running for this website"); await reload(); } catch (e) { setError((e as Error).message); } setBusy(false); };
  return <><PageHeader title="Website Structure" text={`How the pages of ${site.name} belong together, how good each one is, and what is missing.`}><Button kind="primary" busy={busy || !!running} onClick={run}>{running ? (running.agent === "content" ? "Reading pages" : "Planning") : "Check 20 more pages"}</Button></PageHeader>
    {error && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
    <Loaded q={q}>{(v) => {
      if (!v.pages.length) return <Card><Empty title="The website has not been read yet">Press Check everything now on Today&apos;s Work first.</Empty></Card>;
      const useful = v.pages.filter((p) => !p.other), done = useful.filter((p) => p.check), score = average(useful), toFix = useful.filter((p) => healthOf(p) !== "good").length, failed = v.runs.filter((r) => r.status === "failed");
      return <div className="space-y-6">
        {failed.map((r) => <ErrorNote key={r.agent}>{r.agent === "content" ? "The content check" : "The plan"} did not finish: {r.summary}</ErrorNote>)}
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">{([["Pages", num(v.pages.length), v.crawledAt ? `Read ${when(v.crawledAt)}` : ""], ["Pages to improve", num(toFix), `No problem found on ${num(useful.length - toFix)} so far`], ["Shown in Google", `${v.pages.filter((p) => p.google).length} / ${v.pages.length}`, "In the last 28 days"], ["Average score", score === null ? "-" : `${score} / 100`, done.length ? `${done.length} of ${useful.length} pages checked` : "The content check has not run yet"]] as const).map(([l, x, s]) => <div key={l} className="bg-card px-5 py-4"><dt className="text-muted">{l}</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{x}</dd><dd className="mt-0.5 text-xs text-faint">{s}</dd></div>)}</dl>
        <div><Tabs value={tab} onChange={setTab} items={[["tree", "Site tree"], ["topics", `Topics (${v.topics.length})`], ["pages", `All pages (${v.pages.length})`], ["clashes", `Competing pages (${v.clashes.length})`]]} />
          {tab === "tree" ? <SiteTree v={v} detail={(p) => <PageDetail key={p.path} p={p} site={site.id} reload={reload} narrow />} /> : tab === "pages" ? <Pages v={v} site={site.id} reload={reload} /> : tab === "clashes" ? <Clashes v={v} rows={rows} site={site.id} reload={reload} /> : !v.topics.length ? <Card><Empty title="The structure is not planned yet">Press Check 20 more pages. The plan is made at the same time.</Empty></Card> : <div className="space-y-3">{v.topics.map((t, i) => <TopicCard key={t.name} searched={v.searched} t={t} rows={rows} home={new URL(v.pages[0].url).origin} site={site.id} reload={reload} first={i === 0} />)}{v.leftOut > 0 && <p className="text-muted">{v.leftOut} pages are not in a topic, because the plan covers the first 400.</p>}</div>}</div>
      </div>; }}</Loaded></>;
}

export function StructurePage() {
  const { site } = useSite(), q = useApi<Site[]>("websites");
  return <Loaded q={q}>{(l) => { const w = l.find((x) => x.id === site) ?? (l.length === 1 ? l[0] : null); return w ? <Board key={w.id} site={w} /> : <><PageHeader title="Website Structure" /><Card><Empty title="Choose one website first">Use the website switcher at the top of the menu.</Empty></Card></>; }}</Loaded>;
}
