// Starts the database, applies migrations, then runs the API, worker and dashboard together.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const prod = process.argv[2] === "prod";
process.chdir(root);
if (!existsSync(".env")) { console.error("No .env file. Run: npm run setup"); process.exit(1); }
process.loadEnvFile(".env");

let stopDatabase = () => {};
const children = [];
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill();
  stopDatabase();
  process.exit(code);
}
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());

const portInUse = (port) => new Promise((r) => { const c = net.connect(Number(port), "127.0.0.1", () => { c.destroy(); r(true); }); c.on("error", () => r(false)); });
for (const port of [process.env.API_PORT, process.env.DASHBOARD_PORT])
  if (await portInUse(port)) { console.error(`Port ${port} is already in use. RankPilot may already be running at ${process.env.APP_URL}`); process.exit(3); }
// "npm run stop" creates this file.
const stopFile = path.join(".data", "stop");
rmSync(stopFile, { force: true });
setInterval(() => { if (existsSync(stopFile) && !stopping) { rmSync(stopFile, { force: true }); console.log("Stopping"); stop(); } }, 2000).unref();

if (process.env.EMBEDDED_DB === "true") {
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const { pg_ctl } = await import(`@embedded-postgres/${{ win32: "windows", darwin: "darwin", linux: "linux" }[process.platform]}-${process.arch}`).then(async (m) => m.pg_ctl ? m : { pg_ctl: path.join(path.dirname(m.postgres), process.platform === "win32" ? "pg_ctl.exe" : "pg_ctl") });
  const u = new URL(process.env.DATABASE_URL);
  const dir = path.resolve(process.env.DB_DIR || ".data/postgres");
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: u.username, password: u.password, port: Number(u.port), persistent: true, initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {}, onError: () => {} });
  if (!existsSync(path.join(dir, "PG_VERSION"))) { console.log("Creating the local database (first run only)..."); await pg.initialise(); }

  // pg_ctl runs the database on its own, so closing the terminal cannot leave it half-working.
  const ctl = (...args) => spawnSync(pg_ctl, [...args, "-D", dir, "-w", "-t", "180"], { stdio: "ignore", windowsHide: true }).status === 0;
  stopDatabase = () => ctl("stop", "-m", "fast");
  if (existsSync(path.join(dir, "postmaster.pid")) && !stopDatabase()) ctl("stop", "-m", "immediate"); // left over from a closed terminal
  console.log("Starting the database (this can take a minute after a crash or power cut)...");
  if (!ctl("start", "-l", path.join(dir, "server.log"), "-o", `-p ${u.port} -c listen_addresses=127.0.0.1 -c min_wal_size=32MB -c max_wal_size=128MB`)) {
    console.error(`The database could not start. See ${path.join(dir, "server.log")}`);
    process.exit(1);
  }
  const client = pg.getPgClient();
  await client.connect();
  const name = u.pathname.slice(1);
  if (!(await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name])).rowCount) await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
  await client.end();
}

const node = process.execPath;
const m = spawnSync(node, ["node_modules/prisma/build/index.js", "migrate", "deploy", "--schema", "packages/core/prisma/schema.prisma"], { encoding: "utf8" });
if (m.status !== 0) { console.error(m.stdout, m.stderr); await stop(1); }

const run = (name, args, cwd = root) => {
  const c = spawn(node, args, { cwd, stdio: "inherit", env: { ...process.env, NODE_ENV: prod ? "production" : "development" } });
  c.on("exit", (code) => { if (!stopping) { console.error(`${name} stopped (code ${code})`); stop(1); } });
  children.push(c);
};
const next = path.join(root, "node_modules/next/dist/bin/next");
run("API", ["--import", "tsx", "apps/api/src/main.ts"]);
run("Worker", ["--import", "tsx", "apps/worker/src/main.ts"]);
run("Dashboard", [next, prod ? "start" : "dev", "-H", "127.0.0.1", "-p", process.env.DASHBOARD_PORT], path.join(root, "apps/dashboard"));
console.log(`\nRankPilot AI is starting at ${process.env.APP_URL}\n`);
