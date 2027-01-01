"use client";
import { AlertTriangle, Bell, CheckCircle2, ClipboardCheck, HardDrive, Lightbulb, Loader2, Menu, Moon, Play, Sun, WifiOff, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { day, send, useApi, useSite, when, type Site } from "@/lib";
import { findLeaf } from "@/nav";
import { cx } from "@/ui";

/** Closes a popup on Escape or a click outside it. */
export function useDismiss<T extends HTMLElement>(open: boolean, close: () => void) {
  const box = useRef<T>(null), latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => {
    if (!open) return;
    const f = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) latest.current(); };
    document.addEventListener("mousedown", f); document.addEventListener("keydown", f);
    return () => { document.removeEventListener("mousedown", f); document.removeEventListener("keydown", f); };
  }, [open]);
  return box;
}
const ICON = "relative grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-card text-muted hover:bg-raised hover:text-text";

/** The choice is kept in this browser. The script in app/layout.tsx applies it before the page is drawn. */
function ThemeButton() {
  const [light, setLight] = useState(false);
  useEffect(() => setLight(document.documentElement.dataset.theme === "light"), []);
  const label = light ? "Dark theme" : "Light theme", Icon = light ? Moon : Sun;
  return <button type="button" title={label} aria-label={label} className={ICON} onClick={() => { const next = light ? "dark" : "light"; document.documentElement.dataset.theme = next; localStorage.setItem("theme", next); setLight(!light); }}><Icon size={16} /></button>;
}

function RunButton({ running, onStarted }: { running: boolean; onStarted: () => Promise<unknown> }) {
  const { site } = useSite();
  const [starting, setStarting] = useState(false);
  const [note, setNote] = useState("");
  const box = useDismiss<HTMLDivElement>(!!note, () => setNote(""));
  // The start shows at once. The website list then reports when agents are really working.
  useEffect(() => { if (running) setStarting(false); }, [running]);
  useEffect(() => { if (!starting) return; const t = setTimeout(() => setStarting(false), 15_000); return () => clearTimeout(t); }, [starting]);
  const busy = running || starting;
  const start = async () => {
    setStarting(true); setNote("");
    try { const r = await send<{ websites: number }>("POST", "agents/run", site ? { site } : {}); if (!r.websites) { setStarting(false); setNote("Add a website first."); } await onStarted(); }
    catch (e) { setStarting(false); setNote((e as Error).message); }
  };
  return <div ref={box} className="relative">
    {busy ? <Link href={site ? `/agents?site=${encodeURIComponent(site)}` : "/agents"} title="See what the agents are doing" className="flex h-9 items-center gap-2 rounded-lg border border-line bg-card px-3 font-medium hover:bg-raised"><Loader2 size={16} className="animate-spin text-good" /><span className="max-sm:sr-only">Agents working</span></Link>
      : <button type="button" onClick={start} title={site ? "Check this website now" : "Check all websites now"} className="flex h-9 items-center gap-2 rounded-lg bg-accent px-3 font-medium text-black hover:bg-[#e2c04e]"><Play size={16} /><span className="max-sm:sr-only">Run now</span></button>}
    {note && <p role="alert" className="absolute right-0 top-11 z-50 w-64 rounded-lg border border-line bg-raised p-3 text-bad shadow-xl">{note}</p>}
  </div>;
}

interface Item { icon: LucideIcon; tone: string; text: string; detail?: string; href: string; urgent: boolean }
function Alerts({ sites, workerDown, freeBytes }: { sites: Site[]; workerDown: boolean; freeBytes: number | null }) {
  const { withSite } = useSite();
  const [open, setOpen] = useState(false);
  const box = useDismiss<HTMLDivElement>(open, () => setOpen(false));
  const search = useApi<{ search: { drop: { date: string; before: number; after: number } | null } | null }>(withSite("analytics?days=28"), { refreshInterval: 600_000 });
  const up = useApi<{ siteId: string; site: string; down: boolean; since: string; reason: string | null }[]>("uptime", { refreshInterval: 60_000 }), down = (up.data ?? []).filter((u) => u.down && sites.some((s) => s.id === u.siteId));
  const sum = (f: (s: Site) => number) => sites.reduce((a, s) => a + f(s), 0);
  const drop = search.data?.search?.drop, pending = sum((s) => s.pending), critical = sum((s) => s.issues.critical ?? 0), ideas = sum((s) => s.proposed);
  const items: Item[] = [
    ...(workerDown ? [{ icon: WifiOff, tone: "text-bad", text: "RankPilot's worker is not running", detail: "Nothing runs by itself until you restart RankPilot", href: "/agents", urgent: true }] : []),
    ...down.map((u): Item => ({ icon: WifiOff, tone: "text-bad", text: `${u.site} is down`, detail: `Since ${when(u.since)}. ${u.reason ?? ""}`, href: `/performance?site=${u.siteId}`, urgent: true })),
    ...(freeBytes !== null && freeBytes < 1e9 ? [{ icon: HardDrive, tone: "text-bad", text: "This computer's disk is almost full", detail: `${Math.round(freeBytes / 1e6)} MB left. RankPilot cannot save data when it is full`, href: "/system/backup", urgent: true }] : []),
    ...(drop ? [{ icon: AlertTriangle, tone: "text-bad", text: `Google traffic dropped on ${day(drop.date)}`, detail: `About ${drop.before.toLocaleString("en-US")} impressions a day before, ${drop.after.toLocaleString("en-US")} since`, href: withSite("/analytics"), urgent: true }] : []),
    ...(critical ? [{ icon: AlertTriangle, tone: "text-bad", text: `${critical} critical SEO ${critical === 1 ? "issue" : "issues"}`, href: withSite("/audits"), urgent: true }] : []),
    ...sites.filter((s) => s.status === "active").flatMap((s): Item[] => s.lastCrawl?.status === "failed" ? [{ icon: WifiOff, tone: "text-warn", text: `${s.name} could not be opened`, detail: s.lastCrawl.error ?? undefined, href: "/websites", urgent: true }] : s.syncErrors.length ? [{ icon: AlertTriangle, tone: "text-warn", text: `Google data for ${s.name} was not updated`, detail: s.syncErrors[0].error, href: "/websites", urgent: true }] : []),
    ...(pending ? [{ icon: ClipboardCheck, tone: "text-gold", text: `${pending} ${pending === 1 ? "change is" : "changes are"} waiting for your approval`, href: withSite("/approvals"), urgent: true }] : []),
    ...(ideas ? [{ icon: Lightbulb, tone: "text-gold", text: `${ideas} ${ideas === 1 ? "suggestion" : "suggestions"} from your AIs`, href: withSite("/recommendations"), urgent: false }] : []),
  ];
  const urgent = items.filter((i) => i.urgent).length;
  return <div ref={box} className="relative">
    <button type="button" aria-expanded={open} aria-label={urgent ? `Alerts: ${urgent} need attention` : "Alerts"} title="Alerts" className={ICON} onClick={() => setOpen(!open)}><Bell size={16} />{urgent > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-bad px-1 text-[11px] font-semibold text-bg">{urgent}</span>}</button>
    {open && <div className="absolute right-0 top-11 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-card shadow-xl max-sm:-right-11">
      <h2 className="border-b border-line px-4 py-3 font-medium">Alerts</h2>
      {!items.length ? <p className="flex items-center gap-2 px-4 py-6 text-muted"><CheckCircle2 size={16} className="text-good" />Nothing needs you right now.</p> : <ul className="max-h-96 divide-y divide-line overflow-auto">{items.map((i) => <li key={i.text}><Link href={i.href} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-3 hover:bg-raised"><i.icon size={16} className={cx("mt-0.5 shrink-0", i.tone)} /><span className="min-w-0"><span className="block font-medium [overflow-wrap:anywhere]">{i.text}</span>{i.detail && <span className="mt-0.5 line-clamp-2 text-xs text-faint [overflow-wrap:anywhere]">{i.detail}</span>}</span></Link></li>)}</ul>}
      <Link href={withSite("/system/notifications")} onClick={() => setOpen(false)} className="block border-t border-line px-4 py-2.5 text-center text-xs text-gold hover:underline">All notifications</Link>
    </div>}
  </div>;
}

export function TopBar({ here, sites, workerDown, freeBytes, canRun, onMenu, onStarted }: { here: string; sites: Site[]; workerDown: boolean; freeBytes: number | null; canRun: boolean; onMenu: () => void; onStarted: () => Promise<unknown> }) {
  const at = findLeaf(here), section = at && at.section.label !== at.leaf.label ? at.section.label : null;
  return <div className="sticky top-0 z-20 border-b border-line bg-bg print:hidden"><div className="flex h-16 items-center gap-2 px-4 sm:px-6 lg:px-8">
    <button type="button" aria-label="Open menu" className="-ml-1 p-1 lg:hidden" onClick={onMenu}><Menu size={20} /></button>
    <nav aria-label="Where you are" className="flex min-w-0 flex-1 items-center gap-2">{section && <><span className="truncate text-muted max-sm:hidden">{section}</span><span aria-hidden className="text-faint max-sm:hidden">/</span></>}<span className="truncate font-medium">{at?.leaf.label ?? "RankPilot AI"}</span></nav>
    {canRun && <RunButton running={sites.some((s) => s.running.length)} onStarted={onStarted} />}
    <Alerts sites={sites} workerDown={workerDown} freeBytes={freeBytes} />
    <ThemeButton />
  </div></div>;
}
