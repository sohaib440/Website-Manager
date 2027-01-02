import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { TIMEZONE } from "./dates.ts";
import { db } from "./db.ts";
import { getSetting } from "./settings.ts";

export const QUEUE = "website-cycle";
export const PREFIX = "rankpilot";
export const redisConnection = () => new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379/5", { maxRetriesPerRequest: null });

let queue: Queue | undefined;
export const getQueue = () => (queue ??= new Queue(QUEUE, { connection: redisConnection(), prefix: PREFIX }));

/** One job per website at a time: a second request while one is waiting or running is ignored. */
export async function enqueueCycle(websiteId: string): Promise<boolean> {
  const jobId = `cycle-${websiteId}`;
  if (await getQueue().getJob(jobId)) return false;
  await getQueue().add("cycle", { websiteId }, { jobId, removeOnComplete: true, removeOnFail: true });
  return true;
}

/** Starts one agent for one website. Refused while that agent, or the full run, is already busy there. */
export async function enqueueAgent(websiteId: string, agent: string, topic?: string): Promise<boolean> {
  const jobId = `agent-${websiteId}-${["setup", "seo"].includes(agent) ? "crawler" : agent}`;
  if ((await getQueue().getJob(jobId)) || (await getQueue().getJob(`cycle-${websiteId}`))) return false;
  await getQueue().add("agent", { websiteId, agent, topic }, { jobId, removeOnComplete: true, removeOnFail: true });
  return true;
}

/** Prepares one code change. Only one runs at a time for each request. */
export const enqueueChange = (changeId: string) => getQueue().add("change", { changeId }, { jobId: `change-${changeId}`, removeOnComplete: true, removeOnFail: true });
export const enqueueArticle = (articleId: string, imagesOnly?: "photos" | "all") => getQueue().add("article", { articleId, imagesOnly }, { jobId: `article-${articleId}`, removeOnComplete: true, removeOnFail: true });
/** Waits for the website's own deployment before checking it. */
export const enqueueVerify = (changeId: string, delay = Number(process.env.VERIFY_DELAY_MS ?? 5 * 60_000)) => getQueue().add("verify", { changeId }, { delay, removeOnComplete: true, removeOnFail: true });

/** One deployment per website at a time. False when one is already waiting or running. */
export async function enqueueDeploy(websiteId: string): Promise<boolean> {
  const jobId = `deploy-${websiteId}`;
  if (await getQueue().getJob(jobId)) return false;
  await getQueue().add("deploy", { websiteId }, { jobId, removeOnComplete: true, removeOnFail: true });
  return true;
}

const PUBLISH_EVERY = Number(process.env.PUBLISH_CHECK_MS ?? 60_000);
/** Looks at a waiting change again after a minute, to publish it once its tests pass. */
export const enqueuePublish = (changeId: string, attempt = 1) => getQueue().add("publish", { changeId, attempt }, { delay: PUBLISH_EVERY, removeOnComplete: true, removeOnFail: true });

export const NIGHTLY_CRON = process.env.NIGHTLY_CRON || "0 1 * * *";
export async function scheduleNightly() {
  const hour = await getSetting("nightlyHour");
  return getQueue().upsertJobScheduler("nightly", { pattern: hour === null ? NIGHTLY_CRON : `0 ${Number(hour)} * * *`, tz: TIMEZONE }, { name: "nightly", opts: { removeOnComplete: true, removeOnFail: true } });
}
export const WATCH_EVERY = Number(process.env.WATCH_GOOGLE_MS ?? 30 * 60_000);
/** Google cannot announce new Search Console data, so RankPilot asks regularly. */
export const scheduleWatch = () => getQueue().upsertJobScheduler("watch-google", { every: WATCH_EVERY }, { name: "watch-google", opts: { removeOnComplete: true, removeOnFail: true } });

/** Opens every home page regularly, to notice when a website is down. */
export const scheduleUptime = () => getQueue().upsertJobScheduler("watch-uptime", { every: Number(process.env.WATCH_UPTIME_MS ?? 5 * 60_000) }, { name: "watch-uptime", opts: { removeOnComplete: true, removeOnFail: true } });

/** The daily check runs once in 24 hours, so the last one was due a day before the next. */
export const lastPlanned = (next: number | null, now = Date.now()) => new Date(next !== null && next > now ? next - 24 * 3600_000 : now - 24 * 3600_000);

/** Catches up after the computer was off during the nightly run. Only full checks count, not the small Google updates in between. */
export async function enqueueOverdue() {
  // A check in the afternoon does not replace the one of the night, so the last planned time counts and not the last 24 hours.
  const next = (await getQueue().getJobScheduler("nightly"))?.next, since = lastPlanned(next ?? null);
  for (const w of await db.website.findMany({ where: { status: "active", runs: { none: { agent: "crawler", startedAt: { gte: since } } } }, select: { id: true } })) await enqueueCycle(w.id);
}
export async function enqueueAll() {
  for (const w of await db.website.findMany({ where: { status: "active" }, select: { id: true } })) await enqueueCycle(w.id);
}
export const HEARTBEAT = `${PREFIX}:worker-heartbeat`;
