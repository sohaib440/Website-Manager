import { lookup } from "node:dns/promises";
import { BlockList, connect, isIP } from "node:net";

export const USER_AGENT = "RankPilotBot/1.0 (site audit)";

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3]] as const)
  blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) blocked.addSubnet(net, bits, "ipv6");

export function isPrivateAddress(ip: string): boolean {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return blocked.check(mapped[1], "ipv4");
  return blocked.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");
}

/** Stops the crawler from being pointed at this computer or the local network. */
export async function assertPublicHost(hostname: string): Promise<void> {
  if (process.env.ALLOW_PRIVATE_HOSTS === "true") return;
  const host = hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new Error(`${hostname} points to a private network address`);
}

/** True when a connection really opens. Names alone can still be found for a while after the internet is gone. */
const reaches = (host: string) => new Promise<boolean>((done) => { const [name, port] = host.split(":"), s = connect({ host: name, port: Number(port ?? 443) }), end = (ok: boolean) => { s.destroy(); done(ok); }; s.setTimeout(6000, () => end(false)); s.once("connect", () => end(true)); s.once("error", () => end(false)); });
/** False when this computer has no internet connection. */
export async function isOnline(): Promise<boolean> {
  const hosts = (process.env.ONLINE_HOSTS ?? "www.google.com,one.one.one.one").split(",");
  return (await Promise.all(hosts.map(reaches))).some(Boolean);
}

/** "https://Example.com/path" -> "example.com" */
export function normalizeDomain(input: string): string {
  const raw = input.trim();
  const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  if (u.username || u.password) throw new Error("Domain must not contain credentials");
  if (!u.hostname.includes(".") && u.hostname !== "localhost") throw new Error("Enter a full domain, such as example.com");
  return u.host.toLowerCase();
}

export interface PageResponse { status: number; url: string; location?: string; contentType: string; body: string; ms: number }

const MAX_BYTES = 3_000_000;

/** One request, no automatic redirects, with size and time limits. */
export async function fetchPage(url: string): Promise<PageResponse> {
  const u = new URL(url);
  await assertPublicHost(u.hostname);
  const start = Date.now();
  const res = await fetch(u, { redirect: "manual", headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5" }, signal: AbortSignal.timeout(15_000) });
  const ms = Date.now() - start;
  const contentType = res.headers.get("content-type") ?? "";
  const loc = res.headers.get("location");
  if (res.status >= 300 && res.status < 400 && loc) {
    await res.body?.cancel();
    return { status: res.status, url, location: new URL(loc, url).href, contentType, body: "", ms };
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (res.body && /html|xml|text/.test(contentType)) {
    for await (const chunk of res.body) {
      chunks.push(chunk);
      size += chunk.length;
      if (size > MAX_BYTES) break;
    }
  } else await res.body?.cancel();
  return { status: res.status, url, contentType, body: Buffer.concat(chunks).toString("utf8"), ms };
}

/** A small file such as an image or font. Null when it is missing, too large or something else. */
export async function fetchBytes(url: string, accept: string, allowed: RegExp, max: number): Promise<{ type: string; data: Buffer } | null> {
  for (let i = 0; i < 4; i++) {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return null;
    await assertPublicHost(u.hostname);
    const res = await fetch(u, { redirect: "manual", headers: { "user-agent": USER_AGENT, accept }, signal: AbortSignal.timeout(10_000) });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) { await res.body?.cancel(); url = new URL(next, url).href; continue; }
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!res.ok || !allowed.test(type) || !res.body) { await res.body?.cancel(); return null; }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const c of res.body) { chunks.push(c); size += c.length; if (size > max) return null; }
    return size ? { type, data: Buffer.concat(chunks) } : null;
  }
  return null;
}

/** JSON API request with a readable error and a retry for temporary failures. */
export async function api<T>(name: string, url: string, init: RequestInit = {}, retries = 2, timeoutMs = 60_000): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      if (attempt < retries) { await sleep(1000 * 2 ** attempt); continue; }
      throw new Error(`${name} could not be reached: ${errorText(e)}`);
    }
    if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;
    if ((res.status === 429 || res.status >= 500) && attempt < retries) { await res.body?.cancel(); await sleep(2000 * 2 ** attempt); continue; }
    const text = await res.text();
    let msg = text.slice(0, 300);
    try { const parsed = JSON.parse(text), j = Array.isArray(parsed) ? parsed[0] : parsed; msg = j.error?.message ?? j.errors?.[0]?.message ?? j.error_description ?? j.message ?? (typeof j.error === "string" ? j.error : msg); } catch { /* not JSON */ }
    throw new Error(`${name} error ${res.status}: ${msg}`);
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const errorText = (e: unknown) => {
  if (!(e instanceof Error)) return String(e);
  const cause = e.cause instanceof Error ? (e.cause as Error & { code?: string }).code || e.cause.message : "";
  return cause ? `${e.message} (${cause})` : e.message;
};
