"use client";
import { Check, ChevronLeft, ChevronRight, CircleHelp, Folder, House, Maximize2, Minus, Plus, Search, TriangleAlert, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { num } from "@/lib";
import type { Row, View } from "@/structure";
import { cx, Empty } from "@/ui";

type Mode = "folders" | "clicks" | "topics";
type Health = "good" | "fix" | "weak" | "other";
interface Node { id: string; label: string; /** A page, or only a group of pages. */ page: Row | null; children: Node[]; kind: "home" | "group" | "page" | "more"; note?: string }
interface Placed { node: Node; depth: number; y: number; parent: Placed | null }

const COL = 268, ROW = 38, W = 224, H = 30, PAD = 24, FIRST = 20;
/** What the owner has to do, from the measured rules and the content check. */
export function healthOf(p: Row): Health {
  if (p.other) return "other";
  if (p.check && p.check.score < 65) return "weak";
  return p.basics.some((b) => !b.ok) || p.check?.problems.length || p.check?.missing.length || (p.linked === 0 && p.path !== "") ? "fix" : "good";
}
const HEALTH: Record<Health, { label: string; tone: string; Icon: typeof Check }> = {
  good: { label: "No problem found", tone: "text-good", Icon: Check }, fix: { label: "Something to improve", tone: "text-warn", Icon: TriangleAlert }, weak: { label: "Weak content", tone: "text-bad", Icon: X }, other: { label: "Legal and list pages", tone: "text-faint", Icon: Minus },
};
const last = (path: string) => path.split("/").pop() || "Home";
const bySize = (a: Node, b: Node) => Number(b.children.length > 0) - Number(a.children.length > 0) || b.children.length - a.children.length || (b.page?.google?.impressions ?? 0) - (a.page?.google?.impressions ?? 0) || a.label.localeCompare(b.label);
const sorted = (n: Node): Node => ({ ...n, children: n.children.map(sorted).sort(bySize) });

/** Like folders on a computer: every part of an address is one level. */
function folders(v: View): Node {
  const root: Node = { id: "/", label: v.host, page: null, children: [], kind: "home" }, made = new Map<string, Node>([["", root]]);
  const at = (path: string): Node => {
    const have = made.get(path);
    if (have) return have;
    const n: Node = { id: path, label: last(path), page: null, children: [], kind: "group" };
    made.set(path, n); at(path.slice(0, path.lastIndexOf("/"))).children.push(n);
    return n;
  };
  for (const p of v.pages) { const n = at(p.path); n.page = p; if (n !== root) n.kind = "page"; }
  return sorted(root);
}
/** The shortest way a visitor can click from the home page. */
function clicks(v: View): Node {
  const nodes = new Map(v.pages.map((p) => [p.path, { id: p.path || "/", label: p.path ? p.path : v.host, page: p, children: [], kind: p.path ? "page" : "home" } as Node]));
  const root = nodes.get("") ?? { id: "/", label: v.host, page: null, children: [], kind: "home" as const }, alone: Node[] = [];
  for (const p of v.pages) if (p.path) { const up = p.from === null ? undefined : nodes.get(p.from); if (p.clicks !== null && up) up.children.push(nodes.get(p.path)!); else alone.push(nodes.get(p.path)!); }
  const tree = sorted(root);
  if (alone.length) tree.children.push({ id: "#alone", label: "No link leads here", page: null, children: alone, kind: "group", note: "Found only in the sitemap" });
  return tree;
}
function topics(v: View): Node {
  const rows = new Map(v.pages.map((p) => [p.path, p])), used = new Set<string>(), leaf = (p: Row): Node => { used.add(p.path); return { id: `p:${p.path || "/"}`, label: p.path || "/", page: p, children: [], kind: "page" }; };
  const list = v.topics.map((t): Node => {
    const own = t.pages.flatMap((p) => rows.get(p) ?? []), main = own.find((p) => p.path === t.main), kids = own.filter((p) => p !== main).map(leaf).sort(bySize);
    return { id: `t:${t.name}`, label: t.name, page: null, kind: "group", note: t.about, children: main ? [{ ...leaf(main), note: "Main page of this topic", children: kids }] : kids };
  });
  const rest = v.pages.filter((p) => !used.has(p.path)).map(leaf);
  return { id: "/", label: v.host, page: null, kind: "home", children: [...list, ...(rest.length ? [{ id: "t:#rest", label: "In no topic", page: null, kind: "group" as const, children: rest }] : [])] };
}
const pagesIn = (n: Node): Row[] => [...(n.page ? [n.page] : []), ...n.children.flatMap(pagesIn)];

export function SiteTree({ v, detail }: { v: View; detail: (p: Row) => React.ReactNode }) {
  const [mode, setMode] = useState<Mode>("folders"), [open, setOpen] = useState<Set<string>>(new Set(["/"])), [full, setFull] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<string | null>(null), [text, setText] = useState(""), [only, setOnly] = useState<Health | "google" | null>(null), [zoom, setZoom] = useState(1);
  const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null), hold = useRef<{ id: string; y: number; /** Levels to the right that must be visible. */ show: number } | null>(null), drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const root = useMemo(() => (mode === "folders" ? folders(v) : mode === "clicks" ? clicks(v) : topics(v)), [v, mode]);
  const info = useMemo(() => { const m = new Map<string, { pages: number; fix: number }>(); const go = (n: Node): Row[] => { const all = [...(n.page ? [n.page] : []), ...n.children.flatMap(go)]; m.set(n.id, { pages: all.length, fix: all.filter((p) => ["fix", "weak"].includes(healthOf(p))).length }); return all; }; go(root); return m; }, [root]);
  const find = text.trim().toLowerCase(), wanted = !!find || !!only;
  const hit = (p: Row | null) => !!p && (!find || `${p.path} ${p.title} ${p.keyword}`.toLowerCase().includes(find)) && (!only || (only === "google" ? !!p.google : healthOf(p) === only));
  const hits = wanted ? v.pages.filter(hit).length : 0;

  const placed = useMemo(() => {
    const out: Placed[] = [];
    let row = 0;
    const holds = (n: Node): boolean => hit(n.page) || n.children.some(holds);
    const go = (node: Node, depth: number, parent: Placed | null): Placed => {
      const p: Placed = { node, depth, y: 0, parent };
      out.push(p);
      let kids = wanted ? node.children.filter(holds) : open.has(node.id) ? node.children : [];
      const cut = kids.length > FIRST + 3 && !full.has(node.id);
      if (cut) { const more = kids.length - FIRST; kids = [...kids.slice(0, FIRST), { id: `more:${node.id}`, label: `Show ${more} more`, page: null, children: [], kind: "more" }]; }
      if (!kids.length) p.y = row++;
      else { const at = kids.map((k) => go(k, depth + 1, p).y); p.y = (at[0] + at[at.length - 1]) / 2; }
      return p;
    };
    go(root, 0, null);
    return { list: out, rows: row, depth: Math.max(...out.map((p) => p.depth)) };
  }, [root, open, full, find, only]); // eslint-disable-line react-hooks/exhaustive-deps
  const width = PAD * 2 + placed.depth * COL + W + 24, height = PAD * 2 + placed.rows * ROW, top = (y: number) => PAD + y * ROW + (ROW - H) / 2;

  const noClicks = mode === "clicks" && !v.pages.some((p) => p.clicks !== null);
  // The clicked box stays under the pointer when the tree grows or shrinks around it.
  useLayoutEffect(() => {
    const b = box.current, h = hold.current;
    if (!b) return;
    if (h) { const p = placed.list.find((x) => x.node.id === h.id); if (p) { b.scrollTop += (top(p.y) - h.y) * zoom; const right = (PAD * 2 + (p.depth + h.show) * COL + W) * zoom; if (right > b.scrollLeft + b.clientWidth) b.scrollLeft = Math.min(right - b.clientWidth, (PAD + p.depth * COL) * zoom - 12); } hold.current = null; }
    else if (!picked) { const first = wanted ? placed.list.find((x) => hit(x.node.page)) : placed.list[0]; if (first) { b.scrollTop = top(first.y) * zoom - b.clientHeight / 2; b.scrollLeft = 0; } }
  }, [placed, picked]); // eslint-disable-line react-hooks/exhaustive-deps
  // Zooming with the wheel needs a listener that may stop the page from scrolling.
  useEffect(() => { const b = box.current; if (!b) return; const f = (e: WheelEvent) => { if (!e.ctrlKey) return; e.preventDefault(); setZoom((z) => Math.min(1.5, Math.max(0.4, z - Math.sign(e.deltaY) * 0.1))); }; b.addEventListener("wheel", f, { passive: false }); return () => b.removeEventListener("wheel", f); }, [noClicks, wanted && !hits]); // eslint-disable-line react-hooks/exhaustive-deps
  // A small screen shows more of the tree at a smaller size.
  useEffect(() => { if (innerWidth < 640) setZoom(0.75); }, []);

  const keep = (p: Placed, show = 0) => { hold.current = { id: p.node.id, y: top(p.y), show }; };
  const toggle = (p: Placed) => { keep(p, open.has(p.node.id) ? 0 : 1); setOpen((o) => { const n = new Set(o); if (!n.delete(p.node.id)) n.add(p.node.id); return n; }); };
  const change = (m: Mode) => { setMode(m); setOpen(new Set(["/"])); setFull(new Set()); setPicked(null); };
  const all = () => { const ids = new Set<string>(); const go = (n: Node) => { if (n.children.length) ids.add(n.id); n.children.forEach(go); }; go(root); setOpen(ids); };
  const chosen = placed.list.find((p) => p.node.id === picked) ?? null, line = new Set<string>();
  for (let p = chosen; p; p = p.parent) line.add(p.node.id);
  const count = (h: Health) => v.pages.filter((p) => healthOf(p) === h).length, tool = "grid size-8 place-items-center rounded-md text-muted hover:bg-raised hover:text-text";

  return <div ref={frame} className="overflow-hidden rounded-xl border border-line bg-card [&:fullscreen]:flex [&:fullscreen]:flex-col [&:fullscreen]:rounded-none">
    <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
      <div role="group" aria-label="Arrange by" className="flex rounded-lg border border-line p-0.5">{([["folders", "Folders"], ["clicks", "Clicks from home"], ["topics", "Topics"]] as const).map(([m, l]) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => change(m)} className={cx("rounded-md px-3 py-1 font-medium", mode === m ? "bg-raised text-text" : "text-muted hover:text-text")}>{l}</button>)}</div>
      <label className="relative min-w-44 flex-1 sm:max-w-xs"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" /><input type="search" className="input !pl-9" aria-label="Find a page in the tree" placeholder="Find a page or keyword" value={text} onChange={(e) => setText(e.target.value)} /></label>
      {wanted && <p role="status" className="text-muted">{hits} {hits === 1 ? "page" : "pages"}</p>}
      <div className="ml-auto flex items-center gap-1">
        <button type="button" onClick={all} disabled={wanted} className="rounded-md px-2.5 py-1.5 text-muted hover:bg-raised hover:text-text disabled:opacity-40">Open all</button><button type="button" disabled={wanted} onClick={() => { setOpen(new Set(["/"])); setFull(new Set()); }} className="rounded-md px-2.5 py-1.5 text-muted hover:bg-raised hover:text-text disabled:opacity-40">Close all</button>
        <button type="button" aria-label="Smaller" className={tool} onClick={() => setZoom((z) => Math.max(0.4, z - 0.1))}><Minus size={16} /></button><button type="button" title="Normal size" className="w-11 rounded-md py-1.5 text-center text-xs tabular-nums text-muted hover:bg-raised" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button><button type="button" aria-label="Larger" className={tool} onClick={() => setZoom((z) => Math.min(1.5, z + 0.1))}><Plus size={16} /></button>
        <button type="button" aria-label="Full screen" className={tool} onClick={() => (document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen())}><Maximize2 size={15} /></button>
      </div>
    </div>
    <div className={cx("grid min-h-0 grow", chosen?.node.page && "lg:grid-cols-[minmax(0,1fr)_22rem]")}>
      {noClicks ? <Empty title="This view needs a new crawl">It is filled the next time RankPilot reads your website.</Empty> : wanted && !hits ? <Empty title="No page matches" /> :
      <div ref={box} className="relative h-[68vh] min-h-96 cursor-grab touch-pan-x touch-pan-y overflow-auto bg-bg active:cursor-grabbing [:fullscreen_&]:h-full"
        onPointerDown={(e) => { if (e.pointerType !== "mouse" || e.button || (e.target as HTMLElement).closest("button")) return; const b = e.currentTarget, r = b.getBoundingClientRect(); if (e.clientX - r.left > b.clientWidth || e.clientY - r.top > b.clientHeight) return; drag.current = { x: e.clientX, y: e.clientY, left: b.scrollLeft, top: b.scrollTop }; b.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { const d = drag.current; if (d) { e.currentTarget.scrollLeft = d.left - (e.clientX - d.x); e.currentTarget.scrollTop = d.top - (e.clientY - d.y); } }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <div style={{ width: width * zoom, height: Math.max(height * zoom, 1) }}><div className="relative origin-top-left" style={{ width, height, transform: `scale(${zoom})` }}>
          <svg width={width} height={height} aria-hidden className="absolute inset-0">{[...placed.list].sort((a, b) => Number(line.has(a.node.id)) - Number(line.has(b.node.id))).map((p) => { if (!p.parent) return null; const x1 = PAD + p.parent.depth * COL + W, y1 = top(p.parent.y) + H / 2, x2 = PAD + p.depth * COL, y2 = top(p.y) + H / 2, mid = x1 + (x2 - x1) / 2 + 6, on = line.has(p.node.id); return <path key={p.node.id} d={`M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`} fill="none" stroke={on ? "var(--color-gold)" : "color-mix(in srgb, var(--color-faint) 45%, transparent)"} strokeWidth={on ? 2 : 1.25} />; })}</svg>
          {placed.list.map((p) => <Box key={p.node.id} p={p} info={info.get(p.node.id)} open={wanted || open.has(p.node.id)} fixed={wanted} on={p.node.id === picked} dim={wanted && !hit(p.node.page)}
            pick={() => { if (p.node.kind === "more") { const id = p.node.id.slice(5); if (p.parent) keep(p.parent, 1); setFull((f) => new Set(f).add(id)); } else if (p.node.page) { keep(p); setPicked(p.node.id === picked ? null : p.node.id); } else if (!wanted && p.node.children.length) toggle(p); }} toggle={() => toggle(p)} />)}
        </div></div>
      </div>}
      {chosen?.node.page && <aside aria-label="Page details" className="max-h-[68vh] overflow-y-auto border-line max-lg:border-t lg:border-l [:fullscreen_&]:max-h-full"><div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-card px-4 py-3"><div className="min-w-0"><p className="font-semibold [overflow-wrap:anywhere]">{chosen.node.page.path || "/"}</p>{chosen.node.page.title && <p className="mt-0.5 text-xs text-muted">{chosen.node.page.title}</p>}</div><button type="button" aria-label="Close" onClick={() => setPicked(null)} className={cx(tool, "shrink-0")}><X size={16} /></button></div><div className="p-4">{detail(chosen.node.page)}</div></aside>}
    </div>
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1 border-t border-line px-3 py-2 text-xs" role="group" aria-label="Show only">
      {(Object.keys(HEALTH) as Health[]).filter((h) => count(h) > 0 || only === h).map((h) => { const { label, tone, Icon } = HEALTH[h]; return <button key={h} type="button" aria-pressed={only === h} onClick={() => setOnly(only === h ? null : h)} className={cx("flex items-center gap-1.5 rounded-md px-2 py-1 hover:bg-raised", only === h ? "bg-raised text-text" : "text-muted")}><Icon size={13} className={tone} />{label} <span className="tabular-nums text-faint">{count(h)}</span></button>; })}
      <button type="button" aria-pressed={only === "google"} onClick={() => setOnly(only === "google" ? null : "google")} className={cx("flex items-center gap-1.5 rounded-md px-2 py-1 hover:bg-raised", only === "google" ? "bg-raised text-text" : "text-muted")}><Search size={13} className="text-series" />Shown in Google <span className="tabular-nums text-faint">{v.pages.filter((p) => p.google).length}</span></button>
      <p className="ml-auto flex items-center gap-1.5 px-2 text-faint"><CircleHelp size={13} />{mode === "clicks" ? "Each column is one more click from your home page" : mode === "topics" ? "Pages about the same subject, with their main page first" : "Your addresses, sorted like folders. Click a page for its details"}</p>
    </div>
  </div>;
}

function Box({ p, info, open, fixed, on, dim, pick, toggle }: { p: Placed; info?: { pages: number; fix: number }; open: boolean; fixed: boolean; on: boolean; dim: boolean; pick: () => void; toggle: () => void }) {
  const { node } = p, page = node.page, inside = (info?.fix ?? 0) - (page && ["fix", "weak"].includes(healthOf(page)) ? 1 : 0), kids = node.children.length > 0, h = page ? HEALTH[healthOf(page)] : null, seen = page?.google?.impressions;
  const tip = [page ? page.url : node.label, page?.title, node.note, h?.label, page && (seen ? `Shown ${num(seen)} ${seen === 1 ? "time" : "times"} in Google` : "Not shown in Google yet"), kids && `${info?.pages} pages, ${info?.fix} to improve`].filter(Boolean).join("\n");
  return <div className={cx("absolute flex items-center", dim && "opacity-45")} style={{ left: PAD + p.depth * COL, top: PAD + p.y * ROW + (ROW - H) / 2, width: W, height: H }}>
    <button type="button" title={node.kind === "more" ? undefined : tip} aria-pressed={page ? on : undefined} onClick={pick} className={cx("flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg border px-2.5 text-left text-[13px] transition-colors", node.kind === "more" ? "border-dashed border-line text-muted hover:text-text" : on ? "border-gold bg-raised" : "border-line bg-card hover:border-faint", (kids || node.kind === "home") && "font-medium", kids && !fixed && "pr-5")}>
      {node.kind === "home" ? <House size={14} className="shrink-0 text-gold" /> : h ? <h.Icon size={14} aria-label={h.label} className={cx("shrink-0", h.tone)} /> : node.kind === "group" ? <Folder size={14} className="shrink-0 text-muted" /> : <Plus size={14} className="shrink-0" />}
      <span className="min-w-0 flex-1 truncate" dir={page && node.label.startsWith("/") ? "rtl" : undefined}><bdi>{node.label}</bdi></span>
      {!!seen && <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-series"><Search size={11} />{num(seen)}</span>}
      {kids && !open && !!inside && <span aria-label={`${inside} to improve inside`} className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-warn"><TriangleAlert size={11} />{inside}</span>}
      {kids && info && <span className="shrink-0 text-xs tabular-nums text-faint">{info.pages}</span>}
    </button>
    {kids && !fixed && <button type="button" aria-expanded={open} aria-label={`${open ? "Close" : "Open"} ${node.label}`} onClick={toggle} className="absolute -right-3 grid size-6 place-items-center rounded-full border border-line bg-raised text-muted hover:border-gold hover:text-gold">{open ? <ChevronLeft size={13} /> : <ChevronRight size={13} />}</button>}
  </div>;
}
