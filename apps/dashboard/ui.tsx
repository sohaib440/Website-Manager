"use client";
import { AlertTriangle, ArrowDown, ArrowUp, Info, OctagonAlert, Loader2, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { day, num, useSite, type ApiError, type Severity, type Site } from "@/lib";
import { findLeaf } from "@/nav";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** On a page with several views it shows the name of the page, and the views as tabs below it. */
export function PageHeader({ title, text, children }: { title: string; text?: string; children?: React.ReactNode }) {
  const here = usePathname(), { withSite } = useSite(), section = findLeaf(here)?.section, tabs = section && !section.listed && section.items.length > 1 ? section.items : null;
  const head = <header className={cx(tabs ? "mb-4" : "mb-6", "flex flex-wrap items-start justify-between gap-3")}><div><h1 className="text-xl font-semibold">{tabs ? section!.label : title}</h1>{text && <p className="mt-1 max-w-2xl text-muted">{text}</p>}</div>{children && <div className="flex flex-wrap gap-2">{children}</div>}</header>;
  return tabs ? <>{head}<nav aria-label={section!.label} className="mb-6 flex gap-1 overflow-x-auto border-b border-line print:hidden">{tabs.map((t) => <Link key={t.href} href={withSite(t.href)} scroll={false} aria-current={t.href === here ? "page" : undefined} className={cx("-mb-px shrink-0 border-b-2 px-3 py-2.5 font-medium", t.href === here ? "border-gold text-text" : "border-transparent text-muted hover:text-text")}>{t.label}</Link>)}</nav></> : head;
}
export const Card = ({ title, action, children, className }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) => (
  <section className={cx("min-w-0 rounded-xl border border-line bg-card", className)}>
    {title && <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3"><h2 className="font-medium">{title}</h2>{action}</div>}
    {children}
  </section>
);
export function Button({ kind = "normal", busy, className, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "normal" | "danger"; busy?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} className={cx("inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg border px-3 py-1.5 font-medium transition-colors disabled:opacity-50", kind === "primary" ? "border-accent bg-accent text-black hover:bg-[#e2c04e]" : kind === "danger" ? "border-line text-bad hover:bg-bad/10" : "border-line hover:bg-raised", className)}>{busy && <Loader2 size={14} className="animate-spin" />}{children}</button>;
}
const TONES = { good: "bg-good/15 text-good", warn: "bg-warn/15 text-warn", bad: "bg-bad/15 text-bad", plain: "bg-raised text-muted" };
export const Badge = ({ tone = "plain", children }: { tone?: keyof typeof TONES; children: React.ReactNode }) => <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium", TONES[tone])}>{children}</span>;
export function SeverityBadge({ s }: { s: Severity }) {
  const [tone, Icon] = ({ critical: ["bad", OctagonAlert], high: ["bad", AlertTriangle], medium: ["warn", AlertTriangle], low: ["plain", Info] } as const)[s];
  return <Badge tone={tone}><Icon size={12} />{s[0].toUpperCase() + s.slice(1)}</Badge>;
}
/** The website's own logo, or its first letter when it has none. The tile is white because most logos are made for white pages. */
export function SiteLogo({ site, className }: { site: Pick<Site, "id" | "name" | "domain">; className: string }) {
  const src = `/api/websites/${site.id}/logo?d=${encodeURIComponent(site.domain)}`;
  const [failed, setFailed] = useState("");
  if (failed === src) return <span aria-hidden className={cx("grid shrink-0 place-items-center bg-raised font-semibold text-gold", className)}>{site.name.trim()[0]?.toUpperCase()}</span>;
  return <img src={src} alt="" onError={() => setFailed(src)} className={cx("shrink-0 bg-white object-contain", className)} />;
}
export const Empty = ({ title, children }: { title: string; children?: React.ReactNode }) => <div className="px-6 py-12 text-center"><p className="font-medium">{title}</p>{children && <div className="mx-auto mt-1 max-w-md text-muted">{children}</div>}</div>;
export const ErrorNote = ({ children }: { children: React.ReactNode }) => <p role="alert" className="flex items-start gap-2 rounded-lg bg-bad/10 px-3 py-2 text-bad [overflow-wrap:anywhere]"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><span>{children}</span></p>;

/** Shows loading and errors until the data is there. */
export function Loaded<T>({ q, children }: { q: { data?: T; error?: ApiError }; children: (d: T) => React.ReactNode }) {
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.error) return <ErrorNote>{q.error.message}</ErrorNote>;
  return <div className="flex justify-center py-16 text-faint" role="status" aria-label="Loading"><Loader2 className="animate-spin" /></div>;
}

export function Change({ current, previous }: { current: number; previous: number | null }) {
  if (!previous) return <span className="text-xs text-faint">{previous === null ? "Not enough history to compare" : "Nothing in the period before"}</span>;
  const p = ((current - previous) / previous) * 100;
  if (Math.abs(p) < 0.5) return <span className="text-xs text-faint">No change vs previous 28 days</span>;
  const Icon = p > 0 ? ArrowUp : ArrowDown;
  return <span className="flex items-center gap-1 text-xs text-faint"><span className={cx("flex items-center gap-0.5 font-medium", p > 0 ? "text-good" : "text-bad")}><Icon size={12} />{num(Math.abs(p), Math.abs(p) < 10 ? 1 : 0)}%</span>vs previous 28 days</span>;
}
export function Stat({ label, value, children }: { label: string; value: string | null; children?: React.ReactNode }) {
  return <div className="rounded-xl border border-line bg-card p-4"><p className="text-muted">{label}</p><p className={cx("mt-1 text-2xl font-semibold", value === null && "text-faint")}>{value ?? "No data"}</p><div className="mt-1 min-h-4">{children}</div></div>;
}

export function TrendChart({ data, field, format = (n) => num(n), reversed, tick = day, label = day }: { reversed?: boolean; tick?: (d: string) => string; label?: (d: string) => string; data: Record<string, string | number>[]; field: string; format?: (n: number) => string }) {
  return (
    <ResponsiveContainer>
      <AreaChart data={data} margin={{ left: 0, right: 12, top: 4 }}>
        <CartesianGrid vertical={false} stroke="var(--color-line)" />
        <XAxis dataKey="date" tickFormatter={tick} tick={{ fill: "var(--color-faint)", fontSize: 11 }} tickLine={false} axisLine={{ stroke: "var(--color-line)" }} minTickGap={48} />
        <YAxis reversed={reversed} domain={reversed ? [1, "auto"] : undefined} tickFormatter={(n: number) => format(n)} tick={{ fill: "var(--color-faint)", fontSize: 11 }} tickLine={false} axisLine={false} width={56} />
        <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--color-faint)" }} content={({ active, payload, label: at }) => active && payload?.length ? <div className="rounded-lg border border-line bg-raised px-3 py-2 text-xs"><p className="text-muted">{label(String(at))}</p><p className="mt-0.5 font-semibold">{format(Number(payload[0].value))}</p></div> : null} />
        <Area isAnimationActive={false} dataKey={field} type="linear" stroke="var(--color-series)" strokeWidth={2} fill="var(--color-series)" fillOpacity={reversed ? 0 : 0.12} dot={data.length === 1} activeDot={{ r: 4, stroke: "var(--color-card)", strokeWidth: 2 }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
export function Trend({ title, data, field, format = (n) => num(n), reversed }: { reversed?: boolean; title: string; data: Record<string, string | number>[]; field: string; format?: (n: number) => string }) {
  return (
    <Card title={title}>
      {data.length < 2 ? <Empty title="No data yet" /> : (
        <>
          <div className="h-56 px-2 pt-4" role="img" aria-label={`${title}, daily. The same values are in the table below.`}>
            <TrendChart data={data} field={field} format={format} reversed={reversed} />
          </div>
          <details className="border-t border-line px-4 py-2 text-xs text-muted"><summary className="cursor-pointer">Show as table</summary><div className="mt-2 max-h-56 overflow-auto"><table className="w-full"><tbody>{[...data].reverse().map((r) => <tr key={String(r.date)}><td className="py-1">{day(String(r.date))}</td><td className="num">{format(Number(r[field]))}</td></tr>)}</tbody></table></div></details>
        </>
      )}
    </Card>
  );
}
/** A form that slides over the page, so the list behind it keeps its place. The browser keeps the keyboard inside it. */
export function Panel({ title, onClose, children, reading }: { title: string; onClose: () => void; children: React.ReactNode; /** For long text: wider, and it opens at the top. */ reading?: boolean | "medium" }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = box.current; if (d && !d.open) { d.showModal(); if (reading) d.scrollTop = 0; else d.querySelector<HTMLElement>("form input, form textarea")?.focus(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <dialog ref={box} aria-label={title} onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); onClose(); } }} className={cx("fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full overflow-y-auto border-l border-line bg-card text-text backdrop:bg-black/60", reading === "medium" ? "max-w-3xl" : reading ? "max-w-6xl" : "max-w-xl")}>
    <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-card px-5 py-4"><h2 className="text-base font-semibold">{title}</h2><button type="button" aria-label="Close" onClick={onClose} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-raised hover:text-text"><X size={18} /></button></div>
    {children}
  </dialog>;
}
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return <div className="mb-4 flex flex-wrap gap-1" role="group">{items.map(([id, label]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={cx("rounded-lg px-3 py-1.5 font-medium", value === id ? "bg-raised text-text" : "text-muted hover:text-text")}>{label}</button>)}</div>;
}
export const Field = ({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) => <label className="block"><span className="mb-1.5 block font-medium">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-faint [overflow-wrap:anywhere]">{hint}</span>}</label>;
