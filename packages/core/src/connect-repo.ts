import { spawn } from "node:child_process";
import { db } from "./db.ts";
import { bareDomain } from "./google.ts";
import { gh, inspectRepo } from "./github.ts";
import { errorText } from "./net.ts";
import { getSetting, setSetting } from "./settings.ts";

/** Accepts what people copy: the page address, a branch page, the clone address or owner/name. */
export function parseRepoLink(link: string): { repo: string; branch: string | null } | null {
  const text = link.trim().split(/[?#]/)[0];
  const path = text.match(/^(?:https?:\/\/|ssh:\/\/)?(?:[^@/\s]+@)?(?:www\.)?github\.com[/:](.+)$/i)?.[1] ?? (/^[^/:\s]+\/[^/:\s]+$/.test(text) ? text : "");
  const [owner, name = "", kind, ...rest] = path.split("/").filter(Boolean);
  const repo = `${owner}/${name.replace(/\.git$/i, "")}`;
  if (!/^[\w-]+\/[\w.-]*\w[\w.-]*$/.test(repo)) return null;
  return { repo, branch: kind === "tree" && rest.length ? decodeURIComponent(rest.join("/")) : null };
}

/** Talks to Git's own sign-in manager. If nobody is signed in to GitHub, it opens GitHub's sign-in window. */
function gitCredential(action: "fill" | "reject", fields: Record<string, string>): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    const p = spawn("git", ["credential", action], { windowsHide: true, timeout: 5 * 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.resume();
    p.on("error", () => reject(new Error("Git is not installed on this computer. Install it from git-scm.com, or use an access token below")));
    p.on("close", (code) => code === 0 ? resolve(Object.fromEntries(out.split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]))) : reject(new Error("GitHub sign-in was cancelled or did not finish. Click Connect to try again")));
    p.stdin.on("error", () => {});
    p.stdin.end(Object.entries({ protocol: "https", host: "github.com", ...fields }).map(([k, v]) => `${k}=${v}\n`).join("") + "\n");
  });
}

interface RepoInfo { full_name: string; default_branch: string; homepage: string | null; archived?: boolean; permissions?: { push?: boolean } }
/** Null when this sign-in cannot change the repository. */
async function access(repo: string, token: string): Promise<{ info: RepoInfo | null; expired: boolean }> {
  try { const info = await gh<RepoInfo>(`/repos/${repo}`, "GET", undefined, token); return { info: info.permissions?.push ? info : null, expired: false }; }
  catch (e) {
    const m = errorText(e);
    if (/GitHub error 401/.test(m)) return { info: null, expired: true };
    if (/GitHub error (403|404)/.test(m)) return { info: null, expired: false };
    throw e;
  }
}

export interface ConnectState { step: "idle" | "signing-in" | "checking" | "done" | "failed"; message: string }
let state: ConnectState = { step: "idle", message: "" };
export const connectState = () => state;

/** Runs in the background, because the owner may need a few minutes to sign in. */
export function startConnectRepo(websiteId: string, link: string): ConnectState {
  if (state.step === "signing-in" || state.step === "checking") throw new Error("A connection is already in progress. Finish the GitHub sign-in first");
  const parsed = parseRepoLink(link);
  if (!parsed) throw new Error("This is not a GitHub repository link. It should look like https://github.com/owner/name");
  state = { step: "checking", message: "Looking for the repository" };
  connect(websiteId, parsed).then((message) => (state = { step: "done", message }), (e) => (state = { step: "failed", message: errorText(e) }));
  return state;
}

async function connect(websiteId: string, { repo, branch }: { repo: string; branch: string | null }): Promise<string> {
  const site = await db.website.findUniqueOrThrow({ where: { id: websiteId } });
  const saved = await getSetting("githubToken");
  let info = saved ? (await access(repo, saved)).info : null;
  if (!info) {
    state = { step: "signing-in", message: "Signing in to GitHub. If a GitHub window opens on this computer, approve it there" };
    const path = `${repo}.git`;
    let c = await gitCredential("fill", { path });
    if (!c.password) throw new Error("GitHub sign-in did not finish. Click Connect to try again");
    let a = await access(repo, c.password);
    if (a.expired) {
      // Git does the same with a sign-in that GitHub no longer accepts.
      await gitCredential("reject", { path, username: c.username ?? "", password: c.password });
      c = await gitCredential("fill", { path });
      a = c.password ? await access(repo, c.password) : a;
    }
    const who = c.password && !a.expired ? (await gh<{ login: string }>("/user", "GET", undefined, c.password)).login : "";
    if (!a.info) throw new Error(who ? `The GitHub account ${who} cannot change ${repo}. Check the link, or ask the repository's owner to give ${who} write access` : "GitHub did not accept the sign-in. Click Connect to try again");
    // One sign-in serves every website, so it must not cut off the ones already connected.
    if (saved) for (const w of await db.website.findMany({ where: { repo: { not: null }, id: { not: websiteId } } })) if (!(await access(w.repo!, c.password)).info && (await access(w.repo!, saved)).info) throw new Error(`The GitHub account ${who} cannot change ${w.repo}, which ${w.name} uses. Give ${who} write access to it first`);
    info = a.info;
    await setSetting("githubToken", c.password);
  }
  if (info.archived) throw new Error(`${repo} is archived on GitHub, so it cannot be changed`);
  state = { step: "checking", message: "Reading the repository" };
  const found = await inspectRepo(info.full_name, branch);
  await db.website.update({ where: { id: websiteId }, data: { repo: info.full_name, ...found, repoAuto: false } });
  const other = info.homepage && bareDomain(info.homepage) !== bareDomain(site.domain) ? ` GitHub says this repository belongs to ${bareDomain(info.homepage)}, so check that it is the right one.` : "";
  return `Connected ${info.full_name} to ${site.name}: ${found.framework}, branch ${found.branch}.${other}`;
}
