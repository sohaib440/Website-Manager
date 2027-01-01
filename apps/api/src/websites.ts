import { Body, Controller, Delete, Get, HttpException, NotFoundException, Param, Patch, Post, Res } from "@nestjs/common";
import { db, enqueueCycle, inspectRepo, listBranches, normalizeDomain, assertPublicHost, siteLogo, SOURCES, type Source } from "@rankpilot/core";
import type { Response } from "express";
import { z } from "zod";
import { explain, parse } from "./http.ts";

const text = z.string().trim().max(300).nullish().transform((v) => v || null);
const Fields = z.object({
  name: z.string().trim().min(1).max(100),
  domain: z.string().trim().min(1).max(253),
  niche: text, country: text, language: text, objective: text,
  groupName: text,
  maxPages: z.number().int().min(1).max(2000),
  repo: text, branch: text,
  googleConnectionId: text, gscProperty: text,
  ga4Property: text.refine((v) => !v || /^properties\/\d+$/.test(v), "Choose a GA4 property"),
  adsenseAccount: text.refine((v) => !v || /^accounts\/pub-\d+$/.test(v), "Choose an AdSense account"),
  status: z.enum(["active", "paused"]),
});
const Create = Fields.partial().required({ domain: true });

async function prepare<T extends z.infer<ReturnType<typeof Fields.partial>>>(input: T) {
  const data: T & { framework?: string | null } = { ...input };
  if (input.domain) {
    data.domain = await explain(() => normalizeDomain(input.domain!));
    await explain(() => assertPublicHost(new URL(`https://${data.domain}`).hostname).catch((e) => { throw e.code === "ENOTFOUND" ? new Error(`${data.domain} was not found. Check the spelling.`) : e; }));
  }
  if (input.repo) Object.assign(data, await explain(() => inspectRepo(input.repo!, input.branch)));
  else if (input.repo === null) Object.assign(data, { framework: null, branch: null });
  return data;
}

@Controller("websites")
export class WebsitesController {
  @Get()
  async list() {
    const [sites, issues, recs, pending] = await Promise.all([
      db.website.findMany({ orderBy: { name: "asc" }, include: { crawls: { take: 1, orderBy: { createdAt: "desc" } }, runs: { where: { status: "running" }, select: { agent: true } }, syncStates: true } }),
      db.issue.groupBy({ by: ["websiteId", "severity"], where: { status: "open" }, _count: true }),
      db.recommendation.groupBy({ by: ["websiteId"], where: { status: "proposed" }, _count: true }),
      db.codeChange.groupBy({ by: ["websiteId"], where: { status: "pending" }, _count: true }),
    ]);
    return sites.map(({ crawls, runs, syncStates, ...s }) => ({
      ...s,
      lastCrawl: crawls[0] ?? null,
      googleChecked: syncStates.find((x) => x.source === "gsc")?.lastSuccessAt ?? null,
      running: runs.map((r) => r.agent),
      syncErrors: syncStates.filter((x) => x.status === "error").map((x) => ({ source: x.source, error: x.error })),
      issues: Object.fromEntries(issues.filter((i) => i.websiteId === s.id).map((i) => [i.severity, i._count])),
      pending: pending.find((r) => r.websiteId === s.id)?._count ?? 0,
      proposed: recs.find((r) => r.websiteId === s.id)?._count ?? 0,
    }));
  }

  @Get(":id/branches")
  async branches(@Param("id") id: string) {
    const site = await db.website.findUnique({ where: { id }, select: { repo: true } });
    if (!site?.repo) throw new NotFoundException("Connect a GitHub repository first");
    const [list, waiting] = await Promise.all([explain(() => listBranches(site.repo!)), db.codeChange.groupBy({ by: ["baseBranch"], where: { websiteId: id, status: "pending" }, _count: true })]);
    return list.map((b) => ({ ...b, waiting: waiting.find((w) => w.baseBranch === b.name)?._count ?? 0 }));
  }

  @Get(":id/logo")
  async logo(@Param("id") id: string, @Res() res: Response) {
    const site = await db.website.findUnique({ where: { id }, select: { domain: true } });
    const logo = site && (await siteLogo(site.domain));
    if (!logo) throw new NotFoundException("This website has no logo");
    // An SVG file can contain scripts. This stops them if the image is opened by itself.
    res.set({ "content-type": logo.type, "cache-control": "private, max-age=86400", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "x-content-type-options": "nosniff" }).send(logo.data);
  }

  @Post()
  async create(@Body() body: unknown) {
    const data = await prepare(parse(Create, body));
    if (await db.website.findUnique({ where: { domain: data.domain } })) throw new HttpException("This domain is already added", 409);
    const site = await db.website.create({ data: { ...data, name: data.name ?? data.domain } });
    await enqueueCycle(site.id);
    return site;
  }

  @Patch(":id")
  async update(@Param("id") id: string, @Body() body: unknown) {
    const input = parse(Fields.partial(), body);
    const old = await db.website.findUniqueOrThrow({ where: { id } });
    // A branch belongs to a repository: keep it when the repository stays the same, and check it when only the branch changes.
    if (input.repo && input.repo === old.repo) input.branch ??= old.branch;
    else if (input.repo === undefined && input.branch && old.repo) input.repo = old.repo;
    const data = await prepare(input);
    const changed = (k: keyof typeof input & keyof typeof old) => input[k] !== undefined && input[k] !== old[k];
    return db.$transaction(async (tx) => {
      // Data from a different property must never be mixed into one history.
      for (const source of Object.keys(SOURCES) as Source[])
        if (changed(SOURCES[source])) {
          const where = { websiteId: id };
          await tx.syncState.deleteMany({ where: { ...where, source } });
          if (source === "gsc") { await tx.queryPage.deleteMany({ where }); await tx.searchDaily.deleteMany({ where }); await tx.searchDimDaily.deleteMany({ where }); }
          if (source === "ga4") await tx.analyticsDaily.deleteMany({ where });
          if (source === "adsense") await tx.adsenseDaily.deleteMany({ where });
        }
      // Once the owner makes a choice, automatic matching must not override it.
      return tx.website.update({ where: { id }, data: { ...data, ...(changed("googleConnectionId") ? { googleAuto: false } : {}), ...(changed("repo") ? { repoAuto: false } : {}) } });
    });
  }

  @Delete(":id")
  async remove(@Param("id") id: string) {
    await db.website.delete({ where: { id } });
    return { ok: true };
  }

  @Post(":id/run")
  async run(@Param("id") id: string) {
    await db.website.findUniqueOrThrow({ where: { id } });
    return { queued: await enqueueCycle(id) };
  }
}
