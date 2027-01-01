"use client";
import { useSearchParams } from "next/navigation";
import useSWR, { type SWRConfiguration } from "swr";

export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch(`/api/${path}`, init); } catch { throw new ApiError("RankPilot is not responding. Is it still running?", 0); }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(body?.error ?? "The RankPilot API is not responding", res.status);
  return body as T;
}
export const send = <T = unknown>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown) =>
  request<T>(path, { method, headers: { "x-rankpilot": "1", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
export function useApi<T>(path: string | null, opts?: SWRConfiguration) {
  const q = useSWR<T, ApiError>(path, (p: string) => request<T>(p), opts);
  // SWR only updates a component that has read these. Reading them here covers components that pass `q` on and show it later.
  void q.data; void q.error;
  return q;
}

/** The website chosen in the switcher lives in the URL, so links and refresh keep it. */
export function useSite() {
  const site = useSearchParams().get("site") ?? "";
  return { site, withSite: (path: string) => (site ? `${path}${path.includes("?") ? "&" : "?"}site=${encodeURIComponent(site)}` : path) };
}

export interface Site {
  id: string; name: string; domain: string; status: string; niche: string | null; country: string | null; language: string | null; objective: string | null;
  maxPages: number; repo: string | null; branch: string | null; framework: string | null;
  googleConnectionId: string | null; gscProperty: string | null; ga4Property: string | null; adsenseAccount: string | null;
  lastCrawl: { status: string; error: string | null; truncated: boolean; createdAt: string } | null;
  running: string[]; syncErrors: { source: string; error: string }[]; issues: Partial<Record<Severity, number>>; proposed: number; pending: number; groupName: string | null; googleChecked: string | null;
}
export type Severity = "critical" | "high" | "medium" | "low";
export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];
export interface Named { website: { name: string; domain: string } }
export interface Comparison { source: string; state: "not_connected" | "waiting" | "ok" | "error"; error?: string | null; through?: string | null; days: number; current?: Record<string, number>; previous?: Record<string, number> | null; currency?: string }
export interface Metrics {
  sites: { id: string; name: string; domain: string; sources: Record<"gsc" | "ga4" | "adsense", Comparison> }[];
  daily: { gsc: { date: string; clicks: number; impressions: number }[]; ga4: { date: string; sessions: number }[]; adsense: { date: string; currency: string; earnings: number }[] };
}
export interface Rec extends Named { ai: string | null; id: string; websiteId: string; title: string; category: string; problem: string; evidence: string; action: string; url: string | null; impact: string; risk: string; status: string; createdAt: string }

export const num = (n: number, digits = 0) => n.toLocaleString("en-US", { maximumFractionDigits: digits });
export const money = (n: number, currency?: string) => currency ? n.toLocaleString("en-US", { style: "currency", currency }) : num(n, 2);
export const when = (d: string | number | null | undefined) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Never");
export const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const pathOf = (url: string) => { try { const u = new URL(url); return u.pathname + u.search; } catch { return url; } };

/** Adds one measure across websites. `previous` is null unless every included website has a fair comparison. */
export function total(sites: Metrics["sites"], source: "gsc" | "ga4" | "adsense", key: string, currency?: string) {
  const connected = sites.map((s) => s.sources[source]).filter((c) => c.state !== "not_connected");
  const withData = connected.filter((c) => c.current && (!currency || (c.currency || currency) === currency));
  return {
    failed: connected.some((c) => c.state === "error"),
    connected: connected.length, included: withData.length,
    current: withData.length ? withData.reduce((a, c) => a + c.current![key], 0) : null,
    previous: withData.length && withData.every((c) => c.previous) ? withData.reduce((a, c) => a + c.previous![key], 0) : null,
    through: withData.map((c) => c.through!).sort()[0] ?? null,
  };
}
