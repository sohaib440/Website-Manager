import { db } from "./db.ts";
import { addDays } from "./dates.ts";

export const SOURCES = { gsc: "gscProperty", ga4: "ga4Property", adsense: "adsenseAccount" } as const;
export type Source = keyof typeof SOURCES;
export type Totals = Record<string, number>;
export interface Comparison {
  source: Source;
  state: "not_connected" | "waiting" | "ok" | "error";
  error?: string | null;
  through?: string | null;
  lastSuccessAt?: Date | null;
  days: number;
  current?: Totals;
  previous?: Totals | null; // null when there is not enough history to compare fairly
  currency?: string;
}

const sum = (rows: Totals[], keys: string[]): Totals => Object.fromEntries(keys.map((k) => [k, rows.reduce((a, r) => a + r[k], 0)]));

async function totals(websiteId: string, source: Source, from: string, to: string): Promise<{ totals: Totals; currency?: string }> {
  const where = { websiteId, date: { gte: from, lte: to } };
  if (source === "gsc") {
    const rows = await db.searchDaily.findMany({ where });
    const t = sum(rows as unknown as Totals[], ["clicks", "impressions"]);
    return { totals: { ...t, weightedPosition: rows.reduce((a, r) => a + r.position * r.impressions, 0) } };
  }
  if (source === "ga4") return { totals: sum((await db.analyticsDaily.findMany({ where })) as unknown as Totals[], ["sessions", "engagedSessions", "keyEvents"]) };
  const rows = await db.adsenseDaily.findMany({ where });
  return { totals: sum(rows as unknown as Totals[], ["earnings", "pageViews", "impressions", "clicks"]), currency: rows.at(-1)?.currency };
}

/** Compares two periods of equal length, both ending inside the data Google has completed. */
export async function compare(websiteId: string, source: Source, days = 28): Promise<Comparison> {
  const w = await db.website.findUniqueOrThrow({ where: { id: websiteId }, include: { syncStates: { where: { source } } } });
  if (!w.googleConnectionId || !w[SOURCES[source]]) return { source, state: "not_connected", days };
  const s = w.syncStates[0];
  if (!s) return { source, state: "waiting", days };
  const base = { source, state: s.status as "ok" | "error", error: s.error, through: s.dataThrough, lastSuccessAt: s.lastSuccessAt, days };
  if (!s.dataThrough || !s.dataFrom) return base;
  const from = addDays(s.dataThrough, -days + 1);
  const prevFrom = addDays(from, -days);
  const cur = await totals(websiteId, source, from, s.dataThrough);
  const prev = prevFrom >= s.dataFrom ? await totals(websiteId, source, prevFrom, addDays(from, -1)) : null;
  return { ...base, current: cur.totals, previous: prev?.totals ?? null, currency: cur.currency || prev?.currency };
}

/** Compares chosen dates with the same number of days before them. Days Google has not completed yet are left out. */
export async function compareRange(websiteId: string, source: Source, from: string, to: string): Promise<Comparison> {
  const base = await compare(websiteId, source, 1);
  const s = await db.syncState.findUnique({ where: { websiteId_source: { websiteId, source } } });
  const none = { source, state: base.state, error: base.error, days: 0 };
  if (base.state === "not_connected" || !s?.dataThrough || !s.dataFrom) return none;
  const end = to < s.dataThrough ? to : s.dataThrough;
  if (from > end || from < s.dataFrom) return { ...none, error: "RankPilot has no complete data for these dates" };
  const days = Math.round((Date.parse(end) - Date.parse(from)) / 864e5) + 1;
  const prevFrom = addDays(from, -days);
  const cur = await totals(websiteId, source, from, end);
  const prev = prevFrom >= s.dataFrom ? await totals(websiteId, source, prevFrom, addDays(from, -1)) : null;
  return { source, state: base.state, error: base.error, through: end, days, current: cur.totals, previous: prev?.totals ?? null, currency: cur.currency || prev?.currency };
}

export interface KeyRow { websiteId: string; key: string; clicks: number; impressions: number; position: number; prevClicks: number; prevImpressions: number; prevPosition: number | null }

/** Queries or pages over the last 28 complete days against the 28 before. Position is weighted by impressions. */
export async function searchKeys(websiteId: string, kind: "query" | "page", limit = 500): Promise<KeyRow[]> {
  const s = await db.syncState.findUnique({ where: { websiteId_source: { websiteId, source: "gsc" } } });
  if (!s?.dataThrough) return [];
  const from = addDays(s.dataThrough, -27);
  const prev = addDays(from, -28);
  return db.$queryRaw<KeyRow[]>`
    SELECT "websiteId", key,
      COALESCE(SUM(clicks) FILTER (WHERE date >= ${from}), 0)::int AS clicks,
      COALESCE(SUM(impressions) FILTER (WHERE date >= ${from}), 0)::int AS impressions,
      COALESCE(SUM(position * impressions) FILTER (WHERE date >= ${from}) / NULLIF(SUM(impressions) FILTER (WHERE date >= ${from}), 0), 0)::float AS position,
      COALESCE(SUM(clicks) FILTER (WHERE date < ${from}), 0)::int AS "prevClicks",
      COALESCE(SUM(impressions) FILTER (WHERE date < ${from}), 0)::int AS "prevImpressions",
      (SUM(position * impressions) FILTER (WHERE date < ${from}) / NULLIF(SUM(impressions) FILTER (WHERE date < ${from}), 0))::float AS "prevPosition"
    FROM "SearchDimDaily"
    WHERE "websiteId" = ${websiteId} AND kind = ${kind} AND date >= ${prev} AND date <= ${s.dataThrough}
    GROUP BY "websiteId", key
    ORDER BY GREATEST(COALESCE(SUM(impressions) FILTER (WHERE date >= ${from}), 0), COALESCE(SUM(impressions) FILTER (WHERE date < ${from}), 0)) DESC, key
    LIMIT ${limit}`;
}
