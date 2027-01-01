"use client";
import { Bot, ChevronDown, ChevronRight, Code2, Download, FileText, Hand, KeyRound, Loader2, Rocket, Settings2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { num, useApi, useSite, when } from "./lib";
import { Badge, Button, Card, cx, Empty, Loaded, Tabs } from "./ui";

type Kind = "agents" | "changes" | "content" | "settings" | "access";
interface Entry { id: string; at: string; since: string; count: number; times: string[]; ms: number | null; by: "person" | "agent" | "system"; who: string; kind: Kind; action: string; about: string | null; detail: string | null; siteId: string | null; site: string | null; href: string | null; state: "ok" | "needs" | "failed" | "running" }
interface Detail { facts: [string, string][]; sections: { title: string; lines: { text: string; note?: string | null; url?: string | null; tone?: "good" | "warn" | "bad" }[]; more?: number }[]; steps: { ts: string; level: string; message: string }[] }
type Who = "all" | "person" | "auto" | "failed";
const KINDS: [Kind, string][] = [["agents", "Agents"], ["changes", "Website changes"], ["content", "Content and keywords"], ["settings", "Settings"], ["access", "Login and users"]];
const PERIODS: [string, string][] = [["1", "Last 24 hours"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["", "Everything"]];
const ICONS = { agents: Bot, changes: Code2, content: FileText, settings: Settings2, access: KeyRound };
const PAGE = 50;
const fits = (e: Entry, w: Who) => w === "all" || (w === "person" ? e.by === "person" : w === "auto" ? e.by !== "person" : e.state === "failed" || e.state === "needs");
const clock = (d: string) => new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
function dayName(d: Date) {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5), full = d.toLocaleDateString("en-GB", { weekday: days > 1 ? "long" : undefined, day: "numeric", month: "long", year: "numeric" });
  return days === 0 ? `Today, ${full}` : days === 1 ? `Yesterday, ${full}` : full;
}
/** A cell that starts with = + - or @ would run as a formula in Excel. */
const cell = (v: unknown) => { const t = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
function download(list: Entry[]) {
  const text = "\ufeff" + [["Time", "Who", "Action", "About", "Result", "Website", "Times", "Seconds"], ...list.map((e) => [new Date(e.at).toLocaleString("sv-SE"), e.who, e.action, e.about, e.state === "failed" || e.state === "needs" ? `${e.state === "needs" ? "Needs you" : "Failed"}: ${e.detail ?? ""}` : e.detail, e.site ?? "RankPilot", e.count, e.ms === null ? "" : Math.round(e.ms / 1000)])].map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" })); Object.assign(document.createElement("a"), { href: url, download: `activity-${new Date().toLocaleDateString("sv-SE")}.csv` }).click(); URL.revokeObjectURL(url);
}

const DOT = { good: "bg-good", warn: "bg-warn", bad: "bg-bad" };
function Details({ e }: { e: Entry }) {
  const { withSite } = useSite(), q = useApi<Detail>(`activity/${e.id}`, { refreshInterval: e.state === "running" ? 3000 : 0 });
  return <div className="border-t border-line bg-bg px-4 py-4 sm:pl-[4.25rem] sm:pr-5"><Loaded q={q}>{(d) => <div className="space-y-5">
    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">{d.facts.map(([k, v], i) => <div key={i} className="min-w-0"><dt className="text-xs text-faint">{k}</dt><dd className="[overflow-wrap:anywhere]">{v}</dd></div>)}
      {e.count > 1 && <div className="min-w-0 sm:col-span-full"><dt className="text-xs text-faint">{num(e.count)} times{e.count > e.times.length && `, the newest ${e.times.length}`}</dt><dd className="tabular-nums">{e.times.map((x) => new Date(x).toLocaleTimeString("en-GB")).join(", ")}</dd></div>}</dl>
    {d.sections.map((s) => <section key={s.title}><h3 className="mb-1.5 font-medium">{s.title}</h3><ul className="space-y-1.5">{s.lines.map((l, i) => <li key={i} className="flex items-start gap-2.5"><span aria-hidden className={cx("mt-[0.45rem] size-1.5 shrink-0 rounded-full", l.tone ? DOT[l.tone] : "bg-faint")} /><span className="min-w-0 [overflow-wrap:anywhere]">{l.url && /^https?:/.test(l.url) ? <a href={l.url} target="_blank" rel="noreferrer" className="hover:text-gold hover:underline">{l.text}</a> : l.text}{l.note && <span className="block text-xs text-muted">{l.note}</span>}</span></li>)}</ul>{!!s.more && <p className="mt-1.5 text-xs text-faint">And {num(s.more)} more</p>}</section>)}
    {d.steps.length > 0 && <section><h3 className="mb-1.5 font-medium">Step by step</h3><ol className="space-y-1">{d.steps.map((s, i) => <li key={i} className="flex gap-3"><time className="shrink-0 pt-0.5 text-xs tabular-nums text-faint">{new Date(s.ts).toLocaleTimeString("en-GB")}</time><span className={cx("min-w-0 [overflow-wrap:anywhere]", s.level === "error" ? "text-bad" : "text-muted")}>{s.message}</span></li>)}</ol></section>}
    {e.by !== "person" && !d.sections.length && !d.steps.length && <p className="text-muted">Nothing more was recorded for this entry.</p>}
    {e.href && <Link href={withSite(e.href)} className="inline-flex items-center gap-1 text-gold">Open the page for this<ChevronRight size={14} aria-hidden /></Link>}
  </div>}</Loaded></div>;
}

const short = (ms: number) => { const s = Math.round(ms / 1000); return s < 1 ? "under 1 s" : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`; };
function Row({ e, oneSite }: { e: Entry; oneSite: boolean }) {
  const [open, setOpen] = useState(false), failed = e.state === "failed", needs = e.state === "needs", Icon = failed ? TriangleAlert : needs ? Hand : e.state === "running" ? Loader2 : e.href === "/deployments" ? Rocket : ICONS[e.kind];
  const who = e.by === "agent" ? (e.about ? `AI agent, ${e.about}` : "AI agent") : e.who;
  return <li><button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-start gap-3.5 px-4 py-3 text-left transition-colors hover:bg-raised sm:px-5"><span className={cx("grid size-8 shrink-0 place-items-center rounded-lg", failed ? "bg-bad/10 text-bad" : needs ? "bg-warn/10 text-warn" : e.by === "person" ? "bg-gold/10 text-gold" : "bg-raised text-muted")}><Icon size={15} aria-hidden className={cx(e.state === "running" && "animate-spin")} /></span>
    <span className="min-w-0 flex-1 sm:pt-1.5"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium">{e.action}</span>{e.about && e.by !== "agent" && <span className="min-w-0 text-muted [overflow-wrap:anywhere]">{e.about}</span>}{e.count > 1 && <Badge>{num(e.count)} times</Badge>}{failed && <Badge tone="bad">Failed</Badge>}{needs && <Badge tone="warn">Needs you</Badge>}{e.state === "running" && <Badge tone="warn">Working</Badge>}</span>
      {e.detail && <span className={cx("mt-0.5 text-muted [overflow-wrap:anywhere]", open ? "block" : "line-clamp-2")}>{e.detail}</span>}</span>
    <span className="shrink-0 text-right text-xs text-faint sm:flex sm:items-start sm:gap-5 sm:pt-2"><span className="hidden w-40 text-left sm:block">{who}{!oneSite && <span className="block">{e.site ?? "RankPilot"}</span>}</span><span className="block tabular-nums sm:w-24">{clock(e.at)}{e.count > 1 && clock(e.since) !== clock(e.at) ? <span className="block">from {new Date(e.since).toDateString() === new Date(e.at).toDateString() ? clock(e.since) : when(e.since)}</span> : e.ms !== null && <span className="block">{short(e.ms)}</span>}</span><span className="block sm:hidden">{e.by === "agent" ? "AI agent" : e.who}</span></span>
    <ChevronDown size={15} aria-hidden className={cx("mt-0.5 shrink-0 text-faint transition-transform sm:mt-2", open && "rotate-180")} /></button>{open && <Details e={e} />}</li>;
}

export function ActivityLog() {
  const { site, withSite } = useSite(), [days, setDays] = useState("7"), [who, setWho] = useState<Who>("all"), [kind, setKind] = useState(""), [find, setFind] = useState(""), [shown, setShown] = useState(PAGE);
  const q = useApi<{ entries: Entry[]; first: string | null; more: boolean }>(withSite(`activity${days && `?days=${days}`}`), { refreshInterval: 15_000, keepPreviousData: true });
  const words = find.trim().toLowerCase(), all = q.data?.entries;
  const matching = useMemo(() => (all ?? []).filter((e) => (!kind || e.kind === kind) && (!words || [e.action, e.about, e.detail, e.who, e.site].join(" ").toLowerCase().includes(words))), [all, kind, words]);
  const list = matching.filter((e) => fits(e, who)), count = (w: Who) => num(matching.filter((e) => fits(e, w)).length), first = <T,>(set: (v: T) => void) => (v: T) => { set(v); setShown(PAGE); };
  const groups: [string, Entry[]][] = [];
  for (const e of list.slice(0, shown)) { const d = dayName(new Date(e.at)); if (groups.at(-1)?.[0] === d) groups.at(-1)![1].push(e); else groups.push([d, [e]]); }
  return <Loaded q={q}>{(d) => <div className="space-y-5">
    <Card><div className="flex flex-wrap items-center gap-3 p-4">
      <input type="search" className="input min-w-0 flex-1 basis-56" aria-label="Search the activity" placeholder="Search the activity" value={find} onChange={(e) => first(setFind)(e.target.value)} />
      <select className="input !w-auto max-sm:flex-1" aria-label="Kind of activity" value={kind} onChange={(e) => first(setKind)(e.target.value)}><option value="">All kinds</option>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <select className="input !w-auto max-sm:flex-1" aria-label="Period" value={days} onChange={(e) => first(setDays)(e.target.value)}>{PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <Button disabled={!list.length} onClick={() => download(list)}><Download size={14} aria-hidden />Download</Button>
    </div><div className="border-t border-line px-3 pt-3 [&>div]:mb-3"><Tabs value={who} onChange={first(setWho)} items={[["all", `Everything ${count("all")}`], ["person", `People ${count("person")}`], ["auto", `Automatic ${count("auto")}`], ["failed", `Problems ${count("failed")}`]]} /></div></Card>
    {!list.length ? <Card>{who === "failed" && !words && !kind ? <Empty title="No problems in this period" /> : words || kind || who !== "all" ? <Empty title="Nothing matches">Choose another filter or a longer period.</Empty> : <Empty title="No activity in this period" />}</Card>
      : groups.map(([name, rows]) => <section key={name} aria-label={name}><h2 className="mb-2 px-1 font-semibold">{name}</h2><Card><ul className="divide-y divide-line">{rows.map((e) => <Row key={e.id} e={e} oneSite={!!site} />)}</ul></Card></section>)}
    {list.length > shown && <div className="text-center"><Button onClick={() => setShown(shown + PAGE)}>Show more</Button><p className="mt-2 text-xs text-faint">{num(shown)} of {num(list.length)}</p></div>}
    <p className="text-xs text-faint">Click a line to see its details. Passwords and keys are never written here. Agents that had nothing to do are listed only in <Link href={withSite("/agents")} className="text-gold">AI Agent Center</Link>.{site && " Actions that belong to no single website, such as settings, are always shown."}{d.more && " Only the newest 5,000 entries of each kind are read."}</p>
  </div>}</Loaded>;
}
