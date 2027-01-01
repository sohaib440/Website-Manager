import type { Prisma } from "@prisma/client";
import { isoDay } from "./dates.ts";
import { db } from "./db.ts";
import { errorText, fetchPage, isOnline, sleep } from "./net.ts";

const UPTIME = "uptime", KEEP_DAYS = 90, KEEP_INCIDENTS = 50, AGAIN_MS = 20_000, GAP_MS = 15 * 60_000;
export interface Uptime { down: boolean; since: string; reason: string | null; checkedAt: string; days: Record<string, [ok: number, failed: number]>; incidents: { from: string; to: string; reason: string }[] }
export interface Visit { ok: boolean; reason: string }

/** Adds one check. Time in which this computer was off is not counted as time the website was down. */
export function addVisit(old: Uptime | null, v: Visit, now: Date): Uptime {
  const at = now.toISOString(), today = isoDay(now), first = isoDay(new Date(now.getTime() - KEEP_DAYS * 864e5));
  const days = Object.fromEntries(Object.entries(old?.days ?? {}).filter(([d]) => d >= first)) as Uptime["days"], [ok, failed] = days[today] ?? [0, 0];
  days[today] = v.ok ? [ok + 1, failed] : [ok, failed + 1];
  let incidents = old?.incidents ?? [];
  if (old?.down && v.ok) incidents = [{ from: old.since, to: now.getTime() - Date.parse(old.checkedAt) > GAP_MS ? old.checkedAt : at, reason: old.reason ?? "" }, ...incidents].slice(0, KEEP_INCIDENTS);
  const changed = !old || old.down === v.ok;
  return { down: !v.ok, since: changed ? at : old.since, reason: v.ok ? null : v.reason, checkedAt: at, days, incidents };
}
/** A page that asks for a login or refuses robots is still up. */
export const visitOf = (status: number): Visit => (status >= 500 || (status >= 400 && ![401, 403, 405, 429].includes(status)) ? { ok: false, reason: `The home page answers with error ${status}` } : { ok: true, reason: "" });

async function visit(domain: string): Promise<Visit> {
  try {
    let url = `https://${domain}/`;
    for (let i = 0; i < 6; i++) { const r = await fetchPage(url); if (!r.location) return visitOf(r.status); url = r.location; }
    return { ok: false, reason: "The home page sends people round in circles" };
  } catch (e) { return { ok: false, reason: `The home page does not open: ${errorText(e)}` }; }
}

/** Opens every home page. Two failures in a row, with working internet here, count as down. */
export async function checkUptime(): Promise<void> {
  if (!(await isOnline())) return;
  await Promise.all((await db.website.findMany({ where: { status: "active" }, select: { id: true, domain: true } })).map(async (w) => {
    let v = await visit(w.domain);
    if (!v.ok) { await sleep(AGAIN_MS); v = await visit(w.domain); if (!v.ok && !(await isOnline())) return; }
    const old = await db.research.findFirst({ where: { websiteId: w.id, kind: UPTIME } }), data = addVisit((old?.data as unknown as Uptime) ?? null, v, new Date()) as unknown as Prisma.InputJsonValue;
    if (old) await db.research.update({ where: { id: old.id }, data: { data } }); else await db.research.create({ data: { websiteId: w.id, kind: UPTIME, input: "", data } });
  }));
}

/** For the Performance page and the alerts. */
export async function uptimeOverview(websiteIds: string[]) {
  const rows = await db.research.findMany({ where: { websiteId: { in: websiteIds }, kind: UPTIME }, include: { website: { select: { name: true } } } }), from = isoDay(new Date(Date.now() - 29 * 864e5));
  return rows.map((r) => {
    const u = r.data as unknown as Uptime, days = Object.entries(u.days).filter(([d]) => d >= from), ok = days.reduce((a, [, x]) => a + x[0], 0), all = days.reduce((a, [, x]) => a + x[0] + x[1], 0);
    return { siteId: r.websiteId, site: r.website.name, down: u.down, since: u.since, reason: u.reason, checkedAt: u.checkedAt, checks: all, percent: all ? (ok / all) * 100 : null, incidents: u.incidents.slice(0, 5) };
  });
}
