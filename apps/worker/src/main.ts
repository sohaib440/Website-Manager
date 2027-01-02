import { DelayedError, Worker } from "bullmq";
import { checkLive, checkUptime, db, endCutOffDeploys, enqueueAll, enqueueOverdue, HEARTBEAT, isOnline, PREFIX, publishStep, QUEUE, redisConnection, runAgent, runArticle, runChange, runCycle, runDeploy, scheduleNightly, scheduleUptime, scheduleWatch, verifyChange, watchGoogle } from "@rankpilot/core";

// Runs that were cut off when the worker last stopped can never finish.
await db.agentRun.updateMany({ where: { status: "running" }, data: { status: "failed", summary: "Interrupted: the worker stopped", finishedAt: new Date() } });

await db.codeChange.updateMany({ where: { status: "preparing" }, data: { status: "failed", error: "Interrupted: the worker stopped" } });

await db.article.updateMany({ where: { status: "writing" }, data: { status: "failed", error: "Interrupted: the worker stopped. Press Try again" } });

// A tool that was being built is built again later.
const cutOff = await db.codeChange.findMany({ where: { kind: "tool", status: "failed", error: "Interrupted: the worker stopped" }, select: { id: true } });
await db.serviceIdea.updateMany({ where: { status: "started", articleId: { in: cutOff.map((c) => c.id) } }, data: { status: "yes" } });

await endCutOffDeploys();

const OFFLINE_RETRY = Number(process.env.OFFLINE_RETRY_MS ?? 5 * 60_000);
const worker = new Worker(QUEUE, async (job, token) => {
  if (job.name === "nightly") return enqueueAll();
  if (job.name === "watch-google") return watchGoogle();
  if (job.name === "watch-uptime") return checkUptime();
  if (job.name === "agent") return runAgent(job.data.websiteId, job.data.agent, job.data.topic);
  if (job.name === "change") return runChange(job.data.changeId);
  if (job.name === "article") return runArticle(job.data.articleId, job.data.imagesOnly);
  if (job.name === "publish") return publishStep(job.data.changeId, job.data.attempt);
  if (job.name === "deploy") return runDeploy(job.data.websiteId);
  if (job.name === "verify") { await verifyChange(job.data.changeId); const c = await db.codeChange.findUnique({ where: { id: job.data.changeId }, select: { websiteId: true } }); if (c) await checkLive(c.websiteId); return; }
  // Without internet every step would fail, so the job waits and tries again until the connection is back.
  if (!(await isOnline())) {
    console.log("No internet connection. The website check will try again soon.");
    await job.moveToDelayed(Date.now() + OFFLINE_RETRY, token);
    throw new DelayedError();
  }
  return runCycle(job.data.websiteId);
}, { connection: redisConnection(), prefix: PREFIX, concurrency: Number(process.env.WORKER_JOBS ?? 6) });
worker.on("failed", (job, e) => console.error(`Job ${job?.name} failed:`, e.message));
worker.on("error", (e) => console.error("Worker error:", e.message));

await scheduleNightly();
await scheduleWatch();
await scheduleUptime();
await enqueueOverdue();
const redis = redisConnection();
const beat = () => redis.set(HEARTBEAT, Date.now(), "EX", 60).catch(() => {});
await beat();
setInterval(beat, 20_000);
console.log("Worker ready");
