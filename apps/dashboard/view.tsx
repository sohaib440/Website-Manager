"use client";
import { num, pathOf, useApi, useSite, when } from "@/lib";
import { Badge, Card, Empty, Loaded, Stat } from "@/ui";

type Row = Record<string, unknown>;
interface View { stats?: [string, string | number | null][]; notes?: string[]; tables?: { title?: string; cols: [string, string, string?][]; rows: Row[]; empty: string }[]; pre?: { title: string; text: string }[] }

const GOOD = ["completed", "success", "passed", "merged", "ok", "indexable", "yes", "found", "fast"], WARN = ["running", "pending", "in_progress", "queued", "medium", "duplicate", "average", "approval", "drop", "checking", "preparing"], BAD = ["failed", "failure", "error", "critical", "high", "blocked", "missing", "slow", "problem"];
export const Status = ({ s }: { s: string }) => <Badge tone={GOOD.includes(s) ? "good" : WARN.includes(s) ? "warn" : BAD.includes(s) ? "bad" : "plain"}>{(s[0].toUpperCase() + s.slice(1)).replaceAll("_", " ")}</Badge>;
const RIGHT = ["num", "pos", "pct", "ms", "bytes"];
const isUrl = (v: unknown): v is string => typeof v === "string" && /^https?:\/\//.test(v);

function Cell({ v, t }: { v: unknown; t?: string }) {
  if (v === null || v === undefined || v === "") return <span className="text-faint">{t === "url" || t === "status" ? "" : "-"}</span>;
  switch (t) {
    case "url": return isUrl(v) ? <a href={v} target="_blank" rel="noreferrer" title={v} className="break-all hover:text-gold">{pathOf(v) === "/" || /github\.com/.test(v) ? v.replace(/^https?:\/\//, "") : pathOf(v)}</a> : <>{String(v)}</>;
    case "num": return <>{num(Number(v))}</>;
    case "pos": return <>{num(Number(v), 1)}</>;
    case "pct": return <>{num(Number(v), 1)}%</>;
    case "ms": return <>{Number(v) >= 1000 ? `${num(Number(v) / 1000, 1)} s` : `${num(Number(v))} ms`}</>;
    case "bytes": return <>{num(Number(v) / 1024)} KB</>;
    case "date": return <span className="whitespace-nowrap text-muted">{when(String(v))}</span>;
    case "status": return <Status s={String(v)} />;
    case "list": return Array.isArray(v) && v.length ? <ul className="space-y-0.5">{v.map((x, i) => <li key={i} className="break-all">{String(x)}</li>)}</ul> : <span className="text-faint">None</span>;
    default: return <span className="[overflow-wrap:anywhere]" dir="auto">{String(v)}</span>;
  }
}

/** Shows any page the API describes as numbers and tables. */
export function ServerView({ path }: { path: string }) {
  const { site, withSite } = useSite();
  const q = useApi<View>(withSite(`view/${path}`), { refreshInterval: /^(tasks|agents)/.test(path) ? 5000 : 0 });
  return <Loaded q={q}>{(v) => <div className="space-y-6">
    {v.notes?.map((n) => <p key={n} className="max-w-3xl text-muted [overflow-wrap:anywhere]">{n}</p>)}
    {v.stats && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{v.stats.map(([l, x]) => <Stat key={l} label={l} value={x === null ? null : typeof x === "number" ? num(x) : x} />)}</div>}
    {v.tables?.map((t, i) => <DataTable key={i} {...t} showSite={!site} />)}
    {v.pre?.map((p) => <Card key={p.title} title={p.title}><pre className="overflow-auto p-4 text-xs text-muted">{p.text}</pre></Card>)}
  </div>}</Loaded>;
}
export function DataTable({ title, cols, rows, empty, showSite }: { title?: string; cols: [string, string, string?][]; rows: Row[]; empty: string; showSite?: boolean }) {
  const withSite = showSite && rows.some((r) => r.site);
  return <Card title={title}>{!rows.length ? <Empty title={empty} /> : <div className="overflow-x-auto"><table className="table"><thead><tr>{withSite && <th>Website</th>}{cols.map(([k, l, t]) => <th key={k} className={RIGHT.includes(t ?? "") ? "num" : ""}>{l}</th>)}</tr></thead><tbody>
    {rows.map((r, i) => <tr key={i}>{withSite && <td className="whitespace-nowrap text-muted">{String(r.site ?? "")}</td>}{cols.map(([k, , t]) => <td key={k} className={RIGHT.includes(t ?? "") ? "num" : "max-w-md"}><Cell v={r[k]} t={t} /></td>)}</tr>)}
  </tbody></table>{rows.length >= 500 && <p className="px-4 py-3 text-xs text-faint">Showing the first 500.</p>}</div>}</Card>;
}
