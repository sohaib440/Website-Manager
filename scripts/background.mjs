// Runs RankPilot without a window, and starts it again when it stops by itself. Stop it with: npm run stop
import { spawn } from "node:child_process";
import { mkdirSync, openSync, statSync, truncateSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const self = fileURLToPath(import.meta.url), root = path.resolve(path.dirname(self), ".."), log = path.join(root, ".data", "rankpilot.log");
if (process.argv[2] !== "run") {
  mkdirSync(path.dirname(log), { recursive: true });
  try { if (statSync(log).size > 5_000_000) truncateSync(log); } catch { /* no log yet */ }
  const out = openSync(log, "a");
  spawn(process.execPath, [self, "run"], { cwd: root, detached: true, windowsHide: true, stdio: ["ignore", out, out] }).unref();
  console.log("RankPilot AI is starting in the background. Messages are in .data/rankpilot.log");
} else {
  let quick = 0;
  const start = () => {
    const at = Date.now();
    console.log(`\n${new Date().toISOString()} Starting`);
    spawn(process.execPath, [path.join(root, "scripts", "start.mjs"), "prod"], { cwd: root, windowsHide: true, stdio: ["ignore", "inherit", "inherit"] }).on("exit", (code) => {
      // 0 means it was asked to stop, 3 means it is running already.
      if (code === 0 || code === 3) process.exit(0);
      quick = Date.now() - at < 10 * 60_000 ? quick + 1 : 1;
      if (quick > 5) { console.error("Stopped five times in a row, so it is not started again"); process.exit(1); }
      setTimeout(start, 15_000 * quick);
    });
  };
  start();
}
