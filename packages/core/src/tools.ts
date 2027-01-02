import { db } from "./db.ts";
import { testBing } from "./bing.ts";
import { gh } from "./github.ts";
import { listGoogleProperties } from "./google.ts";
import { api, errorText } from "./net.ts";
import { testPhotos } from "./photos.ts";
import { serpAccount } from "./serp.ts";
import { getSetting } from "./settings.ts";

export const TOOLS = ["search-console", "analytics", "adsense", "github", "pagespeed", "serpapi", "pixabay", "pexels", "bing", "dataforseo"] as const;
export type ToolId = (typeof TOOLS)[number];

const GOOGLE = { "search-console": ["gscProperty", "gsc", "Search Console"], analytics: ["ga4Property", "ga4", "Google Analytics"], adsense: ["adsenseAccount", "adsense", "AdSense"] } as const;

/** Asks the real service and says in one line that it works, or throws the reason why not. Every test is free. */
export async function testTool(id: ToolId): Promise<string> {
  if (id === "pagespeed") {
    const key = await getSetting("pagespeedKey");
    if (!key) throw new Error("Add a key first");
    await api("PageSpeed Insights", `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${new URLSearchParams({ url: "https://example.com/", strategy: "mobile", category: "performance", key })}`, {}, 0, 90_000);
    return "Working. Google accepted the key";
  }
  if (id === "serpapi") {
    const { left, perMonth } = await serpAccount();
    return `Working. ${left}${perMonth ? ` of ${perMonth}` : ""} searches left this month`;
  }
  if (id === "pexels" || id === "pixabay") return testPhotos(id);
  if (id === "bing") return testBing();
  if (id === "dataforseo") {
    const [login, password] = await Promise.all([getSetting("dataforseoLogin"), getSetting("dataforseoPassword")]);
    if (!login || !password) throw new Error("Add the login and password first");
    const r = await api<{ status_code: number; status_message: string; tasks?: { status_code: number; status_message: string; result?: { money?: { balance?: number } }[] | null }[] }>("DataForSEO", "https://api.dataforseo.com/v3/appendix/user_data", { headers: { authorization: `Basic ${Buffer.from(`${login}:${password}`).toString("base64")}` } }, 0).catch((e) => { throw /error 40[13]\b/.test(errorText(e)) ? new Error("DataForSEO did not accept this login and password") : e; });
    const t = r.tasks?.[0];
    if (r.status_code !== 20000 || !t || t.status_code !== 20000) throw new Error(`DataForSEO: ${t?.status_message ?? r.status_message}`);
    const balance = t.result?.[0]?.money?.balance;
    return `Working.${balance === undefined ? "" : ` Balance: $${balance.toFixed(2)}`}`;
  }
  const field = id === "github" ? "repo" : GOOGLE[id][0];
  const sites = (await db.website.findMany({ orderBy: { name: "asc" } })).filter((w) => w[field]);
  if (!sites.length) throw new Error("No website is connected to it yet");
  const problems: string[] = [];
  if (id === "github") {
    for (const w of sites) try { const r = await gh<{ permissions?: { push?: boolean } }>(`/repos/${w.repo}`); if (!r.permissions?.push) problems.push(`${w.name}: your GitHub account can only read ${w.repo}`); } catch (e) { problems.push(`${w.name}: ${errorText(e)}`); }
  } else {
    const [, list, label] = GOOGLE[id];
    const accounts = new Map(await Promise.all([...new Set(sites.map((w) => w.googleConnectionId!))].map(async (c) => [c, (await listGoogleProperties(c))[list]] as const)));
    for (const w of sites) { const a = accounts.get(w.googleConnectionId!)!; if (a.error) problems.push(`${w.name}: ${a.error}`); else if (!a.items.some((i) => i.id === w[field])) problems.push(`${w.name}: this Google account can no longer open its ${label} property`); }
  }
  if (problems.length) throw new Error(problems.join(". "));
  return `Working for ${sites.length === 1 ? sites[0].name : `${sites.length} websites`}`;
}
