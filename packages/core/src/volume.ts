import type { Prisma, Website } from "@prisma/client";
import { bingSearches } from "./bing.ts";
import { db } from "./db.ts";
import { errorText, sleep } from "./net.ts";
import { getSetting } from "./settings.ts";

const VOLUMES = "keyword-volume", FRESH_DAYS = 30, MAX_A_RUN = 200, GAP_MS = 700, WAIT_MS = 20_000, WAITS = 3;
/** Bing blocks an account that asks too fast, so all websites wait in one line. */
let line: Promise<unknown> = Promise.resolve();
const inLine = <T>(job: () => Promise<T>): Promise<T> => { const r = line.then(job); line = r.catch(() => {}).then(() => sleep(GAP_MS)); return r; };
/** Searches a month and the day they were asked for. */
export type Volumes = Record<string, [searches: number, at: string]>;
export const volumeKey = (k: string) => k.toLowerCase().replace(/\s+/g, " ").trim();

/** Words without a number, or with one that is older than a month. */
export function toAsk(keywords: string[], saved: Volumes, now: number, max = MAX_A_RUN): string[] {
  return [...new Set(keywords.map(volumeKey))].filter((k) => k && !(saved[k] && now - Date.parse(saved[k][1]) < FRESH_DAYS * 864e5)).slice(0, max);
}

/** How often each keyword is searched in Bing in a month, worldwide. Keywords Bing did not answer for are left out. */
export async function keywordVolumes(w: Pick<Website, "id">, keywords: string[], log: (m: string) => unknown = () => {}): Promise<Map<string, number>> {
  if (!(await getSetting("bingKey"))) return new Map();
  let old = await db.research.findFirst({ where: { websiteId: w.id, kind: VOLUMES }, orderBy: { createdAt: "desc" } });
  const all: Volumes = { ...(old?.data as unknown as Volumes | undefined) }, queue = toAsk(keywords, all, Date.now()), asked = queue.length;
  let problem: string | null = null;
  const save = async () => { const data = all as unknown as Prisma.InputJsonValue; old = old ? await db.research.update({ where: { id: old.id }, data: { data, createdAt: new Date() } }) : await db.research.create({ data: { websiteId: w.id, kind: VOLUMES, input: "", data } }); };
  let waits = 0, got = 0;
  for (const k of queue) {
    for (;;) try { all[k] = [await inLine(() => bingSearches(k)), new Date().toISOString()]; if (++got % 20 === 0) await save(); break; }
    catch (e) {
      const m = errorText(e);
      if (/Throttle/i.test(m) && waits++ < WAITS) { await sleep(WAIT_MS); continue; }
      problem = /Throttle/i.test(m) ? "Bing asked us to slow down" : m; break;
    }
    if (problem) break;
  }
  if (problem) await log(`Bing gave search numbers for ${got} of ${asked} keywords. The rest follow with the next daily run. ${problem}`);
  if (asked) await save();
  return new Map(keywords.flatMap((k) => { const v = all[volumeKey(k)]; return v ? [[k, v[0]] as const] : []; }));
}
