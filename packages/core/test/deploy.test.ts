import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import ssh2 from "ssh2";
import { checkScript, deployScript, isFolder, quote, readCheck, readDeploy, type Target } from "../src/deploy-script.ts";
import { newKey, runOnServer, type Login } from "../src/ssh.ts";

// A real SSH connection to a small server in this process, which runs the scripts in a real shell on throw-away folders.
const BASH = process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "/bin/bash";
const ready = existsSync(BASH), dir = ready ? mkdtempSync(join(tmpdir(), "rp-deploy-")) : "", key = newKey(), hostKey = newKey();
const unix = (p: string) => (process.platform === "win32" ? p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`) : p);
const site = join(dir, "site"), work = join(dir, "work"), hub = join(dir, "owner", "web.git").replace(/\\/g, "/");
const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
// The "website" shows what was built, and breaks when the build says so.
const web = createServer((_q, r) => { let t = ""; try { t = readFileSync(join(site, ".next", "BUILD_ID"), "utf8"); } catch { /* none */ } r.statusCode = !t || t.includes("broken") ? 502 : 200; r.end(t); });
const ssh = new ssh2.Server({ hostKeys: [hostKey.privateKey] }, (c) => {
  c.on("error", () => {});
  c.on("authentication", (x) => (x.method === "password" && x.password === "right") || (x.method === "publickey" && x.key.data.equals((ssh2.utils.parseKey(key.publicKey) as unknown as { getPublicSSH(): Buffer }).getPublicSSH())) ? x.accept() : x.reject(["password", "publickey"]));
  c.on("session", (ok) => ok().on("exec", (accept, _r, info) => { const s = accept(), p = spawn(BASH, ["-c", info.command], { env: { ...process.env, PAUSE: "0" } }); s.pipe(p.stdin); p.stdout.pipe(s, { end: false }); p.stderr.pipe(s.stderr, { end: false }); p.on("close", (n) => { s.exit(n ?? 1); s.end(); }); }));
});
let login: Login, target: Target;
const commit = (files: Record<string, string>) => { for (const [f, t] of Object.entries(files)) writeFileSync(join(work, f), t); git(work, "add", "-A"); git(work, "commit", "-qm", "change"); git(work, "push", "-q", "origin", "main"); return git(work, "rev-parse", "HEAD"); };
const deploy = async (t = target) => readDeploy((await runOnServer(login, deployScript(t), 50_000)).output);
const live = () => readFileSync(join(site, ".next", "BUILD_ID"), "utf8").trim();
const BUILD = `const fs=require("fs");const v=fs.readFileSync("version.txt","utf8").trim();if(v==="nobuild"){console.log("Type error in page.tsx");process.exit(1)}fs.mkdirSync(".next",{recursive:true});fs.writeFileSync(".next/BUILD_ID",v+" "+(fs.existsSync(".env")?fs.readFileSync(".env","utf8").trim():"noenv"))`;

before(async () => {
  if (!ready) return;
  mkdirSync(join(dir, "owner")); execFileSync("git", ["init", "-q", "--bare", "-b", "main", hub]); execFileSync("git", ["clone", "-q", hub, work], { stdio: "ignore" }); git(work, "checkout", "-qB", "main");
  commit({ "package.json": JSON.stringify({ name: "web", scripts: { build: "node build.js" }, dependencies: {}, keywords: ["next"] }), "build.js": BUILD, "version.txt": "one", ".gitignore": ".env\n.next\nnode_modules\nuploads\n" });
  execFileSync("git", ["clone", "-q", "-c", "core.autocrlf=false", hub, site], { stdio: "ignore" });
  writeFileSync(join(site, ".env"), "secret-env"); mkdirSync(join(site, "uploads")); writeFileSync(join(site, "uploads", "photo.txt"), "keep me"); mkdirSync(join(site, "node_modules")); writeFileSync(join(site, "node_modules", "x.txt"), "x");
  execFileSync("node", ["build.js"], { cwd: site });
  await new Promise<void>((r) => web.listen(0, "127.0.0.1", r)); await new Promise<void>((r) => ssh.listen(0, "127.0.0.1", r));
  login = { host: "127.0.0.1", port: (ssh.address() as AddressInfo).port, user: "me", privateKey: key.privateKey };
  target = { path: unix(site), branch: "main", repo: "owner/web", url: `http://127.0.0.1:${(web.address() as AddressInfo).port}/`, command: "echo restarted >> restarts.log" };
});
after(() => { web.close(); ssh.close(); if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

test("folders and shell values are safe", () => {
  assert.ok(isFolder("/var/www/my-site") && isFolder("/home/ubuntu/app_1.2"));
  for (const p of ["/", "/var", "var/www", "/var/../etc", "/var/www/a b", "/var/www/$(reboot)", "/var/www/x;ls"]) assert.ok(!isFolder(p), p);
  if (ready) assert.equal(execFileSync(BASH, ["-c", `printf %s ${quote("a'b $(echo x) `id`")}`], { encoding: "utf8" }), "a'b $(echo x) `id`");
});
test("a lost connection is not a success", () => { const r = readDeploy("@step Building\n@from a\n@to b\n"); assert.equal(r.ok, false); assert.match(r.problem!, /connection/); });

test("a website is deployed over SSH, and a bad version never stays online", { skip: !ready }, async (t) => {
  await t.test("login", async () => {
    await assert.rejects(runOnServer({ ...login, privateKey: undefined, password: "wrong" }, "echo hi"), /refused this user name or password/);
    await assert.rejects(runOnServer({ ...login, privateKey: newKey().privateKey }, "echo hi"), /does not accept RankPilot's key/);
    const r = await runOnServer({ ...login, privateKey: undefined, password: "right" }, "echo hi"); assert.equal(r.output.trim(), "hi");
    await assert.rejects(runOnServer({ ...login, identity: "SHA256:other" }, "echo hi"), /identity changed/);
    assert.equal((await runOnServer({ ...login, identity: r.identity }, "echo again")).output.trim(), "again");
  });
  await t.test("check", async () => {
    const v = readCheck((await runOnServer(login, checkScript(target))).output);
    assert.equal(v.folder, "yes"); assert.equal(v.git, "yes"); assert.equal(v.repo, "yes"); assert.equal(v.next, "yes"); assert.equal(v.branch, "main"); assert.equal(v.edited, ""); assert.match(v.node, /^v\d+/); assert.ok(Number(v.freemb) > 0);
    assert.equal(readCheck((await runOnServer(login, checkScript({ ...target, path: "/no/such" }))).output).folder, "no");
  });
  await t.test("nothing new", async () => { const r = await deploy(); assert.ok(r.ok && r.same, JSON.stringify(r)); });
  await t.test("a new version goes live and keeps the server's own files", async () => {
    const sha = commit({ "version.txt": "two" }), r = await deploy();
    assert.ok(r.ok && !r.same, JSON.stringify(r)); assert.equal(r.to, sha); assert.equal(live(), "two secret-env"); assert.equal(git(site, "rev-parse", "HEAD"), sha);
    assert.equal(readFileSync(join(site, "uploads", "photo.txt"), "utf8"), "keep me"); assert.ok(existsSync(join(site, "restarts.log"))); assert.ok(!existsSync(join(dir, ".rankpilot-site")) && !existsSync(join(dir, ".rankpilot-site-old")));
  });
  await t.test("a version that does not build changes nothing", async () => {
    const was = git(site, "rev-parse", "HEAD"); commit({ "version.txt": "nobuild" }); const r = await deploy();
    assert.equal(r.ok, false); assert.match(r.problem!, /could not be built/); assert.ok(r.log.some((l) => l.includes("Type error"))); assert.equal(live(), "two secret-env"); assert.equal(git(site, "rev-parse", "HEAD"), was);
  });
  await t.test("a version that does not open is taken back", async () => {
    const was = git(site, "rev-parse", "HEAD"); commit({ "version.txt": "broken" }); const r = await deploy();
    assert.equal(r.ok, false); assert.match(r.problem!, /502.*old version is back.*200/); assert.equal(live(), "two secret-env"); assert.equal(git(site, "rev-parse", "HEAD"), was); assert.ok(existsSync(join(site, "node_modules", "x.txt")));
  });
  await t.test("work done by hand on the server is never lost", async () => {
    commit({ "version.txt": "three" }); writeFileSync(join(site, "build.js"), `${BUILD}//mine`);
    const r = await deploy(); assert.equal(r.ok, false); assert.match(r.problem!, /changed by hand.*build\.js/); assert.ok(readFileSync(join(site, "build.js"), "utf8").endsWith("//mine"));
    git(site, "checkout", "-q", "--", "build.js");
    assert.match((await deploy({ ...target, branch: "other" })).problem!, /uses the branch main/);
    const ok = await deploy(); assert.ok(ok.ok, JSON.stringify(ok)); assert.equal(live(), "three secret-env");
  });
});
