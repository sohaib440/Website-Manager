import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
/** Windows opens everything in this folder when the owner signs in. */
const folder = () => process.env.STARTUP_DIR ?? (process.platform === "win32" && process.env.APPDATA ? path.join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Startup") : null);
const link = () => { const f = folder(); return f && path.join(f, "RankPilot AI.lnk"); };

export const autostartState = () => { const l = link(); return { possible: !!l, on: !!l && existsSync(l) }; };

export async function setAutostart(on: boolean) {
  const l = link();
  if (!l) throw new Error("This works on Windows only");
  if (!on) { await rm(l, { force: true }); return autostartState(); }
  // Paths go in as variables, so special characters in a folder name cannot become commands.
  const script = "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:RP_LINK); $s.TargetPath = $env:RP_NODE; $s.Arguments = '\"' + $env:RP_SCRIPT + '\"'; $s.WorkingDirectory = $env:RP_ROOT; $s.WindowStyle = 7; $s.Description = 'Starts RankPilot AI in the background'; $s.Save()";
  await promisify(execFile)("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 30_000, env: { ...process.env, RP_LINK: l, RP_NODE: process.execPath, RP_SCRIPT: path.join(root, "scripts", "background.mjs"), RP_ROOT: root } });
  const s = autostartState();
  if (!s.on) throw new Error("Windows did not save the shortcut");
  return s;
}
