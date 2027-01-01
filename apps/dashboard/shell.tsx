"use client";
import { Check, ChevronDown, ChevronsLeft, ChevronsRight, ChevronsUpDown, Globe, LogOut, Plus, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useRef } from "react";
import { send, useApi, useSite, when, type Site } from "@/lib";
import { Logo, LogoMark } from "@/logo";
import { NAV, type Section } from "@/nav";
import { TopBar, useDismiss } from "@/topbar";
import { cx, ErrorNote, SiteLogo } from "@/ui";

function Switcher({ sites, collapsed }: { sites: Site[]; collapsed: boolean }) {
  const { site } = useSite();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const box = useDismiss<HTMLDivElement>(open, () => setOpen(false));
  const router = useRouter();
  const pathname = usePathname();
  const current = sites.find((s) => s.id === site);
  const pick = (id: string) => { setOpen(false); setFilter(""); router.push(id ? `${pathname}?site=${id}` : pathname); };
  const dot = (s: Site) => (s.status === "paused" ? "bg-faint" : s.lastCrawl?.status === "failed" || s.issues.critical ? "bg-bad" : s.syncErrors.length || s.issues.high ? "bg-warn" : s.lastCrawl ? "bg-good" : "bg-faint");
  const row = "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-line";
  return (
    <div ref={box} className="relative px-3">
      <button type="button" aria-expanded={open} aria-label={`Website: ${current?.name ?? "All websites"}`} title={current?.name ?? "All websites"} onClick={() => setOpen(!open)} className="flex h-10 w-full items-center gap-2.5 rounded-lg border border-line bg-card px-3 hover:bg-raised">
        {current ? <SiteLogo site={current} className="size-5 rounded text-xs" /> : <Globe size={16} className="shrink-0 text-muted" />}
        {!collapsed && <><span className="min-w-0 flex-1 truncate text-left font-medium">{current?.name ?? "All websites"}</span><ChevronsUpDown size={14} className="text-faint" /></>}
      </button>
      {open && (
        <div className="absolute left-3 top-11 z-50 w-64 rounded-lg border border-line bg-raised p-1 shadow-xl">
          {sites.length > 5 && <input autoFocus className="input mb-1" placeholder="Find a website" aria-label="Find a website" value={filter} onChange={(e) => setFilter(e.target.value)} />}
          <div className="max-h-72 overflow-auto">
            <button type="button" className={row} onClick={() => pick("")}><Globe size={14} className="text-faint" /><span className="flex-1">All websites</span>{!current && <Check size={14} className="text-gold" />}</button>
            {sites.filter((s) => (s.name + s.domain).toLowerCase().includes(filter.toLowerCase())).map((s) => (
              <button type="button" key={s.id} className={row} onClick={() => pick(s.id)}><SiteLogo site={s} className="size-7 rounded-md text-xs" /><span className="min-w-0 flex-1"><span className="block truncate">{s.name}</span><span className="block truncate text-xs text-faint">{s.domain}{s.status === "paused" && " · Paused"}</span></span><span className={cx("size-2 shrink-0 rounded-full", dot(s))} />{site === s.id && <Check size={14} className="text-gold" />}</button>
            ))}
          </div>
          <Link href="/websites?add=1" onClick={() => setOpen(false)} className={cx(row, "mt-1 text-gold")}><Plus size={14} />Add website</Link>
        </div>
      )}
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const auth = useApi<{ loginOff: boolean; user: { email: string; role: string } | null }>("auth/status");
  const loggedIn = !!auth.data?.user;
  const sites = useApi<Site[]>(loggedIn ? "websites" : null, { refreshInterval: 5000 });
  const system = useApi<{ worker: boolean; nextNightlyRun: number | null; freeBytes: number | null }>(loggedIn ? "system" : null, { refreshInterval: 30000 });
  const { site, withSite } = useSite();
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const here = pathname === "/websites/details" ? "/websites" : pathname;
  const current = NAV.flatMap((g) => g.sections).find((x) => x.items.some((i) => i.href === here))?.id ?? "";
  const [open, setOpen] = useState(current);
  const [find, setFind] = useState("");
  useEffect(() => setOpen(current), [current]);
  const menu = useRef<HTMLElement>(null);
  // Keep the open page in sight: long menus reach below the screen. Only the sidebar scrolls, never the page.
  useEffect(() => {
    const nav = menu.current, link = nav?.querySelector("a[aria-current=page]");
    if (!nav || !link) return;
    const group = (link.closest("ul")?.parentElement ?? link).getBoundingClientRect(), l = link.getBoundingClientRect(), n = nav.getBoundingClientRect();
    if (l.top >= n.top && l.bottom <= n.bottom) return;
    nav.scrollTop += group.height <= n.height ? (group.bottom > n.bottom ? group.bottom - n.bottom + 16 : group.top - n.top - 16) : l.top - n.top - n.height / 2;
  }, [here, open, loggedIn, drawer]);
  useEffect(() => setCollapsed(localStorage.getItem("sidebar") === "collapsed"), []);
  useEffect(() => setDrawer(false), [pathname, site]);
  useEffect(() => { if (auth.data && !auth.data.user) router.replace("/login"); }, [auth.data, router]);
  if (auth.error) return <div className="mx-auto max-w-md p-10"><ErrorNote>{auth.error.message}</ErrorNote></div>;
  if (!loggedIn) return null;

  const list = sites.data ?? [];
  const scoped = site ? list.filter((s) => s.id === site) : list;
  const proposed = scoped.reduce((a, s) => a + s.proposed, 0);
  const issues = scoped.reduce((a, s) => a + Object.values(s.issues).reduce((x, y) => x + y, 0), 0);
  const critical = scoped.some((s) => s.issues.critical);
  const running = scoped.some((s) => s.running.length);
  const broken = list.filter((s) => s.status === "active" && (s.syncErrors.length || s.lastCrawl?.status === "failed"));
  const [statusColor, statusText] = system.data && !system.data.worker ? ["bg-bad", "Worker is not running"] : broken.length ? ["bg-warn", `${broken.length} website(s) need attention`] : ["bg-good", "All systems working"];
  const small = collapsed && !drawer;

  const pending = scoped.reduce((a, s) => a + s.pending, 0);
  const count = (n: number, tone = "bg-raised text-muted") => n > 0 && <span className={cx("rounded-full px-2 text-xs font-semibold", tone)}>{n}</span>;
  const extras: Record<string, React.ReactNode> = {
    approvals: count(pending, "bg-accent text-black"),
    issues: count(issues, critical ? "bg-bad text-bg" : undefined), "/audits": count(issues, critical ? "bg-bad text-bg" : undefined),
    "/recommendations": count(proposed), growth: count(proposed),
    agents: running && <span role="img" aria-label="Running" className="size-2 animate-pulse rounded-full bg-good" />,
  };
  const words = find.trim().toLowerCase();
  const row = "relative flex items-center gap-3 rounded-lg px-3 transition-colors";
  const on = "bg-gold/10 text-gold before:absolute before:inset-y-2 before:-left-3 before:w-[3px] before:rounded-r before:bg-gold";
  const off = "text-muted hover:bg-raised hover:text-text";
  const section = (x: Section) => {
    const items = words ? x.items.filter((i) => (x.label + " " + i.label).toLowerCase().includes(words)) : x.items;
    if (!items.length) return null;
    const Icon = x.icon, inside = current === x.id;
    if (small || (!x.listed && !words) || x.items.length === 1) return <Link key={x.id} href={withSite(x.items[0].href)} title={small ? x.label : undefined} aria-label={x.label} aria-current={inside ? "page" : undefined} className={cx(row, "h-10 font-medium", small && "justify-center", inside ? on : off)}><Icon size={18} className="shrink-0" />{!small && <><span className="flex-1 truncate">{x.label}</span>{extras[x.id]}</>}</Link>;
    const expanded = !!words || open === x.id;
    return <div key={x.id}>
      <button type="button" aria-expanded={expanded} onClick={() => setOpen(open === x.id ? "" : x.id)} className={cx(row, "h-10 w-full text-left font-medium", inside && !expanded ? on : inside ? "text-text hover:bg-raised" : off)}><Icon size={18} className="shrink-0" /><span className="flex-1 truncate">{x.label}</span>{!expanded && extras[x.id]}<ChevronDown size={14} className={cx("shrink-0 text-faint transition-transform", expanded && "rotate-180")} /></button>
      {expanded && <ul className="mb-1 ml-5 space-y-0.5 border-l border-line pl-2">{items.map((i) => <li key={i.href}><Link href={withSite(i.href)} aria-current={here === i.href ? "page" : undefined} className={cx("flex min-h-8 items-center gap-2 rounded-md px-3 py-1", here === i.href ? "bg-gold/10 font-medium text-gold" : off)}><span className="flex-1">{i.label}</span>{extras[i.href]}</Link></li>)}</ul>}
    </div>;
  };

  return (
    <div className="flex min-h-dvh">
      {drawer && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setDrawer(false)} />}
      <aside className={cx("print:hidden fixed inset-y-0 left-0 z-40 flex h-dvh shrink-0 flex-col border-r border-line bg-bg transition-[width] lg:sticky lg:top-0", drawer ? "w-[260px]" : cx("max-lg:hidden", collapsed ? "w-[72px]" : "w-[260px]"))}>
        <div className={cx("flex items-center px-4", small ? "flex-col gap-2 pb-2 pt-4" : "h-16 justify-between")}>
          <Link href={withSite("/")} aria-label="RankPilot AI, go to the dashboard" className="rounded-lg">{small ? <LogoMark /> : <Logo />}</Link>
          <button type="button" className="rounded-md p-1.5 text-faint hover:bg-raised hover:text-text max-lg:hidden" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={() => { localStorage.setItem("sidebar", collapsed ? "" : "collapsed"); setCollapsed(!collapsed); }}>{collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}</button>
          <button type="button" className="rounded-md p-1.5 text-faint lg:hidden" aria-label="Close menu" onClick={() => setDrawer(false)}><X size={18} /></button>
        </div>
        <Switcher sites={list} collapsed={small} />
        {!small && <div className="px-3 pt-3"><input type="search" className="input" placeholder="Find a page" aria-label="Find a page" value={find} onChange={(e) => setFind(e.target.value)} /></div>}
        <nav ref={menu} className="mt-3 flex-1 space-y-4 overflow-y-auto px-3 pb-4" aria-label="Main">
          {NAV.map((g) => { const list = g.sections.map(section).filter(Boolean); return list.length > 0 && <div key={g.label} className="space-y-0.5">{!small && <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-faint">{g.label}</p>}{list}</div>; })}
        </nav>
        <div className="space-y-0.5 border-t border-line p-3">
          <Link href={broken.length ? "/websites" : "/agents"} title={statusText} className={cx("flex h-9 items-center gap-3 rounded-lg px-3 text-xs text-muted hover:bg-raised", small && "justify-center")}><span className={cx("mx-1 size-2 shrink-0 rounded-full", statusColor)} />{!small && <span className="min-w-0"><span className="block truncate">{statusText}</span>{system.data?.nextNightlyRun && <span className="block truncate text-faint">Next daily run {when(system.data.nextNightlyRun)}</span>}</span>}</Link>
          {!auth.data!.loginOff && <button type="button" title="Log out" aria-label="Log out" className={cx("flex h-10 w-full items-center gap-3 rounded-lg px-3 text-muted hover:bg-raised hover:text-text", small && "justify-center")} onClick={async () => { await send("POST", "auth/logout"); location.href = "/login"; }}><LogOut size={18} className="shrink-0" />{!small && <span className="truncate">{auth.data!.user!.email}</span>}</button>}
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <TopBar here={here} sites={scoped} workerDown={!!system.data && !system.data.worker} freeBytes={system.data?.freeBytes ?? null} canRun={auth.data!.user!.role !== "viewer"} onMenu={() => setDrawer(true)} onStarted={() => sites.mutate()} />
        <main className="p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
