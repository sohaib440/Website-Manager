import type { Prisma, Website } from "@prisma/client";
import { profileWebsite } from "./ai.ts";
import type { Usage } from "./claude.ts";
import type { CrawlResult, Page } from "./crawler.ts";
import { db } from "./db.ts";
import { inspectRepo, listRepos } from "./github.ts";
import { bareDomain, matchGoogle } from "./google.ts";
import { errorText } from "./net.ts";
import { getSetting } from "./settings.ts";

const COUNTRIES: Record<string, string> = { pk: "Pakistan", in: "India", uk: "United Kingdom", ae: "United Arab Emirates", sa: "Saudi Arabia", bd: "Bangladesh", au: "Australia", ca: "Canada", nz: "New Zealand", ie: "Ireland", za: "South Africa", ng: "Nigeria", ke: "Kenya", de: "Germany", fr: "France", es: "Spain", it: "Italy", nl: "Netherlands", se: "Sweden", no: "Norway", dk: "Denmark", pl: "Poland", tr: "Turkey", br: "Brazil", mx: "Mexico", jp: "Japan", kr: "South Korea", sg: "Singapore", my: "Malaysia", ph: "Philippines", qa: "Qatar", kw: "Kuwait", om: "Oman", us: "United States" };

export const countryOf = (domain: string): string | null => COUNTRIES[domain.split(":")[0].split(".").at(-1)!] ?? null;

export function languageOf(lang: string | null): string | null {
  if (!lang) return null;
  try { return new Intl.DisplayNames("en", { type: "language", fallback: "none" }).of(lang.split(/[-_]/)[0]) ?? null; } catch { return null; }
}

/** The site's own name if it declares one, otherwise the part of the title that looks like the domain. */
export function siteNameOf(home: Page, domain: string): string | null {
  if (home.siteName) return home.siteName.slice(0, 100);
  const simple = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const label = simple(bareDomain(domain).split(".")[0]);
  const part = home.title?.split(/\s+[|\-–—:·•]\s+|\s*\|\s*/).find((p) => simple(p).length > 2 && (label.includes(simple(p)) || simple(p).includes(label)));
  return part?.trim().slice(0, 100) || null;
}

/** Fills in only what is still empty. Anything the owner typed or chose is kept. */
export async function detectProfile(w: Website, crawl: CrawlResult | null, log: (m: string) => unknown) {
  const data: Prisma.WebsiteUncheckedUpdateInput = {};
  const found: string[] = [];
  const set = (field: "name" | "language" | "country" | "niche" | "objective" | "framework", label: string, value: string | null | undefined) => {
    if (!value) return;
    data[field] = value;
    found.push(`${label}: ${value}`);
  };
  let usage: Usage | undefined;

  const home = crawl?.pages.find((p) => p.url === crawl.startUrl && p.status === 200 && p.isHtml);
  if (home) {
    if (w.name === w.domain) set("name", "Name", siteNameOf(home, w.domain));
    if (!w.language) set("language", "Language", languageOf(home.lang));
    if (!w.framework) set("framework", "Built with", home.platform);
    if (!w.niche) {
      try {
        const r = await profileWebsite({ domain: w.domain, home: { title: home.title, description: home.description, headings: home.h1, text: home.excerpt }, otherPages: crawl!.pages.filter((p) => p !== home && p.title).slice(0, 25).map((p) => p.title) });
        if ("skipped" in r) log(`Topic and goal not detected: ${r.skipped}`);
        else {
          usage = r.usage;
          set("niche", "About", r.value.topic.slice(0, 300));
          if (!w.objective) set("objective", "Goal", r.value.goal.slice(0, 300));
          if (!w.country) set("country", "Country", r.value.country?.slice(0, 100));
        }
      } catch (e) { log(`Topic and goal not detected: ${errorText(e)}`); }
    }
  }
  if (!w.country && !data.country) set("country", "Country", countryOf(w.domain));

  if (w.googleAuto && !w.googleConnectionId) {
    const m = await matchGoogle(w.domain, log);
    if (m) { Object.assign(data, m.data); found.push(`Google: ${m.labels.join(", ")}`); }
  }
  if (w.repoAuto && !w.repo && (await getSetting("githubToken"))) {
    try {
      const matches = (await listRepos()).filter((r) => r.homepage && bareDomain(r.homepage) === bareDomain(w.domain));
      if (matches.length === 1) {
        Object.assign(data, { repo: matches[0].name, ...(await inspectRepo(matches[0].name)) });
        found.push(`GitHub: ${matches[0].name}`);
      }
    } catch (e) { log(`GitHub not checked: ${errorText(e)}`); }
  }
  // The owner may have edited the website while it was being crawled, so write only if it is unchanged there.
  if (Object.keys(data).length) {
    const now = await db.website.findUniqueOrThrow({ where: { id: w.id } });
    for (const k of Object.keys(data) as (keyof Website)[]) if (now[k] !== w[k]) delete (data as Record<string, unknown>)[k];
    await db.website.update({ where: { id: w.id }, data });
  }
  return { summary: found.length ? `Detected ${found.join("; ")}` : "Nothing new to detect", usage };
}
