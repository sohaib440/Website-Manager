"use client";
import { ChevronDown } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useDismiss } from "@/topbar";
import { Button, cx } from "@/ui";

/** The same periods as Search Console. Every period ends on the last day Google has completed. */
export type By = "day" | "week" | "month";
export type Period = { days: number } | { from: string; to: string };
const SHORT: [number, string][] = [[7, "7 days"], [28, "28 days"], [90, "3 months"]];
const LONG: [number, string][] = [[180, "6 months"], [365, "12 months"], [480, "16 months"]];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const date = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
/** "27 Dec 2026", "1 to 7 Dec 2026" or "28 Dec 2025 to 3 Jan 2026" */
export function span(from: string, to: string) {
  const full = date(to, { day: "numeric", month: "short", year: "numeric" });
  if (from === to) return full;
  return `${date(from, { day: "numeric", ...(from.slice(0, 7) !== to.slice(0, 7) && { month: "short" }), ...(from.slice(0, 4) !== to.slice(0, 4) && { year: "numeric" }) })} to ${full}`;
}
export const axisDate = (by: By, long: boolean) => (d: string) => date(d, by === "month" || long ? { month: "short", year: "2-digit", ...(by !== "month" && { day: "numeric" }) } : { day: "numeric", month: "short" });

export const periodQuery = (p: Period) => ("days" in p ? `days=${p.days}` : `from=${p.from}&to=${p.to}`);

/** Starts from the page address, so a link can open another page with the same period. */
export function usePeriod(start = 28) {
  const q = useSearchParams(), days = Number(q.get("days")), from = q.get("from") ?? "", to = q.get("to") ?? "", by = q.get("by");
  const [period, setPeriod] = useState<Period>(ISO.test(from) && ISO.test(to) ? { from, to } : { days: [...SHORT, ...LONG].some(([d]) => d === days) ? days : start });
  const [group, setGroup] = useState<By>(by === "week" || by === "month" ? by : "day");
  const daysIn = (p: Period) => ("days" in p ? p.days : (Date.parse(p.to) - Date.parse(p.from)) / 864e5 + 1);
  return {
    period, by: group, query: periodQuery(period),
    // Weeks and months need a period with several of them, otherwise the chart compares a full month with a day or two.
    setBy: (b: By) => { setGroup(b); if ("days" in period) { if (b === "month" && period.days < 90) setPeriod({ days: 180 }); if (b === "week" && period.days < 28) setPeriod({ days: 90 }); } },
    setPeriod: (p: Period) => { setPeriod(p); if (daysIn(p) < (group === "month" ? 60 : group === "week" ? 14 : 0)) setGroup("day"); },
  };
}

export interface DayRow { date: string; clicks: number; impressions: number; position: number | null }
export interface Bucket extends DayRow { to: string }
/** Joins days into weeks (from Monday) or months. Clicks and impressions add up; position is an average weighted by impressions. */
export function groupDays<T extends DayRow>(days: T[], by: By, keyOf: (d: T) => string = (d) => d.date): Bucket[] {
  const key = (d: string) => { if (by === "day") return d; if (by === "month") return d.slice(0, 7); const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
  const out = new Map<string, Bucket & { weight: number }>();
  for (const d of days) {
    const k = key(keyOf(d)), b = out.get(k) ?? { date: d.date, to: d.date, clicks: 0, impressions: 0, position: null, weight: 0 };
    b.to = d.date; b.clicks += d.clicks; b.impressions += d.impressions; b.weight += (d.position ?? 0) * d.impressions;
    out.set(k, b);
  }
  return [...out.values()].map(({ weight, ...b }) => ({ ...b, position: b.impressions ? weight / b.impressions : null }));
}

const GROUP = "flex rounded-lg border border-line bg-card p-0.5";
const item = (on: boolean) => cx("rounded-md px-3 py-1 font-medium whitespace-nowrap", on ? "bg-raised" : "text-muted hover:text-text");

export function ByPicker({ value, onChange }: { value: By; onChange: (b: By) => void }) {
  return <div className={GROUP} role="group" aria-label="Show the chart by">{([["day", "Daily"], ["week", "Weekly"], ["month", "Monthly"]] as [By, string][]).map(([id, l]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={item(value === id)}>{l}</button>)}</div>;
}

export function PeriodPicker({ value, onChange, available }: { value: Period; onChange: (p: Period) => void; available?: { from: string; to: string } | null }) {
  const [open, setOpen] = useState(false);
  const box = useDismiss<HTMLDivElement>(open, () => setOpen(false));
  const days = "days" in value ? value.days : 0, long = LONG.find(([d]) => d === days), custom = "from" in value ? value : null;
  const [from, setFrom] = useState(custom?.from ?? ""), [to, setTo] = useState(custom?.to ?? "");
  const pick = (p: Period) => { setOpen(false); onChange(p); };
  return <div ref={box} className={cx(GROUP, "relative")} role="group" aria-label="Period">
    {SHORT.map(([d, l]) => <button key={d} type="button" aria-pressed={days === d} onClick={() => pick({ days: d })} className={item(days === d)}>{l}</button>)}
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cx(item(!!long || !!custom), "flex items-center gap-1")}>{long?.[1] ?? (custom ? span(custom.from, custom.to) : "More")}<ChevronDown size={14} /></button>
    {open && <div className="absolute right-0 top-10 z-30 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-card p-1 shadow-xl max-sm:left-0 max-sm:right-auto">
      {LONG.map(([d, l]) => <button key={d} type="button" aria-pressed={days === d} onClick={() => pick({ days: d })} className={cx("block w-full rounded-md px-3 py-2 text-left hover:bg-raised", days === d && "font-semibold text-gold")}>{l}</button>)}
      <form className="mt-1 space-y-3 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); pick({ from, to }); }}>
        <p className="font-medium">Custom dates</p>
        <div className="grid grid-cols-2 gap-2">{([["From", from, setFrom, available?.from, to || available?.to], ["To", to, setTo, from || available?.from, available?.to]] as const).map(([l, v, set, min, max]) => <label key={l} className="block text-xs text-muted">{l}<input type="date" required className="input mt-1 !px-2" value={v} min={min} max={max} onChange={(e) => set(e.target.value)} /></label>)}</div>
        <Button kind="primary" type="submit" className="w-full">Apply</Button>
      </form>
    </div>}
  </div>;
}
