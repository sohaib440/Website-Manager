import type { Website } from "@prisma/client";
import { db } from "./db.ts";
import { decrypt, encrypt } from "./crypto.ts";
import { addDays, isoDay } from "./dates.ts";
import { api } from "./net.ts";
import { getSetting } from "./settings.ts";

const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/webmasters.readonly", "https://www.googleapis.com/auth/analytics.readonly", "https://www.googleapis.com/auth/adsense.readonly"];
export const googleRedirectUri = () => `${process.env.APP_URL}/api/google/callback`;

async function clientCredentials() {
  const [id, secret] = await Promise.all([getSetting("googleClientId"), getSetting("googleClientSecret")]);
  if (!id || !secret) throw new Error("Add the Google client ID and secret in Settings first");
  return { id, secret };
}

export async function googleAuthUrl(state: string): Promise<string> {
  const { id } = await clientCredentials();
  return "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({ client_id: id, redirect_uri: googleRedirectUri(), response_type: "code", scope: SCOPES.join(" "), access_type: "offline", prompt: "consent select_account", state });
}

interface TokenResponse { access_token: string; expires_in: number; refresh_token?: string; scope: string }
async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const { id, secret } = await clientCredentials();
  return api("Google sign-in", "https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ client_id: id, client_secret: secret, ...params }) });
}

export async function googleConnect(code: string): Promise<void> {
  const t = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: googleRedirectUri() });
  if (!t.refresh_token) throw new Error("Google did not return a long-term token. Try connecting again.");
  const { email } = await api<{ email: string }>("Google", "https://openidconnect.googleapis.com/v1/userinfo", { headers: { authorization: `Bearer ${t.access_token}` } });
  const data = { refreshTokenEnc: encrypt(t.refresh_token), scopes: t.scope, lastError: null };
  await db.googleConnection.upsert({ where: { email }, create: { email, ...data }, update: data });
}

const tokens = new Map<string, { token: string; expires: number; from: string }>();
async function accessToken(connectionId: string): Promise<string> {
  const c = await db.googleConnection.findUniqueOrThrow({ where: { id: connectionId } });
  const cached = tokens.get(connectionId);
  if (cached && cached.expires > Date.now() && cached.from === c.refreshTokenEnc) return cached.token;
  try {
    const t = await tokenRequest({ refresh_token: decrypt(c.refreshTokenEnc), grant_type: "refresh_token" });
    tokens.set(connectionId, { token: t.access_token, expires: Date.now() + (t.expires_in - 120) * 1000, from: c.refreshTokenEnc });
    if (c.lastError) await db.googleConnection.update({ where: { id: connectionId }, data: { lastError: null } });
    return t.access_token;
  } catch (e) {
    await db.googleConnection.update({ where: { id: connectionId }, data: { lastError: (e as Error).message } });
    throw e;
  }
}

export async function googleCall<T>(connectionId: string, name: string, url: string, body?: unknown): Promise<T> {
  const headers = { authorization: `Bearer ${await accessToken(connectionId)}`, "content-type": "application/json" };
  return api<T>(name, url, body ? { method: "POST", headers, body: JSON.stringify(body) } : { headers });
}

/** Everything the connected account can see, for the dropdowns on the website form. */
export async function listGoogleProperties(connectionId: string) {
  const attempt = async <T>(f: () => Promise<T[]>) => { try { return { items: await f(), error: null }; } catch (e) { return { items: [] as T[], error: (e as Error).message }; } };
  const [gsc, ga4, adsense] = await Promise.all([
    attempt(async () => {
      const r = await googleCall<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>(connectionId, "Search Console", "https://www.googleapis.com/webmasters/v3/sites");
      return (r.siteEntry ?? []).filter((s) => s.permissionLevel !== "siteUnverifiedUser").map((s) => ({ id: s.siteUrl, name: s.siteUrl }));
    }),
    attempt(async () => {
      const items: { id: string; name: string }[] = [];
      let token = "";
      do {
        const r = await googleCall<{ nextPageToken?: string; accountSummaries?: { displayName: string; propertySummaries?: { property: string; displayName: string }[] }[] }>(connectionId, "Google Analytics", `https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200&pageToken=${encodeURIComponent(token)}`);
        for (const a of r.accountSummaries ?? []) for (const p of a.propertySummaries ?? []) items.push({ id: p.property, name: `${a.displayName} / ${p.displayName}` });
        token = r.nextPageToken ?? "";
      } while (token);
      return items;
    }),
    attempt(async () => {
      const r = await googleCall<{ accounts?: { name: string; displayName: string }[] }>(connectionId, "AdSense", "https://adsense.googleapis.com/v2/accounts");
      return (r.accounts ?? []).map((a) => ({ id: a.name, name: `${a.displayName} (${a.name.replace("accounts/", "")})` }));
    }),
  ]);
  return { gsc, ga4, adsense };
}

export const bareDomain = (s: string) => s.trim().toLowerCase().replace(/^sc-domain:|^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");

/** Finds the properties that belong to a domain, in whichever connected Google account has the most of them. */
export async function matchGoogle(domain: string, log: (m: string) => unknown) {
  const d = bareDomain(domain);
  let best: { data: { googleConnectionId: string; gscProperty: string | null; ga4Property: string | null; adsenseAccount: string | null }; labels: string[] } | null = null;
  for (const c of await db.googleConnection.findMany()) {
    try {
      const { gsc, ga4, adsense } = await listGoogleProperties(c.id);
      for (const [n, l] of [["Search Console", gsc], ["Google Analytics", ga4], ["AdSense", adsense]] as const) if (l.error) log(`${n} not checked for ${c.email}: ${l.error}`);
      // A property for one folder of the site would give incomplete numbers.
      const gscProperty = gsc.items.map((i) => i.id).filter((id) => bareDomain(id) === d && (id.startsWith("sc-domain:") || new URL(id).pathname === "/")).sort((a, b) => rank(a) - rank(b))[0] ?? null;
      const firstMatch = async (items: { id: string }[], domains: (id: string) => Promise<(string | undefined)[]>) => {
        for (const { id } of items.slice(0, 100)) try { if ((await domains(id)).some((x) => x && bareDomain(x) === d)) return id; } catch (e) { log((e as Error).message); }
        return null;
      };
      const ga4Property = await firstMatch(ga4.items, async (id) => (await googleCall<{ dataStreams?: { webStreamData?: { defaultUri?: string } }[] }>(c.id, "Google Analytics", `https://analyticsadmin.googleapis.com/v1beta/${id}/dataStreams?pageSize=200`)).dataStreams?.map((s) => s.webStreamData?.defaultUri) ?? []);
      const adsenseAccount = await firstMatch(adsense.items, async (id) => (await googleCall<{ sites?: { domain?: string }[] }>(c.id, "AdSense", `https://adsense.googleapis.com/v2/${id}/sites?pageSize=10000`)).sites?.map((s) => s.domain) ?? []);
      const labels = [gscProperty && "Search Console", ga4Property && "Analytics", adsenseAccount && "AdSense"].filter((x): x is string => !!x);
      if (labels.length > (best?.labels.length ?? 0)) best = { data: { googleConnectionId: c.id, gscProperty, ga4Property, adsenseAccount }, labels };
    } catch (e) { log(`Google account ${c.email} not checked: ${(e as Error).message}`); }
  }
  return best;
}
const rank = (id: string) => (id.startsWith("sc-domain:") ? 0 : id.startsWith("https:") ? 1 : 2);

/** Domains in the connected Search Console accounts, so they can be added without typing. */
export async function listGoogleDomains(): Promise<string[]> {
  const lists = await Promise.all((await db.googleConnection.findMany()).map(async (c) => {
    try { return (await googleCall<{ siteEntry?: { siteUrl: string; permissionLevel: string }[] }>(c.id, "Search Console", "https://www.googleapis.com/webmasters/v3/sites")).siteEntry ?? []; } catch { return []; }
  }));
  return [...new Set(lists.flat().filter((s) => s.permissionLevel !== "siteUnverifiedUser" && (/^sc-domain:/.test(s.siteUrl) || /^https?:\/\/[^/]+\/?$/.test(s.siteUrl))).map((s) => bareDomain(s.siteUrl)))].sort();
}

const HISTORY_DAYS = 480; // Search Console keeps 16 months
const REFRESH_DAYS = 4; // recent days are fetched again because Google revises them

async function syncRange(websiteId: string, source: string) {
  const state = await db.syncState.findUnique({ where: { websiteId_source: { websiteId, source } } });
  const end = addDays(isoDay(new Date()), -1);
  const oldest = addDays(end, -HISTORY_DAYS + 1);
  // Older versions saved less history. Those websites are filled in once, from the beginning.
  if (!state?.dataThrough || !state.dataFrom || state.dataFrom > oldest) return { from: oldest, end, dataFrom: oldest };
  const from = addDays(state.dataThrough, -REFRESH_DAYS);
  return { from: from < oldest ? oldest : from, end, dataFrom: state.dataFrom };
}

async function saveState(websiteId: string, source: string, dataFrom: string, dataThrough: string | null) {
  const data = { status: "ok", error: null, dataFrom, dataThrough, lastSuccessAt: new Date() };
  await db.syncState.upsert({ where: { websiteId_source: { websiteId, source } }, create: { websiteId, source, ...data }, update: data });
}

interface GscRow { keys: string[]; clicks: number; impressions: number; position: number }

export async function syncSearchConsole(w: Website): Promise<string> {
  const { from, end, dataFrom } = await syncRange(w.id, "gsc");
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(w.gscProperty!)}/searchAnalytics/query`;
  const query = async (dimensions: string[], maxPages: number, startDate = from, endDate = end) => {
    const rows: GscRow[] = [];
    for (let i = 0; i < maxPages; i++) {
      const r = await googleCall<{ rows?: GscRow[] }>(w.googleConnectionId!, "Search Console", url, { startDate, endDate, dimensions, rowLimit: 25000, startRow: i * 25000 });
      rows.push(...(r.rows ?? []));
      if ((r.rows?.length ?? 0) < 25000) break;
    }
    return rows;
  };
  const daily = await query(["date"], 1);
  // A long first download is split up, because Google limits the rows of one request.
  const queries: GscRow[] = [], pages: GscRow[] = [];
  for (let last = end; last >= from; last = addDays(last, -90)) {
    const first = addDays(last, -89) < from ? from : addDays(last, -89);
    queries.push(...(await query(["date", "query"], 4, first, last)));
    pages.push(...(await query(["date", "page"], 4, first, last)));
  }
  const last28 = daily.length ? daily.map((r) => r.keys[0]).sort().at(-1)! : null;
  const pairs = last28 ? await query(["query", "page"], 1, addDays(last28, -27), last28) : [];
  const range = { websiteId: w.id, date: { gte: from } };
  const dims = [...queries.map((r) => ({ r, kind: "query" })), ...pages.map((r) => ({ r, kind: "page" }))]
    .map(({ r, kind }) => ({ websiteId: w.id, kind, date: r.keys[0], key: r.keys[1], clicks: r.clicks, impressions: r.impressions, position: r.position }));
  await db.$transaction(async (tx) => {
    await tx.searchDaily.deleteMany({ where: range });
    await tx.searchDimDaily.deleteMany({ where: range });
    await tx.searchDaily.createMany({ data: daily.map((r) => ({ websiteId: w.id, date: r.keys[0], clicks: r.clicks, impressions: r.impressions, position: r.position })) });
    for (let i = 0; i < dims.length; i += 4000) await tx.searchDimDaily.createMany({ data: dims.slice(i, i + 4000) });
    if (last28) {
      await tx.queryPage.deleteMany({ where: { websiteId: w.id } });
      for (let i = 0; i < pairs.length; i += 4000) await tx.queryPage.createMany({ data: pairs.slice(i, i + 4000).map((r) => ({ websiteId: w.id, query: r.keys[0], page: r.keys[1], clicks: r.clicks, impressions: r.impressions, position: r.position })) });
    }
  }, { timeout: 120_000 });
  const last = await db.searchDaily.aggregate({ where: { websiteId: w.id }, _max: { date: true } });
  await saveState(w.id, "gsc", dataFrom, last._max.date);
  return last._max.date ? `Search data complete through ${last._max.date}; ${queries.length} query rows` : "Connected, but Search Console has no data for this property yet";
}

export interface DayTotal { date: string; clicks: number; impressions: number }
/** True when Google has a day that is not saved yet, or has corrected a saved one. */
export function daysDiffer(google: DayTotal[], saved: DayTotal[]): boolean {
  const have = new Map(saved.map((d) => [d.date, d]));
  return google.length !== saved.length || google.some((d) => { const s = have.get(d.date); return !s || s.clicks !== d.clicks || s.impressions !== d.impressions; });
}

/** One small request that finds out whether Search Console has changed since the last download. */
export async function searchConsoleChanged(w: Website): Promise<boolean> {
  const state = await db.syncState.findUnique({ where: { websiteId_source: { websiteId: w.id, source: "gsc" } } });
  if (!state?.dataThrough || state.status !== "ok") return true;
  const { from, end } = await syncRange(w.id, "gsc");
  const r = await googleCall<{ rows?: GscRow[] }>(w.googleConnectionId!, "Search Console", `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(w.gscProperty!)}/searchAnalytics/query`, { startDate: from, endDate: end, dimensions: ["date"], rowLimit: 1000 });
  const saved = await db.searchDaily.findMany({ where: { websiteId: w.id, date: { gte: from, lte: end } }, select: { date: true, clicks: true, impressions: true } });
  if (daysDiffer((r.rows ?? []).map((x) => ({ date: x.keys[0], clicks: x.clicks, impressions: x.impressions })), saved)) return true;
  await db.syncState.update({ where: { websiteId_source: { websiteId: w.id, source: "gsc" } }, data: { lastSuccessAt: new Date() } });
  return false;
}

export async function syncAnalytics(w: Website): Promise<string> {
  const { from, end, dataFrom } = await syncRange(w.id, "ga4");
  const r = await googleCall<{ rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[] }>(w.googleConnectionId!, "Google Analytics", `https://analyticsdata.googleapis.com/v1beta/${w.ga4Property}:runReport`, {
    dateRanges: [{ startDate: from, endDate: end }], dimensions: [{ name: "date" }], limit: "1000",
    metrics: ["sessions", "totalUsers", "engagedSessions", "keyEvents"].map((name) => ({ name })),
  });
  const data = (r.rows ?? []).map((x) => {
    const d = x.dimensionValues[0].value;
    const [sessions, users, engagedSessions, keyEvents] = x.metricValues.map((m) => Number(m.value));
    return { websiteId: w.id, date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`, sessions, users, engagedSessions, keyEvents };
  });
  await db.$transaction([db.analyticsDaily.deleteMany({ where: { websiteId: w.id, date: { gte: from } } }), db.analyticsDaily.createMany({ data })]);
  await saveState(w.id, "ga4", dataFrom, end);
  return `Traffic data synced through ${end}`;
}

export async function syncAdsense(w: Website): Promise<string> {
  const { from, end, dataFrom } = await syncRange(w.id, "adsense");
  const q = new URLSearchParams({ dateRange: "CUSTOM" });
  for (const [k, day] of [["startDate", from], ["endDate", end]]) {
    const [y, m, d] = day.split("-").map(Number);
    q.set(`${k}.year`, String(y)); q.set(`${k}.month`, String(m)); q.set(`${k}.day`, String(d));
  }
  q.append("dimensions", "DATE");
  for (const m of ["ESTIMATED_EARNINGS", "PAGE_VIEWS", "IMPRESSIONS", "CLICKS"]) q.append("metrics", m);
  q.append("filters", `OWNED_SITE_DOMAIN_NAME==${w.domain.replace(/^www\./, "")}`);
  const r = await googleCall<{ headers: { name: string; currencyCode?: string }[]; rows?: { cells: { value?: string }[] }[] }>(w.googleConnectionId!, "AdSense", `https://adsense.googleapis.com/v2/${w.adsenseAccount}/reports:generate?${q}`);
  const currency = r.headers?.find((h) => h.name === "ESTIMATED_EARNINGS")?.currencyCode ?? "";
  const data = (r.rows ?? []).map(({ cells }) => {
    const [earnings, pageViews, impressions, clicks] = cells.slice(1).map((c) => Number(c.value ?? 0));
    return { websiteId: w.id, date: cells[0].value!, earnings, pageViews, impressions, clicks, currency };
  });
  await db.$transaction([db.adsenseDaily.deleteMany({ where: { websiteId: w.id, date: { gte: from } } }), db.adsenseDaily.createMany({ data })]);
  await saveState(w.id, "adsense", dataFrom, end);
  return `Estimated earnings synced through ${end}`;
}

export interface BreakdownRow { key: string; clicks: number; impressions: number }
/** Search numbers for one period, split by country or device. */
export async function searchBreakdown(websiteId: string, dimension: "country" | "device", startDate: string, endDate: string): Promise<BreakdownRow[]> {
  const w = await db.website.findUniqueOrThrow({ where: { id: websiteId } });
  const r = await googleCall<{ rows?: GscRow[] }>(w.googleConnectionId!, "Search Console", `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(w.gscProperty!)}/searchAnalytics/query`, { startDate, endDate, dimensions: [dimension], rowLimit: 250 });
  return (r.rows ?? []).map((x) => ({ key: x.keys[0], clicks: x.clicks, impressions: x.impressions }));
}

export const SEARCH_TYPES = ["web", "image", "video", "news", "discover", "googleNews"] as const;
/** Totals for the other places where Google shows a website, and for its special results. */
export async function searchExtras(websiteId: string, startDate: string, endDate: string): Promise<{ types: BreakdownRow[]; appearance: BreakdownRow[] }> {
  const w = await db.website.findUniqueOrThrow({ where: { id: websiteId } });
  const ask = async (body: object) => (await googleCall<{ rows?: GscRow[] }>(w.googleConnectionId!, "Search Console", `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(w.gscProperty!)}/searchAnalytics/query`, { startDate, endDate, ...body })).rows ?? [];
  const [appearance, ...types] = await Promise.all([ask({ dimensions: ["searchAppearance"] }), ...SEARCH_TYPES.map((type) => ask({ type }))]);
  return { types: SEARCH_TYPES.map((key, i) => ({ key, clicks: types[i][0]?.clicks ?? 0, impressions: types[i][0]?.impressions ?? 0 })), appearance: appearance.map((r) => ({ key: r.keys[0], clicks: r.clicks, impressions: r.impressions })) };
}

export interface VisitorRow { key: string; visits: number; engaged: number; events: number }
export interface VisitedPage { key: string; views: number; people: number; /** Seconds each person spent on it. */ seconds: number; events: number }
interface GaReply { rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[] }
/** Where visitors came from and what they looked at, from Google Analytics. */
export async function visitorDetails(w: Pick<Website, "googleConnectionId" | "ga4Property">, startDate: string, endDate: string): Promise<{ channels: VisitorRow[]; sources: VisitorRow[]; pages: VisitedPage[] }> {
  const report = async (dimension: string, metrics: string[], limit: number) => ((await googleCall<GaReply>(w.googleConnectionId!, "Google Analytics", `https://analyticsdata.googleapis.com/v1beta/${w.ga4Property}:runReport`, {
    dateRanges: [{ startDate, endDate }], dimensions: [{ name: dimension }], metrics: metrics.map((name) => ({ name })), orderBys: [{ metric: { metricName: metrics[0] }, desc: true }], limit: String(limit),
  })).rows ?? []).map((r) => ({ key: r.dimensionValues[0].value, n: r.metricValues.map((m) => Number(m.value)) }));
  const visits = ["sessions", "engagedSessions", "keyEvents"], from = (r: { key: string; n: number[] }): VisitorRow => ({ key: r.key, visits: r.n[0], engaged: r.n[1], events: r.n[2] });
  const [channels, sources, pages] = await Promise.all([report("sessionDefaultChannelGroup", visits, 20), report("sessionSource", visits, 50), report("pagePath", ["screenPageViews", "activeUsers", "userEngagementDuration", "keyEvents"], 100)]);
  return { channels: channels.map(from), sources: sources.map(from), pages: pages.map(({ key, n }) => ({ key, views: n[0], people: n[1], seconds: n[1] ? n[2] / n[1] : 0, events: n[3] })) };
}
