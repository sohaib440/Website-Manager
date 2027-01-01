"use client";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { pathOf, send, useApi, useSite, when, type Site } from "@/lib";
import { Research } from "@/research";
import { WriteButton } from "@/writer";
import { Badge, Button, Card, Empty, ErrorNote, Field, Loaded } from "@/ui";

interface Gap { keyword: string; topic: string; kind: "improve-page" | "new-page"; page: string | null; missing: string[]; why: string; seenOn: string[]; priority: "high" | "medium" | "low" }
interface Report { country: string; ai: string | null; gaps: Gap[]; keywords: { keyword: string; position: number | null; mine: string | null; removed: string | null; top: { position: number; domain: string; url: string; title: string }[]; questions: string[] }[] }
interface Saved { id: string; input: string; data: Report; createdAt: string }
const Out = ({ url, children }: { url: string; children: React.ReactNode }) => <a href={url} target="_blank" rel="noreferrer" title={url} className="inline-flex items-center gap-1 text-gold hover:underline [overflow-wrap:anywhere]">{children}<ExternalLink size={12} className="shrink-0" /></a>;
const host = (u: string) => new URL(u).hostname.replace(/^www\./, "");

function Finder({ site }: { site: Site }) {
  const q = useApi<Saved[]>(`research?kind=content-gaps&site=${site.id}`);
  const run = useApi<{ run: { status: string; summary: string | null; startedAt: string } | null }>(`gaps/last?site=${site.id}`, { refreshInterval: 4000 }), lastRun = run.data?.run;
  const [pick, setPick] = useState(""), [topic, setTopic] = useState("");
  const [state, setState] = useState<{ since?: number; error?: string }>({});
  const working = lastRun?.status === "running" || (!!state.since && !(lastRun && +new Date(lastRun.startedAt) >= state.since - 2000));
  const was = useRef(false);
  useEffect(() => { if (was.current && !working) { q.mutate(); setPick(""); setState({}); } was.current = working; }, [working]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = async (t: string) => { const since = Date.now(); setState({ since }); try { const r = await send<{ started: boolean }>("POST", "gaps/run", { site: site.id, topic: t }); if (!r.started) throw new Error("A check is already running for this website. Try again when it is finished"); setTopic(""); await run.mutate(); } catch (e) { setState({ error: (e as Error).message }); } };
  return <div className="space-y-6">
    {working && <p role="status" className="text-muted">Reading the top Google results. This takes a minute or two, and you can leave this page.</p>}
    <details open={!!state.error || undefined}><summary className="cursor-pointer font-medium text-muted hover:text-text">Check something now (optional)</summary><Card className="mt-3"><form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); start(topic.trim()); }}>
      <div className="min-w-60 flex-1"><Field label="Check one topic"><input className="input" value={topic} onChange={(e) => setTopic(e.target.value)} required maxLength={100} placeholder="invoice for freelancers" /></Field></div>
      <Button kind="primary" type="submit" disabled={working}>Check topic</Button><Button busy={working} onClick={() => start("")}>{working ? "Checking" : "Check my top searches"}</Button>
      <p className="w-full text-xs text-faint">A topic uses 1 of your free SerpApi searches, your top searches use up to 8. RankPilot already checks up to 8 by itself once a week.</p>
      {(state.error || (!working && lastRun?.status === "failed")) && <div className="w-full"><ErrorNote>{state.error ?? lastRun?.summary}</ErrorNote></div>}
      {!working && !state.error && lastRun?.status === "skipped" && lastRun.summary !== "Checked less than a week ago" && <p className="w-full text-muted">{lastRun.summary}.</p>}
    </form></Card></details>
    <Loaded q={q}>{(list) => { const r = list.find((x) => x.id === pick) ?? list[0]; if (!r) return <Card><Empty title={working ? "The first check is running" : "No check yet"}>RankPilot compares your website with the pages that rank above it in the next daily run. You do not have to do anything.</Empty></Card>;
      const d = r.data; return <>
        <div className="flex flex-wrap items-center gap-3 text-xs text-faint">{list.length > 1 && <select className="input !w-auto" aria-label="Saved checks" value={r.id} onChange={(e) => setPick(e.target.value)}>{list.map((x) => <option key={x.id} value={x.id}>{x.input || "Top searches"}, {when(x.createdAt)}</option>)}</select>}<span>{r.input ? `"${r.input}"` : "Your top searches"}, {when(r.createdAt)} · Google results for {d.country}{d.ai && ` · Compared by ${d.ai}`}</span></div>
        {!d.gaps.length ? <Card><Empty title="No clear gaps found">Your pages cover what the top results cover, or their pages could not be read.</Empty></Card> : <div className="grid gap-4 xl:grid-cols-2">{d.gaps.map((g, i) => <Card key={i} className="flex flex-col"><div className="flex-1 space-y-3 p-5">
          <div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">{g.topic}</h2><p className="text-xs text-faint">Search: {g.keyword}</p></div><Badge tone={g.priority === "high" ? "warn" : "plain"}>{g.priority[0].toUpperCase() + g.priority.slice(1)} priority</Badge></div>
          <p className="text-muted">{g.why}</p>
          <div><p className="mb-1 font-medium">What to cover</p><ul className="list-disc space-y-1 pl-5 text-muted">{g.missing.map((m) => <li key={m}>{m}</li>)}</ul></div></div>
          <div className="space-y-2.5 border-t border-line px-5 py-3.5"><p><span className="text-muted">{g.page ? "Improve: " : "Needs a new page"}</span>{g.page && <Out url={g.page}>{pathOf(g.page)}</Out>}</p><p className="flex flex-wrap gap-x-3"><span className="text-muted">Covered by:</span>{g.seenOn.map((u) => <Out key={u} url={u}>{host(u)}</Out>)}</p><WriteButton site={site.id} gap={{ topic: g.topic, keyword: g.keyword, kind: g.page ? "improve" : "article", page: g.page, points: g.missing }} /></div></Card>)}</div>}
        <Card title="Searches checked"><div className="overflow-x-auto"><table className="table"><thead><tr><th>Search</th><th className="num">Your position</th><th>Websites at the top</th></tr></thead><tbody>{d.keywords.map((k) => <tr key={k.keyword}><td>{k.keyword}{k.removed && <span className="block text-xs text-warn">Your page about this was removed: {pathOf(k.removed)}</span>}</td><td className="num">{k.position ?? <span className="text-faint">Not on page one</span>}</td><td><span className="flex flex-wrap gap-x-4 gap-y-1">{k.top.map((t) => <span key={t.url}><span className="text-faint">{t.position}.</span> <Out url={t.url}>{t.domain}</Out></span>)}</span></td></tr>)}</tbody></table></div></Card>
      </>; }}</Loaded>
  </div>;
}

export function Gaps() {
  const { site } = useSite(), sites = useApi<Site[]>("websites");
  const settings = useApi<{ configured: Record<string, boolean> }>("settings");
  return <Loaded q={settings}>{(s) => <Loaded q={sites}>{(l) => {
    const w = l.find((x) => x.id === site) ?? (l.length === 1 ? l[0] : null);
    return <><p className="mb-4 max-w-3xl text-muted">Topics that the top pages in Google cover and your website does not. RankPilot checks this by itself every week, starting with your tracked keywords.</p>
      {!s.configured.serpapiKey ? <Card><Empty title="Connect SerpApi to start">It shows RankPilot who ranks at the top of Google. The free plan gives 250 searches a month. <Link className="text-gold" href="/system/seo-tools">Connect it in SEO Tools</Link>.</Empty></Card>
        : !w ? <Card><Empty title="Choose one website first">Use the website switcher at the top of the menu.</Empty></Card> : <Finder key={w.id} site={w} />}
      {s.configured.dataforseoLogin && s.configured.dataforseoPassword && <section className="mt-10"><h2 className="mb-3 font-semibold">Compare with one competitor (DataForSEO)</h2><Research kind="gaps" /></section>}</>;
  }}</Loaded>}</Loaded>;
}
