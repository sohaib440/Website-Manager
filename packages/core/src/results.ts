import type { Prisma } from "@prisma/client";
import * as cheerio from "cheerio";
import { addDays } from "./dates.ts";
import { db } from "./db.ts";
import { fetchPage } from "./net.ts";

/** What every approved change did: the words before and after, whether visitors see it, and Google's numbers before and after. */
export const LIVE = "change-live";
export type LiveState = "yes" | "no" | "unknown";
interface Edit { path: string; old_text: string; new_text: string }
interface LiveData { checkedAt: string; changes: Record<string, { live: LiveState; since: string | null }> }

const plain = (s: string) => s.replace(/&amp;/g, "&").replace(/&(apos|#39|rsquo);|’/g, "'").replace(/&(quot|ldquo|rdquo);|[“”]/g, '"').replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
/** The sentences and headings in a piece of code, without the code around them. */
export function wordsIn(code: string): string[] {
  const text = code.replace(/\\n/g, "\n").replace(/\\(["'`])/g, "$1").replace(/\b(className|class|style|href|src|id|key|type|rel|d)=("[^"]*"|'[^']*'|\{[^}]*\})/g, "")
    .replace(/<\/?[a-zA-Z][^<>]*>/g, (tag) => "\n" + [...tag.matchAll(/\b(?:alt|title|content|label|description)="([^"]+)"/g)].map((m) => m[1]).join("\n") + "\n")
    .replace(/^\s*(?:["']?\w+["']?\s*:\s*)?["'`](.*?)["'`],?\s*$/gm, "$1").replace(/["'`]?\w+["'`]?\s*:\s*["'`]/g, "\n").replace(/["'`]\s*[,}\]]/g, "\n");
  return [...new Set(text.split("\n").map(plain).filter((x) => x.length >= 12 && /[a-zA-Z\u0080-\uffff]{2,} \S/.test(x) && !/[{}<>;=`]|^\/\/|^(import|export|const|return|function) /.test(x)))];
}
export function wordChanges(edits: Edit[]) {
  const code = edits.filter((e) => !e.new_text.startsWith("data:") && !/\.(svg|webp|png|jpe?g)$/.test(e.path));
  const was = [...new Set(code.flatMap((e) => wordsIn(e.old_text)))], now = [...new Set(code.flatMap((e) => wordsIn(e.new_text)))], a = new Set(was), b = new Set(now);
  return { before: was.filter((x) => !b.has(x)), after: now.filter((x) => !a.has(x)) };
}
/** Lines of code that were taken out and put in, for changes without new words. */
export function codeChanges(edits: Edit[]) {
  const code = edits.filter((e) => !e.new_text.startsWith("data:")), lines = (s: string) => s.split("\n").map((l) => l.trim()).filter((l) => l.length > 1);
  const was = new Set(code.flatMap((e) => lines(e.old_text))), now = new Set(code.flatMap((e) => lines(e.new_text)));
  return { before: [...was].filter((l) => !now.has(l)).slice(0, 10).map((l) => l.slice(0, 240)), after: [...now].filter((l) => !was.has(l)).slice(0, 10).map((l) => l.slice(0, 240)) };
}
/** Whether the new words are on the page. Half is enough, because a page can show a part only after a click. */
export function seenOn(html: string, after: string[]): LiveState {
  if (!after.length) return "unknown";
  const $ = cheerio.load(html), extra = [$("title").text(), ...$("meta[content]").map((_, e) => $(e).attr("content") ?? "").get(), ...$("[alt]").map((_, e) => $(e).attr("alt") ?? "").get()].join(" ");
  $("script, style, noscript").remove(); $("*").append(" ");
  const squash = (s: string) => plain(s).replace(/\s/g, ""), page = squash($("body").text() + " " + extra), n = after.filter((x) => page.includes(squash(x))).length;
  return n >= after.length / 2 ? "yes" : n ? "unknown" : "no";
}
/** Changes reach the website in the order of the branch, so one that cannot be seen follows its neighbours. Oldest first. */
export const inOrder = (states: LiveState[]): LiveState[] => states.map((s, i) => (s !== "unknown" ? s : states.slice(i + 1).includes("yes") ? "yes" : states.slice(0, i).includes("no") ? "no" : "unknown"));

const lastLive = async (websiteId: string) => (await db.research.findFirst({ where: { websiteId, kind: LIVE }, orderBy: { createdAt: "desc" } })) as { id: string; data: unknown } | null;
/** Looks on the real website for every approved change. One that was seen once stays live. */
export async function checkLive(websiteId: string): Promise<{ live: number; notLive: number } | null> {
  const [changes, last] = await Promise.all([db.codeChange.findMany({ where: { websiteId, status: "merged" }, orderBy: { decidedAt: "asc" } }), lastLive(websiteId)]);
  if (!changes.length) return null;
  const before = (last?.data as LiveData | undefined)?.changes ?? {}, now = new Date(), pages = new Map<string, Promise<string | null>>();
  // null: the page could not be read, which says nothing. An empty page: it does not exist.
  const read = (url: string) => { if (!pages.has(url)) pages.set(url, (async () => { try { let r = await fetchPage(url); for (let i = 0; r.location && i < 4; i++) r = await fetchPage(r.location); return r.status === 200 ? r.body : r.status === 404 || r.status === 410 ? "" : null; } catch { return null; } })()); return pages.get(url)!; };
  const seen: LiveState[] = [];
  for (const c of changes) {
    if (before[c.id]?.live === "yes") { seen.push("yes"); continue; }
    const html = c.url ? await read(c.url) : null;
    seen.push(html === null ? "unknown" : seenOn(html, wordChanges(c.edits as unknown as Edit[]).after));
  }
  const all = inOrder(seen), data: LiveData = { checkedAt: now.toISOString(), changes: {} };
  changes.forEach((c, i) => {
    // Seen within an hour of the approval: it went live with the approval. Later: the day it was first seen.
    const first = c.decidedAt && +now - +c.decidedAt < 36e5 ? c.decidedAt : now;
    data.changes[c.id] = { live: all[i], since: all[i] === "yes" ? before[c.id]?.since ?? first.toISOString() : null };
  });
  const json = data as unknown as Prisma.InputJsonValue;
  if (last) await db.research.update({ where: { id: last.id }, data: { data: json } }); else await db.research.create({ data: { websiteId, kind: LIVE, input: "", data: json } });
  return { live: all.filter((x) => x === "yes").length, notLive: all.filter((x) => x === "no").length };
}

export interface Numbers { clicks: number; impressions: number; position: number | null }
/** The same number of days on both sides of the day a change went live. */
export function periods(since: string | null, through: string, from: string) {
  const back = (to: string) => { const start = addDays(to, -27); return { from: start < from ? from : start, to }; };
  if (!since || since >= through) return { before: back(since ? addDays(since, -1) < through ? addDays(since, -1) : through : through), after: null, days: 0 };
  const days = Math.min(28, Math.round((Date.parse(through) - Date.parse(since)) / 864e5));
  if (days < 7) return { before: back(addDays(since, -1)), after: null, days };
  return { before: { from: addDays(since, -days), to: addDays(since, -1) }, after: { from: addDays(since, 1), to: addDays(since, days) }, days };
}
async function numbers(websiteId: string, url: string | null, p: { from: string; to: string }): Promise<Numbers> {
  const date = { gte: p.from, lte: p.to }, bare = url?.replace(/\/$/, "");
  const rows = bare ? await db.searchDimDaily.findMany({ where: { websiteId, kind: "page", key: { in: [bare, bare + "/"] }, date } }) : await db.searchDaily.findMany({ where: { websiteId, date } });
  const seen = rows.reduce((n, r) => n + r.impressions, 0);
  return { clicks: rows.reduce((n, r) => n + r.clicks, 0), impressions: seen, position: seen ? rows.reduce((n, r) => n + r.position * r.impressions, 0) / seen : null };
}

export type Outcome = "better" | "worse" | "same" | "little";
/** Small numbers move by chance, so they get no verdict. */
export function outcomeOf(before: Numbers | null, after: Numbers): Outcome {
  if (!before) return after.impressions >= 20 ? "better" : "little";
  if (before.impressions + after.impressions < 60) return "little";
  const more = (a: number, b: number) => (a - b) / Math.max(b, 1), clicks = before.clicks + after.clicks >= 20 ? more(after.clicks, before.clicks) : 0;
  if (Math.abs(clicks) >= 0.15) return clicks > 0 ? "better" : "worse";
  const rank = before.position !== null && after.position !== null ? before.position - after.position : 0, seen = more(after.impressions, before.impressions);
  // A page that is shown for more searches often gets a lower average position, so both must not point in different directions.
  const score = (rank >= 1.5 ? 1 : rank <= -1.5 ? -1 : 0) + (seen >= 0.2 ? 1 : seen <= -0.2 ? -1 : 0);
  return score > 0 ? "better" : score < 0 ? "worse" : "same";
}

export async function changeResults(websiteIds: string[]) {
  const where = { websiteId: { in: websiteIds } };
  const [changes, done, lives, syncs, names] = await Promise.all([
    db.codeChange.findMany({ where: { ...where, status: "merged" }, orderBy: { decidedAt: "desc" }, take: 100 }),
    db.recommendation.findMany({ where: { ...where, status: "done" }, orderBy: { decidedAt: "desc" }, take: 50 }),
    db.research.findMany({ where: { ...where, kind: LIVE } }), db.syncState.findMany({ where: { ...where, source: "gsc" } }),
    db.website.findMany({ where: { id: { in: websiteIds } }, select: { id: true, name: true } })]);
  const undone = new Set(changes.map((c) => c.revertsId).filter(Boolean)), live = new Map(lives.map((l) => [l.websiteId, l.data as unknown as LiveData]));
  const google = async (websiteId: string, url: string | null, since: string | null, fresh: boolean) => {
    const s = syncs.find((x) => x.websiteId === websiteId);
    if (!s?.dataThrough || !s.dataFrom) return null;
    const p = periods(since?.slice(0, 10) ?? null, s.dataThrough, s.dataFrom), full = p.before.from >= s.dataFrom && p.before.to >= p.before.from;
    const [before, after] = await Promise.all([fresh || !full ? null : numbers(websiteId, url, p.before), p.after ? numbers(websiteId, url, p.after) : null]);
    return { before, after, days: p.days, period: p, through: s.dataThrough, outcome: after ? outcomeOf(before, after) : null };
  };
  const rows = await Promise.all([
    ...changes.filter((c) => c.kind !== "rollback" && !undone.has(c.id)).map(async (c) => {
      const l = live.get(c.websiteId)?.changes[c.id] ?? { live: "unknown" as const, since: null }, w = wordChanges(c.edits as unknown as Edit[]), isNew = c.issueType === "new-page" || c.kind === "tool";
      return { id: c.id, kind: c.kind, isNew, title: c.title, url: c.url, summary: c.summary, at: c.decidedAt, ...l, words: { before: w.before.slice(0, 12), after: w.after.slice(0, 12), moreBefore: Math.max(0, w.before.length - 12), moreAfter: Math.max(0, w.after.length - 12) }, code: w.before.length || w.after.length ? null : codeChanges(c.edits as unknown as Edit[]), google: await google(c.websiteId, c.url, l.since, isNew), site: names.find((n) => n.id === c.websiteId)?.name ?? "" };
    }),
    ...done.map(async (r) => ({ id: r.id, kind: "advice", isNew: false, title: r.title, url: r.url, summary: r.action, at: r.decidedAt, live: "yes" as const, since: r.decidedAt?.toISOString() ?? null, words: null, code: null, google: await google(r.websiteId, r.url, r.decidedAt?.toISOString() ?? null, false), site: names.find((n) => n.id === r.websiteId)?.name ?? "" })),
  ]);
  const site = websiteIds.length === 1 ? syncs[0] : undefined, daily = site?.dataThrough ? await db.searchDaily.findMany({ where: { ...where, date: { gt: addDays(site.dataThrough, -90) } }, orderBy: { date: "asc" }, select: { date: true, clicks: true, impressions: true, position: true } }) : [];
  return { daily, checkedAt: [...live.values()].map((l) => l.checkedAt).sort().at(-1) ?? null, rows: rows.sort((a, b) => +(b.at ?? 0) - +(a.at ?? 0)) };
}
