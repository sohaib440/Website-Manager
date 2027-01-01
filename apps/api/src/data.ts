import { Body, Controller, Get, Param, Post, Patch, Query } from "@nestjs/common";
import { AGENTS, aiLabel, analyticsBreakdown, analyticsExtras, analyticsOverview, compare, db, enqueueAgent, enqueueCycle, FIXABLE, getSetting, getQueue, HEARTBEAT, INDEX, monthSpend, rankings, OPTIONAL_AGENTS, type AgentId, redisConnection, searchKeys, seoOverview, SOURCES, speedOverview, uptimeOverview, visitorExtras, type Range, type Source } from "@rankpilot/core";
import { statfs } from "node:fs/promises";
import { z } from "zod";
import { parse } from "./http.ts";

let redis: ReturnType<typeof redisConnection> | undefined;
const scope = (site?: string) => (site ? { websiteId: site } : {});
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (d?: string): d is string => !!d && DATE.test(d) && !Number.isNaN(Date.parse(d));
const RANGE = (q: Record<string, string>): Range => (isDate(q.from) && isDate(q.to) && q.from <= q.to ? { from: q.from, to: q.to } : { days: [7, 28, 90, 180, 365, 480].includes(Number(q.days)) ? Number(q.days) : 28 });
const siteName = { website: { select: { name: true, domain: true } } } as const;

@Controller()
export class DataController {
  /** Each source per website, plus daily rows for the charts. The dashboard adds sites up. */
  @Get("metrics")
  async metrics(@Query("site") site?: string) {
    const sites = await db.website.findMany({ where: site ? { id: site } : {}, select: { id: true, name: true, domain: true }, orderBy: { name: "asc" } });
    const comparisons = await Promise.all(sites.map(async (s) => ({ ...s, sources: Object.fromEntries(await Promise.all((Object.keys(SOURCES) as Source[]).map(async (k) => [k, await compare(s.id, k)]))) })));
    const since = new Date(Date.now() - 92 * 864e5).toISOString().slice(0, 10);
    const where = { ...scope(site), date: { gte: since } };
    const orderBy = { date: "asc" } as const;
    const [gsc, ga4, adsense] = await Promise.all([
      db.searchDaily.groupBy({ by: ["date"], where, orderBy, _sum: { clicks: true, impressions: true } }),
      db.analyticsDaily.groupBy({ by: ["date"], where, orderBy, _sum: { sessions: true, engagedSessions: true, keyEvents: true } }),
      db.adsenseDaily.groupBy({ by: ["date", "currency"], where, orderBy, _sum: { earnings: true } }),
    ]);
    return { sites: comparisons, daily: { gsc: gsc.map((r) => ({ date: r.date, ...r._sum })), ga4: ga4.map((r) => ({ date: r.date, ...r._sum })), adsense: adsense.map((r) => ({ date: r.date, currency: r.currency, ...r._sum })) } };
  }

  /** Everything on the Analytics page. */
  @Get("analytics")
  async analytics(@Query() q: Record<string, string>) { return analyticsOverview(await this.siteIds(q.site), RANGE(q)); }

  @Get("performance")
  async speed(@Query("site") site?: string) { const ids = await this.siteIds(site), [speed, uptime] = await Promise.all([speedOverview(ids), uptimeOverview(ids)]); return { ...speed, uptime }; }

  @Get("uptime")
  async uptime() { return uptimeOverview(await this.siteIds()); }

  @Get("rankings")
  async ranks(@Query() q: Record<string, string>) { return { list: await rankings(await this.siteIds(q.site), RANGE(q)) }; }

  /** The extra charts on the SEO Overview page. */
  @Get("seo-overview")
  async seo(@Query() q: Record<string, string>) { return seoOverview(await this.siteIds(q.site), RANGE(q)); }

  @Get("search-extras")
  async extras(@Query() q: Record<string, string>) { return analyticsExtras(await this.siteIds(q.site), RANGE(q)); }

  @Get("visitor-extras")
  async visitors(@Query("site") site?: string) { return visitorExtras(await this.siteIds(site)); }

  /** Which pages Google has, one report for each website. */
  @Get("google-index")
  async index(@Query("site") site?: string) {
    return db.research.findMany({ where: { kind: INDEX, websiteId: { in: await this.siteIds(site) } }, orderBy: { createdAt: "desc" }, distinct: ["websiteId"], select: { websiteId: true, createdAt: true, data: true, website: { select: { name: true } } } });
  }

  @Get("analytics/:dimension")
  async breakdown(@Param("dimension") dimension: string, @Query() q: Record<string, string>) {
    return analyticsBreakdown(await this.siteIds(q.site), RANGE(q), dimension === "device" ? "device" : "country");
  }
  private async siteIds(site?: string) { return (await db.website.findMany({ where: site ? { id: site } : {}, select: { id: true } })).map((s) => s.id); }

  @Get("search-keys")
  async keys(@Query("kind") kind: string, @Query("site") site?: string) {
    const ids = site ? [site] : (await db.website.findMany({ select: { id: true } })).map((s) => s.id);
    return (await Promise.all(ids.map((id) => searchKeys(id, kind === "page" ? "page" : "query")))).flat().sort((a, b) => b.impressions - a.impressions);
  }

  @Get("issues")
  async issues(@Query("site") site?: string, @Query("status") status = "open", @Query("types") types?: string) {
    const rows = await db.issue.findMany({ where: { ...scope(site), status, ...(types ? { type: { in: types.split(",") } } : {}) }, include: { website: { select: { name: true, domain: true, repo: true } } }, orderBy: [{ lastSeen: "desc" }, { id: "asc" }], take: 2000 });
    return rows.map((r) => ({ ...r, fixable: !!r.website.repo && FIXABLE.includes(r.type) }));
  }

  @Patch("issues/:id")
  setIssue(@Param("id") id: string, @Body() body: unknown) {
    return db.issue.update({ where: { id }, data: parse(z.object({ status: z.enum(["open", "ignored"]) }), body) });
  }

  @Get("crawls")
  crawls(@Query("site") site?: string) {
    return db.crawlRun.findMany({ where: scope(site), include: { ...siteName, _count: { select: { pages: true } } }, orderBy: { createdAt: "desc" }, take: 20 });
  }

  @Get("recommendations")
  recommendations(@Query("site") site?: string) {
    return db.recommendation.findMany({ where: scope(site), include: siteName, orderBy: { createdAt: "desc" }, take: 300 });
  }

  @Patch("recommendations/:id")
  decide(@Param("id") id: string, @Body() body: unknown) {
    const { status } = parse(z.object({ status: z.enum(["proposed", "accepted", "rejected", "done"]) }), body);
    return db.recommendation.update({ where: { id }, data: { status, decidedAt: status === "proposed" ? null : new Date() } });
  }

  @Get("agents")
  async agents(@Query("site") site?: string) {
    const runs = await db.agentRun.findMany({ where: scope(site), include: { ...siteName, logs: { orderBy: { id: "desc" }, take: 1, select: { message: true } } }, orderBy: { startedAt: "desc" }, take: 200 });
    const off = ((await getSetting("disabledAgents")) ?? "").split(",");
    return { agents: Object.entries(AGENTS).map(([id, a]) => ({ id, optional: OPTIONAL_AGENTS.includes(id as AgentId), off: off.includes(id), ...a })), runs: runs.map(({ logs, ...r }) => ({ ...r, ai: aiLabel(r.ai), now: r.status === "running" ? logs[0]?.message ?? null : null })), monthSpendUsd: await monthSpend() };
  }

  /** Starts one agent, or all of them, on one website or on every active website. */
  @Post("agents/run")
  async start(@Body() body: unknown) {
    const b = parse(z.object({ site: z.string().optional(), agent: z.string().refine((a) => Object.hasOwn(AGENTS, a), "Unknown agent").optional() }), body);
    const sites = await db.website.findMany({ where: b.site ? { id: b.site } : { status: "active" }, select: { id: true } });
    const started = await Promise.all(sites.map((s) => (b.agent ? enqueueAgent(s.id, b.agent) : enqueueCycle(s.id))));
    return { websites: sites.length, started: started.filter(Boolean).length };
  }

  @Get("agents/runs/:id/logs")
  async logs(@Param("id") runId: string) {
    return (await db.agentLog.findMany({ where: { runId }, orderBy: { id: "asc" }, take: 1000 })).map(({ id: _, ...l }) => l);
  }

  @Get("reports")
  reports(@Query("site") site?: string) {
    return db.report.findMany({ where: scope(site), include: siteName, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 60 });
  }

  @Get("system")
  async system() {
    const freeBytes = await statfs(process.cwd()).then((d) => d.bavail * d.bsize, () => null);
    try {
      redis ??= redisConnection();
      const beat = await redis.get(HEARTBEAT);
      const next = (await getQueue().getJobSchedulers())[0]?.next ?? null;
      return { worker: beat !== null, nextNightlyRun: next, freeBytes };
    } catch { return { worker: false, nextNightlyRun: null, freeBytes }; }
  }
}
