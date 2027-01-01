"use client";
import { Search } from "lucide-react";
import { num } from "@/lib";
import { cx } from "@/ui";

/** Shared by the Keywords and Rankings pages. */
export const RANK_BANDS = ["Top 3", "4 to 10", "11 to 20", "21 to 50", "Below 50"];
export const bandOf = (position: number) => { const p = Math.round(position); return p <= 3 ? 0 : p <= 10 ? 1 : p <= 20 ? 2 : p <= 50 ? 3 : 4; };
export const RankDot = ({ i }: { i: number | null }) => <span aria-hidden className={cx("size-2.5 shrink-0 rounded-sm", i === null && "border border-faint")} style={i === null ? undefined : { background: `var(--color-rank-${i + 1})` }} />;
export const Position = ({ value, none = "Not shown yet" }: { value: number | null | undefined; none?: string }) => value == null ? <span className="text-faint">{none}</span> : <span className="inline-flex items-center gap-1.5 tabular-nums" title={`${RANK_BANDS[bandOf(value)]} in Google`}><RankDot i={bandOf(value)} />{num(value, 1)}</span>;

/** Two or three choices that change the whole view. */
export function Switch<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: [T, string][]; label: string }) {
  return <div role="group" aria-label={label} className="inline-flex max-w-full rounded-lg border border-line bg-card p-0.5">{items.map(([id, l]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={cx("rounded-md px-3.5 py-1.5 font-medium", value === id ? "bg-raised" : "text-muted hover:text-text")}>{l}</button>)}</div>;
}
/** Filters with the number of rows behind each. */
export function Chips<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, string, number][] }) {
  return <div role="group" aria-label="Filter" className="flex flex-wrap gap-2">{items.map(([id, l, n]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={cx("flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium", value === id ? "border-gold/50 bg-gold/10 text-gold" : "border-line text-muted hover:text-text")}>{l}<span className="tabular-nums opacity-80">{num(n)}</span></button>)}</div>;
}
export function Finder<S extends string>({ value, onChange, label, sort, onSort, sorts }: { value: string; onChange: (v: string) => void; label: string; sort: S; onSort: (s: S) => void; sorts: [S, string][] }) {
  return <div className="flex w-full flex-wrap gap-2 sm:w-auto">
    <label className="relative min-w-48 flex-1 sm:w-64"><Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" /><span className="sr-only">{label}</span><input className="input !pl-9" type="search" placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} /></label>
    <select aria-label="Sort by" className="input !w-auto" value={sort} onChange={(e) => onSort(e.target.value as S)}>{sorts.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>
  </div>;
}
