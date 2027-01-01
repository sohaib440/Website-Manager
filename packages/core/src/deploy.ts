import type { Prisma } from "@prisma/client";
import { changesPaused } from "./changes.ts";
import { db } from "./db.ts";
import { checkScript, deployScript, isFolder, quote, readCheck, readDeploy, type DeployResult, type Target } from "./deploy-script.ts";
import { gh } from "./github.ts";
import { errorText } from "./net.ts";
import { enqueueDeploy, enqueueVerify, getQueue } from "./queue.ts";
import { getSetting, setSetting } from "./settings.ts";
import { newKey, runOnServer, type Login } from "./ssh.ts";

const KIND = "deploy", DEPLOY_MS = 25 * 60_000;
interface Server { host: string; port: number; user: string; path: string; command: string; auto: boolean; publicKey: string; privateKey: string; identity: string | null; check: ServerCheck | null }
/** What was found on the server the last time RankPilot looked. */
export interface ServerCheck { at: string; ready: boolean; problems: string[]; branch: string | null; commit: string | null; commitDate: string | null; apps: string[]; node: string | null; freeMb: number | null; needsKey: boolean }
export interface ServerInput { host: string; port: number; user: string; path: string; command: string; password?: string }

const load = async (): Promise<Record<string, Server>> => JSON.parse((await getSetting("deployServers")) ?? "{}");
const store = async (websiteId: string, s: Server | null) => { const all = await load(); if (s) all[websiteId] = s; else delete all[websiteId]; await setSetting("deployServers", Object.keys(all).length ? JSON.stringify(all) : ""); };
const loginOf = (s: Server): Login => ({ host: s.host, port: s.port, user: s.user, privateKey: s.privateKey, identity: s.identity });

async function targetOf(websiteId: string, s: Server): Promise<Target> {
  const w = await db.website.findUniqueOrThrow({ where: { id: websiteId } });
  if (!w.repo) throw new Error("Connect a GitHub repository to this website first");
  const branch = w.branch || (await gh<{ default_branch: string }>(`/repos/${w.repo}`)).default_branch;
  return { path: s.path, branch, repo: w.repo, url: `https://${w.domain}/`, command: s.command };
}

/** Judges what the server answered, in words the owner can act on. */
export function judge(v: Record<string, string>, t: Target): Omit<ServerCheck, "at" | "needsKey"> {
  const problems: string[] = [], apps = (v.apps ?? "").split(" ").filter(Boolean), freeMb = Number(v.freemb) || null;
  if (v.folder !== "yes") problems.push(`The folder ${t.path} does not exist on the server`);
  else {
    if (v.giterror) problems.push(`Git does not work in this folder: ${v.giterror}`);
    else if (v.git !== "yes") problems.push("This folder is not a copy of the GitHub repository. It must be made with git clone");
    else {
      if (v.repo !== "yes") problems.push(`This folder belongs to another repository than ${t.repo}`);
      if (v.branch !== t.branch) problems.push(`The server uses the branch ${v.branch || "(none)"}, but RankPilot works on ${t.branch}. Choose the same branch for both`);
      if (v.edited) problems.push(`These files were changed by hand on the server: ${v.edited}`);
    }
    if (v.next !== "yes") problems.push("No Next.js website was found in this folder");
    if (v.write !== "yes") problems.push("This user may not write in this folder and the folder above it");
    if (!v.node) problems.push("Node.js was not found for this user");
    if (!apps.length && !t.command) problems.push("No pm2 app runs from this folder. Enter the command that restarts the website");
    if (freeMb !== null && freeMb < 2000) problems.push(`Only ${freeMb} MB is free on the server. A build needs about 2,000 MB`);
  }
  return { ready: !problems.length, problems, branch: v.branch || null, commit: v.commit || null, commitDate: v.date || null, apps, node: v.node || null, freeMb };
}

async function look(websiteId: string, s: Server): Promise<void> {
  const empty = { ready: false, branch: null, commit: null, commitDate: null, apps: [], node: null, freeMb: null, at: new Date().toISOString() };
  try {
    const t = await targetOf(websiteId, s), r = await runOnServer(loginOf(s), checkScript(t));
    s = { ...s, identity: s.identity ?? r.identity, check: { ...judge(readCheck(r.output), t), at: empty.at, needsKey: false } };
  } catch (e) { const p = errorText(e); s = { ...s, check: { ...empty, problems: [p], needsKey: /does not accept RankPilot's key/.test(p) } }; }
  // The owner may have changed something meanwhile, so only the result is added.
  const now = (await load())[websiteId];
  if (now) await store(websiteId, { ...now, identity: s.identity, check: s.check });
}

/** Saves the server and looks at it. Nothing of the website is changed. */
export async function connectServer(websiteId: string, input: ServerInput) {
  const path = input.path.trim().replace(/\/+$/, "");
  if (!isFolder(path)) throw new Error("Enter the full path of the website's folder, such as /var/www/my-website");
  const old = (await load())[websiteId], same = old && old.host === input.host && old.port === input.port;
  const key = old ?? newKey();
  let s: Server = { host: input.host, port: input.port, user: input.user, path, command: input.command.trim(), auto: old?.auto ?? true, publicKey: key.publicKey, privateKey: key.privateKey, identity: same ? old.identity : null, check: null };
  if (input.password) {
    const line = `restrict ${s.publicKey}`;
    const r = await runOnServer({ host: s.host, port: s.port, user: s.user, password: input.password, identity: s.identity }, `umask 077; mkdir -p ~/.ssh && touch ~/.ssh/authorized_keys && { grep -qF ${quote(s.publicKey)} ~/.ssh/authorized_keys || { [ -z "$(tail -c1 ~/.ssh/authorized_keys)" ] || echo >> ~/.ssh/authorized_keys; echo ${quote(line)} >> ~/.ssh/authorized_keys; }; } && echo key-ready\n`);
    if (!r.output.includes("key-ready")) throw new Error(`The key could not be added on the server: ${r.output.trim().slice(0, 200) || "no answer"}`);
    s = { ...s, identity: s.identity ?? r.identity };
  }
  await store(websiteId, s);
  await look(websiteId, s);
}
const need = async (websiteId: string) => { const s = (await load())[websiteId]; if (!s) throw new Error("Connect the server of this website first"); return s; };
export const checkServer = async (websiteId: string) => { await look(websiteId, await need(websiteId)); };
export const setAutoDeploy = async (websiteId: string, auto: boolean) => store(websiteId, { ...(await need(websiteId)), auto });
/** Forgets the server here. The website keeps running there. */
export const disconnectServer = (websiteId: string) => store(websiteId, null);

/** Brings the newest approved code to the server. */
export async function startDeploy(websiteId: string): Promise<void> {
  const s = await need(websiteId);
  if (await changesPaused()) throw new Error("Code changes are paused in Autonomy & Approval Policies");
  if (!s.check?.ready) throw new Error("The server is not ready yet. Solve the points below and press Check again");
  if (!(await enqueueDeploy(websiteId))) throw new Error("A deployment of this website is already running");
}

/** After a change reached GitHub: deploy it, or wait for the hosting to do it. The website is checked afterwards. */
export async function afterMerge(changeId: string): Promise<void> {
  const c = await db.codeChange.findUniqueOrThrow({ where: { id: changeId }, select: { websiteId: true } }), s = (await load())[c.websiteId];
  // A deployment that is running already looks for newer changes before it ends.
  if (s?.auto && s.check?.ready) await enqueueDeploy(c.websiteId); else await enqueueVerify(changeId);
}

interface Saved extends DeployResult { state: "running" | "done" | "failed"; seconds: number; changes: string[] }
export async function runDeploy(websiteId: string): Promise<void> {
  for (let round = 0; round < 5; round++) {
    const s = (await load())[websiteId];
    if (!s || (await changesPaused())) return;
    const started = new Date(), waiting = { websiteId, status: "merged", health: null };
    const first: Saved = { state: "running", ok: false, same: false, from: null, to: null, problem: null, log: [], seconds: 0, changes: [] };
    const row = await db.research.create({ data: { websiteId, kind: KIND, input: "", data: first as unknown as Prisma.InputJsonValue } });
    const save = (d: Saved) => db.research.update({ where: { id: row.id }, data: { data: d as unknown as Prisma.InputJsonValue } });
    let r: DeployResult;
    const steps: string[] = [];
    try {
      const t = await targetOf(websiteId, s);
      r = readDeploy((await runOnServer(loginOf(s), deployScript(t), DEPLOY_MS, (l) => { if (l.startsWith("@step ")) { steps.push(l.slice(6)); void save({ ...first, log: [...steps] }).catch(() => {}); } })).output);
    } catch (e) { r = { ...first, problem: errorText(e), log: steps }; }
    const merged = await db.codeChange.findMany({ where: waiting, select: { id: true, title: true, decidedAt: true } });
    const live = merged.filter((c) => c.decidedAt && c.decidedAt < started);
    await save({ ...r, state: r.ok ? "done" : "failed", seconds: Math.round((Date.now() - +started) / 1000), changes: r.ok && !r.same ? live.map((c) => c.title) : [] });
    if (!r.ok) return void (await look(websiteId, s));
    for (const c of live) await enqueueVerify(c.id, 0);
    await look(websiteId, s);
    if (live.length === merged.length) return;
  }
}
/** A deployment that was cut off when RankPilot stopped. The server finishes or puts the old version back by itself. */
export async function endCutOffDeploys(): Promise<void> {
  for (const r of await db.research.findMany({ where: { kind: KIND, data: { path: ["state"], equals: "running" } } })) await db.research.update({ where: { id: r.id }, data: { data: { ...(r.data as object), state: "failed", problem: "RankPilot was stopped during this deployment. Press Check again to see what is on the server" } } });
}

export async function deployOverview(websiteIds: string[]) {
  const [servers, paused, sites] = await Promise.all([load(), changesPaused(), db.website.findMany({ where: { id: { in: websiteIds } }, orderBy: { name: "asc" }, select: { id: true, name: true, domain: true, repo: true, branch: true } })]);
  return { paused, sites: await Promise.all(sites.map(async (w) => {
    const s = servers[w.id], [rows, waiting, job] = await Promise.all([db.research.findMany({ where: { websiteId: w.id, kind: KIND }, orderBy: { createdAt: "desc" }, take: 20 }), db.codeChange.count({ where: { websiteId: w.id, status: "pending" } }), getQueue().getJob(`deploy-${w.id}`)]);
    let newest: { sha: string; message: string; at: string } | null = null;
    if (w.repo) try { const c = await gh<{ sha: string; commit: { message: string; committer: { date: string } } }>(`/repos/${w.repo}/commits/${encodeURIComponent(w.branch || "HEAD")}`); newest = { sha: c.sha, message: c.commit.message.split("\n")[0], at: c.commit.committer.date }; } catch { /* shown as unknown */ }
    // The private key never leaves the server side.
    return { ...w, newest, waiting, running: !!job, server: s ? { host: s.host, port: s.port, user: s.user, path: s.path, command: s.command, auto: s.auto, identity: s.identity, keyLine: `restrict ${s.publicKey}`, check: s.check } : null, history: rows.map((r) => ({ id: r.id, at: r.createdAt, ...(r.data as unknown as Saved) })) };
  })) };
}
