import type { Website } from "@prisma/client";
import { api } from "./net.ts";
import { getSetting } from "./settings.ts";

export interface SerpPage { position: number; title: string; url: string; snippet: string }
export interface Serp { pages: SerpPage[]; questions: string[]; related: string[] }
interface Account { total_searches_left?: number; plan_searches_left?: number; searches_per_month?: number }
interface Reply { error?: string; organic_results?: { position?: number; title?: string; link?: string; snippet?: string }[]; related_questions?: { question?: string }[]; related_searches?: { query?: string }[] }

const letters = "abcdefghijklmnopqrstuvwxyz".split(""), pairs = letters.flatMap((a) => letters.map((b) => a + b));
const lookup = (type: "region" | "language") => {
  const names = new Intl.DisplayNames(["en"], { type, fallback: "none" }), found = new Map<string, string>();
  for (const c of pairs) { const n = names.of(type === "region" ? c.toUpperCase() : c)?.toLowerCase(); if (n && !found.has(n)) found.set(n, c); }
  return found;
};
let regions: Map<string, string> | undefined, languages: Map<string, string> | undefined;
/** Google's country and language for a website. The United States and English when they are not known. */
export function googlePlace(w: Pick<Website, "country" | "language">) {
  const country = w.country?.trim().toLowerCase() ?? "", language = w.language?.trim().toLowerCase() ?? "";
  const gl = (regions ??= lookup("region")).get(country) ?? ({ uk: "gb", usa: "us", uae: "ae" } as Record<string, string>)[country] ?? "us";
  return { gl: gl === "gb" ? "uk" : gl, hl: (languages ??= lookup("language")).get(language) ?? "en", country: new Intl.DisplayNames(["en"], { type: "region" }).of(gl.toUpperCase())! };
}

async function key() {
  const k = await getSetting("serpapiKey");
  if (!k) throw new Error("Connect SerpApi in Settings > SEO Tools first");
  return k;
}
/** Asking this is free and does not use a search. */
export async function serpAccount(): Promise<{ left: number; perMonth: number | null }> {
  const a = await api<Account>("SerpApi", `https://serpapi.com/account.json?${new URLSearchParams({ api_key: await key() })}`, {}, 1, 20_000);
  return { left: a.total_searches_left ?? a.plan_searches_left ?? 0, perMonth: a.searches_per_month ?? null };
}
/** One Google search. Uses one search from the monthly allowance. */
export async function searchGoogle(q: string, w: Pick<Website, "country" | "language">): Promise<Serp> {
  const { gl, hl } = googlePlace(w);
  const r = await api<Reply>("SerpApi", `https://serpapi.com/search.json?${new URLSearchParams({ engine: "google", q, gl, hl, api_key: await key() })}`, {}, 0, 60_000);
  // Google finding nothing is reported as an error, but it is a normal answer.
  if (r.error && !/hasn't returned any results/i.test(r.error)) throw new Error(`SerpApi: ${r.error}`);
  return {
    pages: (r.organic_results ?? []).filter((x) => /^https?:\/\//.test(x.link ?? "")).map((x, i) => ({ position: x.position ?? i + 1, title: x.title ?? "", url: x.link!, snippet: x.snippet ?? "" })),
    questions: (r.related_questions ?? []).map((x) => x.question ?? "").filter(Boolean).slice(0, 6),
    related: (r.related_searches ?? []).map((x) => x.query ?? "").filter(Boolean).slice(0, 8),
  };
}
