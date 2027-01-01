// Asks a running RankPilot to stop, wherever it was started from.
import { existsSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), file = path.join(root, ".data", "stop");
process.loadEnvFile(path.join(root, ".env"));
const open = (port) => new Promise((r) => { const c = net.connect(Number(port), "127.0.0.1", () => { c.destroy(); r(true); }); c.on("error", () => r(false)); });
const ports = [process.env.API_PORT, process.env.DASHBOARD_PORT], running = async () => (await Promise.all(ports.map(open))).some(Boolean);
if (!(await running())) { console.log("RankPilot AI is not running"); process.exit(0); }
writeFileSync(file, "");
for (let i = 0; i < 60 && (existsSync(file) || (await running())); i++) await new Promise((r) => setTimeout(r, 500));
if (await running()) { rmSync(file, { force: true }); console.error("RankPilot AI did not stop. Close the window it runs in"); process.exit(1); }
console.log("RankPilot AI has stopped");
