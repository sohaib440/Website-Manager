import { Body, Controller, Delete, Get, HttpException, NotFoundException, Param, Patch, Post, Put, Query, Req, Res } from "@nestjs/common";
import { changeResults, checkLive, activityDetail, activityLog, AGENTS, autostartState, setAutostart, BING, fixClash, fixLinks, fixPlacement, placementView, structureView, answerService, chancesFor, getSetting, type AgentId, type MenuLink, type NewPage, addDays, aiLabel, approveChange, checksFor, compareRange, createBackup, db, enqueueChange, afterMerge, checkServer, connectServer, deployOverview, disconnectServer, setAutoDeploy, startDeploy, hashPassword, isDropAdvice, isSetupAdvice, sameAdvice, isLookup, issueChange, rejectChange, publishesItself, restoreBackup, runLookup, searchKeys, SOURCES, startRollback, today, enqueueAgent, ARTICLE_KINDS, listArticles, markPublished, nextGap, previewArticle, articleImage, redrawArticle, prepareArticle, rejectArticle, rewriteArticle, startArticle, type Source } from "@rankpilot/core";
import type { Request, Response } from "express";
import { z } from "zod";
import { Credentials, currentSession, userOf } from "./auth.ts";
import { explain, parse } from "./http.ts";

const siteName = { website: { select: { name: true, domain: true } } } as const;
const scope = (site?: string) => (site ? { websiteId: site } : {});
const adminOnly = (req: Request) => { if (userOf(req).role !== "admin") throw new HttpException("Only an administrator can do this", 403); };
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(d)), "Enter a date");

const PICTURE = /\.(svg|webp)$/;
/** An SVG file can contain scripts. The headers stop them if the image is opened by itself. */
function picture(res: Response, svg: string | null) {
  if (!svg) throw new NotFoundException("This image does not exist");
  const photo = svg.startsWith("data:image/webp;base64,");
  res.set({ "content-type": photo ? "image/webp" : "image/svg+xml", "cache-control": "private, max-age=86400", "content-security-policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox", "x-content-type-options": "nosniff" }).send(photo ? Buffer.from(svg.slice(svg.indexOf(",") + 1), "base64") : svg);
}

@Controller()
export class ActionsController {
  @Get("changes")
  async changes(@Query("site") site?: string) {
    const rows = await db.codeChange.findMany({ where: scope(site), include: { website: { select: { name: true, domain: true, branch: true } } }, orderBy: { createdAt: "desc" }, take: 200 });
    // Photos would make this list very large, and it is read often.
    const light = (edits: unknown) => (edits as { path: string; old_text: string; new_text: string }[] | null ?? []).map((e) => (PICTURE.test(e.path) ? { ...e, old_text: e.old_text && "image", new_text: e.new_text && "image" } : e));
    return Promise.all(rows.map(async (c) => ({ ...c, edits: light(c.edits), ai: aiLabel(c.ai), automatic: await publishesItself(c) })));
  }

  @Get("changes/:id/image/:n")
  async changeImage(@Param("id") id: string, @Param("n") n: string, @Res() res: Response) {
    const c = await db.codeChange.findUnique({ where: { id }, select: { edits: true } }), e = (c?.edits as { path: string; old_text: string; new_text: string }[] | undefined)?.[Number(n)];
    picture(res, e && PICTURE.test(e.path) ? e.new_text || e.old_text : null);
  }

  @Get("changes/:id/checks")
  async checks(@Param("id") id: string) {
    const c = await db.codeChange.findUniqueOrThrow({ where: { id } });
    return { checks: c.repo && c.headSha ? await checksFor(c.repo, c.headSha) : "unknown" };
  }

  @Post("changes/:id/approve")
  async approve(@Param("id") id: string, @Req() req: Request) {
    const c = await explain(() => approveChange(id, userOf(req).email));
    await afterMerge(id);
    return c;
  }

  @Post("changes/:id/reject")
  reject(@Param("id") id: string, @Req() req: Request) { return explain(() => rejectChange(id, userOf(req).email)); }

  /** Prepares a second pull request that undoes a change. It needs approval like any other change. */
  @Post("changes/:id/rollback")
  rollback(@Param("id") id: string) { return explain(() => startRollback(id, "Rollback requested in RankPilot")); }

  @Post("issues/fix")
  fixIssue(@Body() body: unknown) { const b = parse(z.object({ websiteId: z.string(), type: z.string() }), body); return explain(() => issueChange(b.websiteId, b.type)); }

  @Post("recommendations/:id/fix")
  async fixRecommendation(@Param("id") id: string) {
    const r = await db.recommendation.findUniqueOrThrow({ where: { id }, include: { website: true } });
    if (!r.website.repo) throw new HttpException("Connect a GitHub repository to this website first", 400);
    if (isSetupAdvice(r.title)) throw new HttpException("This is done by connecting the account in Settings, not by changing the code", 400);
    if (isDropAdvice(r.title)) throw new HttpException("No code change can answer this. Look at Manual actions in Google Search Console first", 400);
    // Pressing the button twice, or on two suggestions that say the same, must not start the same work again.
    const same = (await db.codeChange.findMany({ where: { websiteId: r.websiteId, status: { in: ["preparing", "pending"] } }, select: { title: true } })).some((c) => sameAdvice(c.title, r.title));
    if (same) throw new HttpException("A fix for this is already being prepared or waiting for approval", 400);
    const c = await db.codeChange.create({ data: { websiteId: r.websiteId, title: r.title, reason: `${r.problem}\n${r.evidence}\nWhat to do: ${r.action}`, url: r.url } });
    await db.recommendation.update({ where: { id }, data: { status: "accepted", decidedAt: new Date() } });
    await enqueueChange(c.id);
    return c;
  }

  /** What people, agents and RankPilot itself did. Without days, everything that was recorded. */
  @Get("activity")
  activity(@Query("site") site?: string, @Query("days") days?: string) { return activityLog(site, days ? parse(z.coerce.number().int().min(1).max(3650), days) : null); }

  @Get("activity/:id")
  async activityOf(@Param("id") id: string) { const d = await activityDetail(id); if (!d) throw new NotFoundException("No more details were kept for this entry"); return d; }

  /** The servers where the websites run, and what was deployed. */
  @Get("deployments")
  async deployments(@Query("site") site?: string) { return deployOverview((await db.website.findMany({ where: site ? { id: site } : {}, select: { id: true } })).map((w) => w.id)); }
  @Put("servers/:site")
  async saveServer(@Req() req: Request, @Param("site") site: string, @Body() body: unknown) {
    adminOnly(req);
    const b = parse(z.object({ host: z.string().trim().regex(/^[\w.:-]{1,253}$/, "Enter the address of the server, such as 203.0.113.10"), port: z.number().int().min(1).max(65535).default(22), user: z.string().trim().regex(/^[\w.-]{1,64}$/, "Enter the user name on the server, such as root or ubuntu"), path: z.string().trim().max(300), command: z.string().trim().max(300).regex(/^[^\r\n]*$/).default(""), password: z.string().max(500).optional() }), body);
    return explain(async () => { await connectServer(site, { ...b, password: b.password || undefined }); return { ok: true }; });
  }
  @Patch("servers/:site")
  setServer(@Req() req: Request, @Param("site") site: string, @Body() body: unknown) { adminOnly(req); const b = parse(z.object({ auto: z.boolean() }), body); return explain(async () => { await setAutoDeploy(site, b.auto); return { ok: true }; }); }
  @Delete("servers/:site")
  removeServer(@Req() req: Request, @Param("site") site: string) { adminOnly(req); return explain(async () => { await disconnectServer(site); return { ok: true }; }); }
  @Post("servers/:site/check")
  checkServerNow(@Param("site") site: string) { return explain(async () => { await checkServer(site); return { ok: true }; }); }
  @Post("servers/:site/deploy")
  deployNow(@Req() req: Request, @Param("site") site: string) { adminOnly(req); return explain(async () => { await startDeploy(site); return { ok: true }; }); }

  /** Everything RankPilot did for one website in the last 24 hours. */
  @Get("today")
  async today(@Query("site") site: string) {
    const websiteId = (await db.website.findUniqueOrThrow({ where: { id: site ?? "" } })).id, since = new Date(Date.now() - 24 * 3600_000);
    const [runs, services, changes, articles, rivals, chances, key, pending] = await Promise.all([
      db.agentRun.findMany({ where: { websiteId, startedAt: { gte: since } }, orderBy: { startedAt: "desc" }, distinct: ["agent"], select: { agent: true, status: true, summary: true, startedAt: true } }),
      db.serviceIdea.findMany({ where: { websiteId, status: { in: ["asked", "yes"] } }, orderBy: { createdAt: "asc" } }),
      db.codeChange.findMany({ where: { websiteId, kind: { not: "article" }, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, select: { id: true, title: true, summary: true, status: true, error: true, createdAt: true } }),
      listArticles(websiteId), db.competitor.findMany({ where: { websiteId }, orderBy: { rank: "asc" }, omit: { known: true } }), chancesFor(websiteId), getSetting("serpapiKey"),
      db.codeChange.findMany({ where: { websiteId, status: "pending" }, orderBy: { createdAt: "desc" }, select: { id: true, kind: true, title: true, summary: true, createdAt: true } }),
    ]);
    // Everything that waits for the owner, however old. A draft without a prepared change waits in the writer.
    const waiting = [...pending.map((c) => ({ ...c, draft: false })), ...articles.filter((a) => a.state === "ready").map((a) => ({ id: a.id, kind: "article", title: a.kind === "improve" ? `Improve ${a.page ? new URL(a.page).pathname : a.topic}` : `New page: ${a.topic}`, summary: null, createdAt: a.createdAt, draft: true }))].sort((a, b) => +b.createdAt - +a.createdAt);
    const order = Object.keys(AGENTS), work = [
      ...changes.map((c) => ({ id: c.id, type: "fix", topic: isDropAdvice(c.title) ? "drop" : isSetupAdvice(c.title) ? "setup" : null, title: c.title, reason: c.summary, state: c.status, error: c.error, createdAt: c.createdAt })),
      ...articles.filter((a) => a.createdAt >= since).map((a) => ({ id: a.id, type: "page", topic: null, title: a.kind === "improve" ? `Improve ${a.page ? new URL(a.page).pathname : a.topic}` : `New page: ${a.topic}`, reason: a.reason, state: a.state, error: a.error ?? a.change?.error ?? null, createdAt: a.createdAt })),
    ].sort((a, b) => +b.createdAt - +a.createdAt);
    return {
      running: runs.some((r) => r.status === "running"), serpapi: !!key, services, waiting, work, chances: chances.slice(0, 15),
      steps: runs.sort((a, b) => order.indexOf(a.agent) - order.indexOf(b.agent)).map((r) => ({ ...r, name: AGENTS[r.agent as AgentId]?.name ?? r.agent })),
      competitors: rivals.map(({ links, newPages, ...c }) => ({ ...c, services: (links as unknown as MenuLink[]).slice(0, 40), newPages: newPages as unknown as NewPage[] })),
    };
  }
  @Post("services/:id")
  answer(@Param("id") id: string, @Body() body: unknown) { const b = parse(z.object({ yes: z.boolean() }), body); return explain(() => answerService(id, b.yes)); }

  @Get("structure")
  async structure(@Query("site") site: string) {
    const websiteId = (await db.website.findUniqueOrThrow({ where: { id: site ?? "" } })).id;
    const [view, runs] = await Promise.all([structureView(websiteId), db.agentRun.findMany({ where: { websiteId, agent: { in: ["content", "architect"] } }, orderBy: { startedAt: "desc" }, distinct: ["agent"], select: { agent: true, status: true, summary: true, startedAt: true } })]);
    return { ...view, runs };
  }
  @Post("structure/links")
  links(@Body() body: unknown) { const b = parse(z.object({ site: z.string(), topic: z.string().max(100) }), body); return explain(async () => { await fixLinks(b.site, b.topic); return { ok: true }; }); }
  @Post("structure/clash")
  clash(@Body() body: unknown) { const b = parse(z.object({ site: z.string(), search: z.string().max(200) }), body); return explain(async () => { await fixClash(b.site, b.search); return { ok: true }; }); }

  /** The last month in Bing, for each website that is connected there. */
  @Get("bing")
  async bing(@Query("site") site?: string) { return { connected: !!(await getSetting("bingKey")), sites: await db.research.findMany({ where: { ...scope(site), kind: BING }, include: siteName }) }; }

  @Get("autostart")
  autostart() { return autostartState(); }
  @Post("autostart")
  autostartSet(@Req() req: Request, @Body() body: unknown) { adminOnly(req); return explain(() => setAutostart(parse(z.object({ on: z.boolean() }), body).on)); }

  @Post("gaps/run")
  async findGaps(@Body() body: unknown) {
    const b = parse(z.object({ site: z.string(), topic: z.string().trim().max(100).default("") }), body);
    await db.website.findUniqueOrThrow({ where: { id: b.site } });
    return { started: await enqueueAgent(b.site, "gaps", b.topic) };
  }
  @Get("gaps/last")
  async lastGaps(@Query("site") site: string) { return { run: await db.agentRun.findFirst({ where: { websiteId: site ?? "", agent: "gaps" }, orderBy: { startedAt: "desc" }, select: { status: true, summary: true, startedAt: true } }) }; }

  @Get("articles")
  articles(@Query("site") site?: string) { return listArticles(site); }
  /** With a topic it writes about that. Without one it takes the best content gap. */
  @Post("articles")
  async write(@Body() body: unknown) {
    const b = parse(z.object({ site: z.string(), topic: z.string().trim().max(200).default(""), kind: z.enum(ARTICLE_KINDS).optional(), keyword: z.string().trim().max(100).nullish(), page: z.string().max(2000).nullish(), points: z.array(z.string().max(500)).max(10).optional() }), body);
    return explain(async () => {
      if (b.topic) return startArticle(b.site, b);
      const gap = await nextGap(b.site, true);
      if ("skipped" in gap) throw new Error(gap.skipped);
      return startArticle(b.site, gap);
    });
  }
  @Post("articles/:id/rewrite")
  rewrite(@Param("id") id: string, @Body() body: unknown, @Req() req: Request) { const b = parse(z.object({ notes: z.string().trim().max(2000).default("") }), body); return explain(async () => { await rewriteArticle(id, b.notes, userOf(req).email); return { ok: true }; }); }
  @Post("articles/:id/images")
  redraw(@Param("id") id: string, @Body() body: unknown, @Req() req: Request) { return explain(async () => { await redrawArticle(id, userOf(req).email, parse(z.object({ infographics: z.boolean().default(false) }), body ?? {}).infographics); return { ok: true }; }); }
  @Get("articles/:id/images/:name")
  async articleImage(@Param("id") id: string, @Param("name") name: string, @Res() res: Response) { picture(res, await articleImage(id, name)); }
  @Get("articles/:id/preview")
  preview(@Param("id") id: string) { return explain(() => previewArticle(id)); }
  @Post("articles/:id/prepare")
  prepareAgain(@Param("id") id: string) { return explain(async () => { await prepareArticle(id); return { ok: true }; }); }
  @Post("articles/:id/reject")
  dropArticle(@Param("id") id: string, @Req() req: Request) { return explain(async () => { await rejectArticle(id, userOf(req).email); return { ok: true }; }); }
  @Post("articles/:id/published")
  published(@Param("id") id: string) { return explain(async () => { await markPublished(id); return { ok: true }; }); }

  @Get("research")
  research(@Query("site") site: string, @Query("kind") kind: string) { return db.research.findMany({ where: { websiteId: site ?? "", kind }, orderBy: { createdAt: "desc" }, take: 10 }); }

  /** What every approved change did, before and after. */
  @Get("results")
  async results(@Query("site") site?: string) { return changeResults((await db.website.findMany({ where: site ? { id: site } : {}, select: { id: true } })).map((w) => w.id)); }
  @Post("results/check")
  checkResults(@Body() body: unknown) { const b = parse(z.object({ site: z.string().optional() }), body); return explain(async () => { for (const w of await db.website.findMany({ where: b.site ? { id: b.site } : {}, select: { id: true } })) await checkLive(w.id); return { ok: true }; }); }

  /** Every search with the page Google shows and the page that should answer it. */
  @Get("placement")
  placement(@Query("site") site: string) { return placementView(site ?? ""); }
  @Post("placement/fix")
  fixPlace(@Body() body: unknown) { const b = parse(z.object({ site: z.string(), key: z.string().max(300) }), body); return explain(async () => { await fixPlacement(b.site, b.key); return { ok: true }; }); }

  @Post("research")
  lookup(@Body() body: unknown) {
    const b = parse(z.object({ websiteId: z.string(), kind: z.string().refine(isLookup, "Unknown lookup"), input: z.string().max(300).default("") }), body);
    return explain(() => runLookup(b.websiteId, b.kind, b.input));
  }

  @Get("tracked")
  async tracked(@Query("site") site?: string) {
    const list = await db.trackedKeyword.findMany({ where: scope(site), include: siteName, orderBy: { keyword: "asc" } });
    const found = new Map((await Promise.all([...new Set(list.map((t) => t.websiteId))].map((id) => searchKeys(id, "query", 5000)))).flat().map((r) => [`${r.websiteId} ${r.key}`, r]));
    return list.map((t) => ({ ...t, data: found.get(`${t.websiteId} ${t.keyword}`) ?? null }));
  }

  @Post("tracked")
  async track(@Body() body: unknown) {
    const b = parse(z.object({ websiteId: z.string(), keywords: z.array(z.string().trim().toLowerCase().min(1).max(200)).min(1).max(200) }), body);
    await db.website.findUniqueOrThrow({ where: { id: b.websiteId } });
    return db.trackedKeyword.createMany({ data: [...new Set(b.keywords)].map((keyword) => ({ websiteId: b.websiteId, keyword })), skipDuplicates: true });
  }

  @Post("tracked/remove")
  untrack(@Body() body: unknown) { return db.trackedKeyword.deleteMany({ where: parse(z.object({ websiteId: z.string(), keyword: z.string() }), body) }); }

  /** Average position per day for a website, or for one of its keywords. */
  @Get("position-history")
  async history(@Query("site") site?: string, @Query("keyword") keyword?: string) {
    if (!site) return [];
    const rows = keyword ? await db.searchDimDaily.findMany({ where: { websiteId: site, kind: "query", key: keyword }, orderBy: { date: "asc" } }) : await db.searchDaily.findMany({ where: { websiteId: site }, orderBy: { date: "asc" } });
    return rows.filter((r) => r.impressions).map((r) => ({ date: r.date, position: r.position })).slice(-180);
  }

  @Get("report-range")
  async range(@Query() query: unknown) {
    const { from, to, site } = parse(z.object({ from: date, to: date, site: z.string().optional() }), query);
    if (from > to || to > today() || from < addDays(to, -400)) throw new HttpException("Choose a start date before the end date, no more than 400 days apart and not in the future", 400);
    const at = { gte: new Date(`${from}T00:00:00Z`), lt: new Date(`${addDays(to, 1)}T00:00:00Z`) };
    return Promise.all((await db.website.findMany({ where: site ? { id: site } : {}, orderBy: { name: "asc" } })).map(async (s) => {
      const where = { websiteId: s.id };
      const [metrics, found, fixed, live, done, open, pending, next] = await Promise.all([
        Promise.all((Object.keys(SOURCES) as Source[]).map((k) => compareRange(s.id, k, from, to))),
        db.issue.count({ where: { ...where, firstSeen: at } }), db.issue.count({ where: { ...where, resolvedAt: at } }),
        db.codeChange.findMany({ where: { ...where, status: "merged", decidedAt: at }, select: { title: true, decidedAt: true } }),
        db.recommendation.findMany({ where: { ...where, status: "done", decidedAt: at }, select: { title: true, decidedAt: true } }),
        db.issue.groupBy({ by: ["severity"], where: { ...where, status: "open" }, _count: true }), db.codeChange.count({ where: { ...where, status: "pending" } }),
        db.recommendation.findMany({ where: { ...where, status: "proposed" }, select: { id: true, title: true, action: true, impact: true }, orderBy: { createdAt: "desc" }, take: 50 }),
      ]);
      const weight = ["high", "medium", "low"];
      return { id: s.id, name: s.name, domain: s.domain, since: s.createdAt.toISOString().slice(0, 10), metrics, found, fixed, done: [...live, ...done], open: Object.fromEntries(open.map((o) => [o.severity, o._count])), pending, next: next.filter((r) => !isSetupAdvice(r.title)).sort((a, b) => weight.indexOf(a.impact) - weight.indexOf(b.impact)).slice(0, 5) };
    }));
  }

  @Get("users")
  users(@Req() req: Request) { adminOnly(req); return db.user.findMany({ select: { id: true, email: true, role: true, createdAt: true }, orderBy: { createdAt: "asc" } }); }

  @Post("users")
  async addUser(@Req() req: Request, @Body() body: unknown) {
    adminOnly(req);
    const { role, ...c } = parse(Credentials.extend({ role: z.enum(["admin", "viewer"]) }), body);
    if (role === "viewer" && !(await db.user.count({ where: { role: "admin" } }))) throw new HttpException("Add an administrator first, so you can always log in with full access", 400);
    await db.user.create({ data: { email: c.email, passwordHash: await hashPassword(c.password), role } });
    return { ok: true };
  }

  @Delete("users/:id")
  async removeUser(@Req() req: Request, @Param("id") id: string) {
    adminOnly(req);
    await db.$transaction(async (tx) => {
      const u = await tx.user.findUniqueOrThrow({ where: { id } });
      if (u.role === "admin" && (await tx.user.count({ where: { role: "admin" } })) === 1) throw new HttpException("The last administrator cannot be removed", 400);
      await tx.user.delete({ where: { id } });
    }, { isolationLevel: "Serializable" });
    return { ok: true };
  }

  @Get("security")
  async security(@Req() req: Request) { return { sessions: await db.session.count({ where: { expiresAt: { gt: new Date() } } }), users: await db.user.count(), localOnly: true, role: userOf(req).role }; }

  @Post("security/log-out-others")
  async logOutOthers(@Req() req: Request) { return db.session.deleteMany({ where: { tokenHash: { not: currentSession(req) } } }); }

  @Get("backup")
  async backup(@Req() req: Request, @Res() res: Response) {
    adminOnly(req);
    const text = await createBackup();
    res.setHeader("content-type", "application/json");
    res.setHeader("content-disposition", `attachment; filename="rankpilot-backup-${today()}.json"`);
    res.send(text);
  }

  @Post("backup/restore")
  restore(@Req() req: Request) { adminOnly(req); return explain(() => restoreBackup(String(req.body ?? ""))); }
}
