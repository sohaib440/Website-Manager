"use client";
import Link from "next/link";
import { useState } from "react";
import { num, send, useApi, useSite, when, type Named } from "@/lib";
import { Badge, Button, Card, cx, Empty, ErrorNote, Loaded, PageHeader } from "@/ui";

interface Run extends Named { ai: string | null; id: string; agent: string; status: string; summary: string | null; model: string | null; inputTokens: number; outputTokens: number; costUsd: number; startedAt: string; finishedAt: string | null; now: string | null }
interface Data { agents: { id: string; name: string; role: string; off: boolean }[]; runs: Run[]; monthSpendUsd: number }
const Status = ({ s }: { s: string }) => <Badge tone={s === "completed" ? "good" : s === "failed" ? "bad" : s === "running" ? "warn" : "plain"}>{s[0].toUpperCase() + s.slice(1)}</Badge>;

function Logs({ run }: { run: Run }) {
  const q = useApi<{ ts: string; level: string; message: string }[]>(`agents/runs/${run.id}/logs`, { refreshInterval: run.status === "running" ? 3000 : 0 });
  return <Loaded q={q}>{(l) => <div className="space-y-1 text-xs [overflow-wrap:anywhere]">{!l.length && <p className="text-faint">No extra details for this run.</p>}{l.map((x, i) => <p key={i} className={x.level === "error" ? "text-bad" : "text-muted"}>{new Date(x.ts).toLocaleTimeString("en-GB")} {x.message}</p>)}{run.model && <p className="text-faint">{run.model} · {num(run.inputTokens)} tokens in, {num(run.outputTokens)} out{run.costUsd > 0 && ` · about ${run.costUsd.toFixed(3)}`}</p>}</div>}</Loaded>;
}

const TEAM = ["crawler", "setup", "seo"];

export default function Agents() {
  const { site, withSite } = useSite();
  const q = useApi<Data>(withSite("agents"), { refreshInterval: 2000 });
  const ais = useApi<{ id: string; label: string; connected: boolean }[]>("ai/providers");
  const [open, setOpen] = useState("");
  const [starting, setStarting] = useState("");
  const [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null);
  const start = async (agent?: string) => {
    setStarting(agent ?? "all"); setNote(null);
    try {
      const r = await send<{ websites: number; started: number }>("POST", "agents/run", { agent, ...(site ? { site } : {}) });
      setNote(!r.websites ? { bad: true, text: "Add a website first." } : { text: r.started ? `Started on ${r.started} website${r.started > 1 ? "s" : ""}.` : "Already working on this. It will finish by itself." });
      await q.mutate();
    } catch (e) { setNote({ bad: true, text: (e as Error).message }); }
    setStarting("");
  };
  return (
    <>
      <PageHeader title="All Agents" text="Agents that do not depend on each other work at the same time. They run every night by themselves, and you can start any of them here. If one fails, the others continue.">
        <Button kind="primary" busy={starting === "all"} onClick={() => start()}>Run all agents{!site && " on every website"}</Button>
      </PageHeader>
      {note && <div className="mb-4">{note.bad ? <ErrorNote>{note.text}</ErrorNote> : <p role="status" className="text-good">{note.text}</p>}</div>}
      <Loaded q={q}>{(d) => { const working = d.runs.filter((r) => r.status === "running"); const busy = new Set(working.map((r) => r.agent)); return <div className="space-y-6">
        <p className="flex items-center gap-2" aria-live="polite"><span className={cx("size-2 rounded-full", busy.size ? "animate-pulse bg-good" : "bg-faint")} />{busy.size ? `${busy.size} agent${busy.size > 1 ? "s" : ""} working right now` : "No agent is working right now"}</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{d.agents.map((a) => { const last = d.runs.find((r) => r.agent === a.id); const mine = working.filter((r) => r.agent === a.id); return <div key={a.id} className={cx("flex flex-col rounded-xl border bg-card p-4", mine.length ? "border-good/60" : "border-line")}>
          <div className="flex items-start justify-between gap-2"><p className="font-medium">{a.name}</p>{a.off ? <Badge>Off</Badge> : mine.length ? <Badge tone="good"><span className="size-1.5 animate-pulse rounded-full bg-good" />Working</Badge> : last && <Status s={last.status} />}</div>
          <p className="mt-1 text-xs text-muted">{a.role}</p>
          <div className="mt-3 flex-1 space-y-1 text-xs [overflow-wrap:anywhere]">{mine.length ? mine.map((r) => <p key={r.id}><span className="text-good">{r.ai && `${r.ai}: `}{r.website.name}</span>{r.now && <span className="text-muted">: {r.now}</span>}</p>) : last ? <><p className="text-muted">{last.ai && `${last.ai}: `}{last.summary}</p><p className="text-faint">{!site && `${last.website.name}, `}{when(last.startedAt)}</p></> : <p className="text-faint">Not run yet</p>}</div>
          <div className="mt-3 flex items-center gap-3">{a.off ? <Link href="/agents/configuration" className="text-xs text-gold">Turn on in Configuration</Link> : <Button aria-label={`Run ${a.name}`} busy={starting === a.id} disabled={mine.length > 0} onClick={() => start(a.id)}>Run</Button>}{TEAM.includes(a.id) && !a.off && <span className="text-xs text-faint">Starts the crawler, setup and SEO agents together</span>}</div>
        </div>; })}
          <div className="rounded-xl border border-line bg-card p-4"><p className="font-medium">Connected AIs</p><p className="mt-2 flex flex-wrap gap-1.5">{ais.data?.filter((x) => x.connected).map((x) => <Badge key={x.id} tone="good">{x.label}</Badge>)}{ais.data && !ais.data.some((x) => x.connected) && <span className="text-xs text-muted">None yet. Connect Claude, GPT, Codex, DeepSeek, Gemini and others.</span>}</p><Link href="/system/ai-model" className="mt-3 inline-block text-xs text-gold">Manage AIs</Link></div>
          <div className="rounded-xl border border-line bg-card p-4"><p className="font-medium">Claude cost this month</p><p className="mt-1 text-2xl font-semibold">${d.monthSpendUsd.toFixed(2)}</p><p className="mt-1 text-xs text-faint">Estimate for all websites</p></div></div>
        <Card title="Activity">{!d.runs.length ? <Empty title="No activity yet" /> : <ul className="divide-y divide-line">{d.runs.slice(0, 100).map((r) => <li key={r.id}>
          <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? "" : r.id)} className="grid w-full gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-raised sm:grid-cols-[180px_90px_1fr_110px]"><span><span className="block font-medium">{d.agents.find((a) => a.id === r.agent)?.name ?? r.agent}</span><span className="text-xs text-faint">{r.website.name}{r.ai && ` · ${r.ai}`}</span></span><span><Status s={r.status} /></span><span className="min-w-0 text-muted [overflow-wrap:anywhere]">{r.summary ?? r.now}</span><span className="text-xs text-faint sm:text-right">{when(r.startedAt)}</span></button>
          {open === r.id && <div className="bg-bg px-4 py-3"><Logs run={r} /></div>}</li>)}</ul>}</Card>
      </div>; }}</Loaded>
    </>
  );
}
