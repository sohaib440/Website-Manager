import { Body, Controller, Get, HttpException, Post, Req, Res } from "@nestjs/common";
import { db, hashPassword, newToken, sha256, verifyPassword } from "@rankpilot/core";
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { parse } from "./http.ts";

const COOKIE = "rankpilot_session";
const DAYS = 14;
export const cookie = (req: Request, name: string) => req.headers.cookie?.split(/;\s*/).find((c) => c.startsWith(name + "="))?.slice(name.length + 1);
export const secureCookies = () => (process.env.APP_URL ?? "").startsWith("https://");

/** LOGIN_REQUIRED=false in .env turns login off. Only possible while RankPilot runs on this computer. */
const isLocal = (host = "") => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
const loginOff = process.env.LOGIN_REQUIRED === "false" && isLocal(new URL(process.env.APP_URL ?? "http://invalid").host);

async function currentUser(req: Request) {
  if (loginOff) return { id: "local", email: "Owner (login is off)", role: "admin" };
  const token = cookie(req, COOKIE);
  if (!token) return null;
  const s = await db.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
  return s && s.expiresAt > new Date() ? { id: s.user.id, email: s.user.email, role: s.user.role } : null;
}

type User = NonNullable<Awaited<ReturnType<typeof currentUser>>>;
export const userOf = (req: Request) => (req as Request & { user: User }).user;
export const currentSession = (req: Request) => sha256(cookie(req, COOKIE) ?? "");

/** Plain words for the activity log. Request contents are never stored, because they can hold keys. */
const ACTIONS: [RegExp, string][] = [
  [/^POST auth\/login/, "Logged in"], [/^POST auth\/logout/, "Logged out"], [/^POST auth\/setup/, "Created the administrator account"],
  [/^POST websites\/.+\/run/, "Started the agents"], [/^POST agents\/run/, "Started agents"], [/^POST websites$/, "Added a website"], [/^PATCH websites/, "Edited a website"], [/^DELETE websites/, "Removed a website"],
  [/^POST changes\/.+\/approve/, "Approved a code change"], [/^POST changes\/.+\/reject/, "Rejected a code change"], [/^POST changes\/.+\/rollback/, "Requested a rollback"],
  [/\/fix$/, "Asked an AI to prepare a fix"], [/^PATCH recommendations/, "Decided on a recommendation"], [/^PATCH issues/, "Changed an issue"], [/^POST research/, "Ran a paid SEO lookup"], [/^POST tracked/, "Changed tracked keywords"],
  [/^POST articles\/.+\/images/, "Asked for new images"], [/^POST articles\/.+\/rewrite/, "Asked for a new draft"], [/^POST articles\/.+\/reject/, "Rejected a page"], [/^POST articles\/.+\/published/, "Marked a page as published"], [/^POST articles\/.+\/prepare/, "Prepared a page for publishing"], [/^POST articles$/, "Asked for a new page"],
  [/^POST services\//, "Answered a question about a service"], [/^POST gaps\/run/, "Checked content gaps"], [/^POST structure\/links/, "Asked for links between pages"], [/^POST structure\/clash/, "Asked to fix competing pages"], [/^POST autostart/, "Changed the start with Windows"], [/^POST tools\//, "Tested an SEO tool"], [/^POST github\/connect/, "Connected a GitHub repository"], [/^PUT ai\//, "Changed an AI"], [/^DELETE ai\//, "Disconnected an AI"], [/^POST ai\//, "Tested an AI"], [/^PUT settings/, "Changed settings"], [/^DELETE google/, "Disconnected a Google account"], [/^POST users/, "Added a user"], [/^DELETE users/, "Removed a user"], [/^POST security/, "Logged out other sessions"], [/^POST backup/, "Restored a backup"],
];

/** Everything needs a login except the /auth routes. Changes also need a header other websites cannot send. */
export async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  try {
    // Without a login, stop other websites from reaching the API through a domain that points at this computer.
    if (loginOff && !isLocal(String(req.headers["x-forwarded-host"] ?? req.headers.host))) return void res.status(403).json({ error: "Request blocked" });
    if (req.method !== "GET" && req.method !== "HEAD" && req.headers["x-rankpilot"] !== "1") return void res.status(403).json({ error: "Request blocked" });
    const path = req.originalUrl.split("?")[0];
    const user = await currentUser(req);
    if (user) (req as Request & { user: User }).user = user;
    if (req.method !== "GET" && req.method !== "HEAD") res.on("finish", () => {
      const name = `${req.method} ${path.slice(5)}`;
      if (res.statusCode < 400) db.auditLog.create({ data: { user: user?.email ?? "Login page", action: ACTIONS.find(([re]) => re.test(name))?.[1] ?? name, target: path.slice(5) } }).catch((e) => console.error("Activity log:", e.message));
    });
    if (path.startsWith("/api/auth/")) return next();
    if (user && user.role !== "admin" && ((req.method !== "GET" && req.method !== "HEAD") || path === "/api/google/start")) return void res.status(403).json({ error: "Your account can view but not change things" });
    if (user) return next();
    res.status(401).json({ error: "Please log in" });
  } catch (e) { next(e); }
}

export const Credentials = z.object({ email: z.email().transform((e) => e.toLowerCase()), password: z.string().min(10, "Use at least 10 characters").max(200) });
let failures: number[] = [];

@Controller("auth")
export class AuthController {
  private async signIn(res: Response, userId: string) {
    const token = newToken();
    await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await db.session.create({ data: { tokenHash: sha256(token), userId, expiresAt: new Date(Date.now() + DAYS * 864e5) } });
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: secureCookies(), path: "/", maxAge: DAYS * 864e5 });
    return { ok: true };
  }

  @Get("status")
  async status(@Req() req: Request) {
    return { loginOff, needsSetup: (await db.user.count()) === 0, user: await currentUser(req) };
  }

  @Post("setup")
  async setup(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const { email, password } = parse(Credentials, body);
    const passwordHash = await hashPassword(password);
    const user = await db.$transaction(async (tx) => {
      if (await tx.user.count()) throw new HttpException("The administrator account already exists", 403);
      return tx.user.create({ data: { email, passwordHash } });
    }, { isolationLevel: "Serializable" });
    return this.signIn(res, user.id);
  }

  @Post("login")
  async login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const { email, password } = parse(z.object({ email: z.string().toLowerCase(), password: z.string().max(200) }), body);
    failures = failures.filter((t) => t > Date.now() - 15 * 60_000);
    if (failures.length >= 10) throw new HttpException("Too many failed logins. Try again in 15 minutes.", 429);
    const user = await db.user.findUnique({ where: { email } });
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      failures.push(Date.now());
      throw new HttpException("Wrong email or password", 401);
    }
    return this.signIn(res, user.id);
  }

  @Post("logout")
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = cookie(req, COOKIE);
    if (token) await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
    res.clearCookie(COOKIE, { path: "/" });
    return { ok: true };
  }
}
