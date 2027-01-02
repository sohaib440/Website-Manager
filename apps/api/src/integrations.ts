import { Body, Controller, Delete, Get, NotFoundException, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import { connectState, db, DEFAULT_BUDGET, DEFAULT_MODEL, enqueueAll, getSetting, googleAuthUrl, googleConnect, googleRedirectUri, JOB_IDS, JOBS, listGoogleDomains, listGoogleProperties, listProviders, listRepos, PROVIDERS, providerModels, removeProvider, saveProvider, testProvider, MODELS, newToken, OPTIONAL_AGENTS, scheduleNightly, setSetting, SETTINGS, startConnectRepo, testTool, TOOLS, type SettingKey } from "@rankpilot/core";
import type { Request, Response } from "express";
import { z } from "zod";
import { cookie, secureCookies } from "./auth.ts";
import { explain, parse } from "./http.ts";

const value = z.string().trim().max(500);
const Settings = z.object({
  googleClientId: value, googleClientSecret: value, anthropicApiKey: value, githubToken: value,
  dataforseoLogin: value, dataforseoPassword: value, pagespeedKey: value, serpapiKey: value,
  pexelsKey: value, pixabayKey: value, bingKey: value,
  changesPaused: z.enum(["true", "false"]), autoPrepare: z.enum(["true", "false"]), autoPublish: z.enum(["true", "false"]),
  disabledAgents: z.string().refine((s) => s.split(",").every((a) => !a || (OPTIONAL_AGENTS as string[]).includes(a)), "Unknown agent"),
  nightlyHour: z.string().regex(/^([0-9]|1\d|2[0-3])$/, "Choose an hour"),
  aiModel: z.string().refine((m) => m in MODELS, "Unknown model"),
  aiMonthlyBudgetUsd: z.string().regex(/^\d{1,5}(\.\d{1,2})?$/, "Enter an amount in dollars"),
}).partial().strict();
const known = (id: string) => { if (!Object.hasOwn(PROVIDERS, id)) throw new NotFoundException("Unknown AI"); return id; };
const STATE = "rankpilot_oauth";

@Controller()
export class IntegrationsController {
  /** Secret values are never sent back, only whether they are set. */
  @Get("settings")
  async settings() {
    const rows = new Set((await db.setting.findMany({ select: { key: true } })).map((r) => r.key));
    return {
      configured: Object.fromEntries((Object.keys(SETTINGS) as SettingKey[]).map((k) => [k, rows.has(k)])),
      googleClientId: (await getSetting("googleClientId")) ?? "",
      aiModel: (await getSetting("aiModel")) ?? DEFAULT_MODEL,
      aiMonthlyBudgetUsd: (await getSetting("aiMonthlyBudgetUsd")) ?? String(DEFAULT_BUDGET),
      changesPaused: (await getSetting("changesPaused")) === "true",
      autoPublish: (await getSetting("autoPublish")) === "true",
      autoPrepare: (await getSetting("autoPrepare")) === "true",
      disabledAgents: ((await getSetting("disabledAgents")) ?? "").split(",").filter(Boolean),
      nightlyHour: (await getSetting("nightlyHour")) ?? "1",
      dataforseoLogin: (await getSetting("dataforseoLogin")) ?? "",
      models: Object.entries(MODELS).map(([id, m]) => ({ id, ...m })),
      googleRedirectUri: googleRedirectUri(),
      googleConnections: await db.googleConnection.findMany({ select: { id: true, email: true, lastError: true, scopes: true } }),
    };
  }

  @Put("settings")
  async save(@Body() body: unknown) {
    const s = parse(Settings, body);
    for (const [k, v] of Object.entries(s)) await setSetting(k as SettingKey, v as string);
    if (s.nightlyHour) await scheduleNightly();
    return { ok: true };
  }

  @Get("ai/providers")
  providers() { return listProviders(); }

  /** The kinds of work that can be ticked for each AI. */
  @Get("ai/jobs")
  jobs() { return JOB_IDS.map((id) => ({ id, ...JOBS[id] })); }

  @Get("ai/providers/:id/models")
  models(@Param("id") id: string) { return explain(() => providerModels(known(id))); }

  @Put("ai/providers/:id")
  async saveAi(@Param("id") id: string, @Body() body: unknown) {
    const input = parse(z.object({ key: value.min(8, "Enter the whole key"), model: z.string().trim().min(1).max(200), jobs: z.partialRecord(z.enum(JOB_IDS), z.boolean()), limit: z.number().int().min(1000).max(1_000_000_000) }).partial().strict(), body);
    await explain(() => saveProvider(known(id), input));
    return { ok: true };
  }

  @Post("ai/providers/:id/test")
  async testAi(@Param("id") id: string) { return { model: await explain(() => testProvider(known(id))) }; }

  @Delete("ai/providers/:id")
  async removeAi(@Param("id") id: string) { await removeProvider(known(id)); return { ok: true }; }

  @Get("google/start")
  async start(@Res() res: Response) {
    const state = newToken();
    const url = await explain(() => googleAuthUrl(state));
    res.cookie(STATE, state, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/api/google", maxAge: 600_000 });
    res.redirect(url);
  }

  @Get("google/callback")
  async callback(@Req() req: Request, @Res() res: Response, @Query("code") code?: string, @Query("state") state?: string, @Query("error") error?: string) {
    const expected = cookie(req, STATE);
    res.clearCookie(STATE, { path: "/api/google" });
    let message = error ? `Google: ${error}` : "";
    if (!message && (!state || !code || state !== expected)) message = "The Google sign-in expired. Try again.";
    if (!message) try { await googleConnect(code!); await enqueueAll(); } catch (e) { message = (e as Error).message; }
    res.redirect(`${process.env.APP_URL}/system/seo-tools?${new URLSearchParams({ tool: "search-console", ...(message ? { googleError: message } : { google: "connected" }) })}`);
  }

  /** Search Console websites that are not in RankPilot yet. */
  @Get("google/new-sites")
  async newSites() {
    const added = new Set((await db.website.findMany({ select: { domain: true } })).map((s) => s.domain.replace(/^www\./, "")));
    return (await listGoogleDomains()).filter((d) => !added.has(d));
  }

  @Get("google/:id/properties")
  properties(@Param("id") id: string) { return explain(() => listGoogleProperties(id)); }

  @Delete("google/:id")
  async disconnect(@Param("id") id: string) { await db.googleConnection.delete({ where: { id } }); return { ok: true }; }

  @Post("tools/:id/test")
  async testTool(@Param("id") id: string) {
    const tool = TOOLS.find((t) => t === id);
    if (!tool) throw new NotFoundException("Unknown tool");
    return { message: await explain(() => testTool(tool)) };
  }

  @Get("github/connect")
  connecting() { return connectState(); }

  @Post("github/connect")
  async connectGithub(@Body() body: unknown) {
    const b = parse(z.object({ site: z.string().min(1), link: value.min(1, "Paste the repository link") }).strict(), body);
    if (!(await db.website.findUnique({ where: { id: b.site } }))) throw new NotFoundException("Website not found");
    return explain(async () => startConnectRepo(b.site, b.link));
  }

  @Get("github/repos")
  repos() { return explain(() => listRepos()); }
}
