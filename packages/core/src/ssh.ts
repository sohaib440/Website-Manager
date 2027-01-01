import { createHash } from "node:crypto";
import ssh2, { type ConnectConfig } from "ssh2";

export interface Login { host: string; port: number; user: string; /** Used once to install the key, and never saved. */ password?: string; privateKey?: string; /** The server's identity from the first connection. */ identity?: string | null }
export interface Ran { output: string; code: number | null; identity: string }
const MAX_OUTPUT = 400_000;

export const newKey = () => { const k = ssh2.utils.generateKeyPairSync("ed25519", { comment: "rankpilot" }); return { publicKey: k.public.trim(), privateKey: k.private }; };

const plain = (e: Error & { level?: string; code?: string }, l: Login) =>
  e.level === "client-authentication" ? (l.password ? "The server refused this user name or password" : "The server does not accept RankPilot's key yet")
  : e.code === "ENOTFOUND" ? `No server was found at ${l.host}`
  : e.code === "ECONNREFUSED" ? `The server refuses connections on port ${l.port}`
  : e.level === "client-timeout" || e.code === "ETIMEDOUT" ? `The server at ${l.host} did not answer. Check the address, the port and the firewall`
  : `The connection to the server failed: ${e.message}`;

/** Runs one script on the server and returns everything it printed. */
export function runOnServer(l: Login, script: string, timeoutMs = 60_000, onLine: (line: string) => unknown = () => {}): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const c = new ssh2.Client();
    let output = "", rest = "", identity = "", changed = false, settled = false;
    const end = (f: () => void) => { if (settled) return; settled = true; clearTimeout(timer); f(); c.end(); };
    const timer = setTimeout(() => end(() => reject(new Error("The server took too long"))), timeoutMs);
    c.on("ready", () => c.exec("bash -s", (err, s) => {
      if (err) return end(() => reject(new Error("The server does not allow commands for this user")));
      let code: number | null = null;
      const read = (d: Buffer) => { const t = d.toString("utf8"); if (output.length < MAX_OUTPUT) output += t; const lines = (rest + t).split("\n"); rest = lines.pop()!; for (const x of lines) onLine(x); };
      s.on("data", read); s.stderr.on("data", read);
      s.on("exit", (n: number | null) => { code = n; });
      s.on("close", () => end(() => resolve({ output, code, identity })));
      s.end(script);
    }));
    c.on("keyboard-interactive", (_n, _i, _l, prompts, finish) => finish(prompts.map(() => l.password ?? "")));
    c.on("error", (e) => end(() => reject(new Error(changed ? "The server's identity changed since it was connected. If you did not reinstall the server, someone may be in between. To accept it, disconnect the server here and connect it again" : plain(e, l)))));
    c.on("close", () => end(() => reject(new Error("The server closed the connection"))));
    const config: ConnectConfig = {
      host: l.host, port: l.port, username: l.user, readyTimeout: 20_000, keepaliveInterval: 15_000, keepaliveCountMax: 8,
      hostVerifier: (key: Buffer) => { identity = `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`; changed = !!l.identity && l.identity !== identity; return !changed; },
      ...(l.password ? { password: l.password, tryKeyboard: true } : { privateKey: l.privateKey }),
    };
    try { c.connect(config); } catch (e) { end(() => reject(new Error(`The connection could not be started: ${(e as Error).message}`))); }
  });
}
