"use client";
import { Check, CircleAlert, CircleCheck, Copy, ExternalLink, Hammer, Loader2, Lock, RefreshCw, Rocket, Server as ServerIcon, Settings2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { num, send, useApi, useSite, when } from "@/lib";
import { Badge, Button, Card, cx, Empty, ErrorNote, Field, Loaded, PageHeader, Panel, SiteLogo } from "@/ui";

interface Found { at: string; ready: boolean; problems: string[]; branch: string | null; commit: string | null; commitDate: string | null; apps: string[]; node: string | null; freeMb: number | null; needsKey: boolean }
interface Server { host: string; port: number; user: string; path: string; command: string; auto: boolean; identity: string | null; keyLine: string; check: Found | null }
interface Run { id: string; at: string; state: "running" | "done" | "failed"; same: boolean; from: string | null; to: string | null; problem: string | null; log: string[]; seconds: number; changes: string[] }
interface Site { id: string; name: string; domain: string; repo: string | null; branch: string | null; newest: { sha: string; message: string; at: string } | null; waiting: number; running: boolean; server: Server | null; history: Run[] }
interface Data { paused: boolean; sites: Site[] }
const short = (sha: string | null | undefined) => sha?.slice(0, 7) ?? "Unknown";

function KeyLine({ server }: { server: Server }) {
  const [copied, setCopied] = useState(false), command = `mkdir -p ~/.ssh && echo '${server.keyLine}' >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys`;
  return <div className="space-y-2 rounded-lg border border-line p-4"><p className="font-medium">Let RankPilot in</p><p className="text-muted">Log in to your server as <b className="font-medium text-text">{server.user}</b>, paste this line, press Enter, then press Check again here. Or open Settings and enter the password once.</p>
    <code className="block rounded-lg bg-raised px-3 py-2 text-xs [overflow-wrap:anywhere]">{command}</code><Button onClick={async () => { await navigator.clipboard.writeText(command); setCopied(true); }}>{copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{copied ? "Copied" : "Copy"}</Button></div>;
}

const Part = ({ n, title, text, children }: { n: number; title: string; text: string; children: React.ReactNode }) => <section className="border-b border-line p-5 sm:px-6"><header className="mb-4 flex items-start gap-3"><span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-gold/15 text-xs font-semibold text-gold">{n}</span><div><h3 className="font-semibold">{title}</h3><p className="text-muted">{text}</p></div></header><div className="space-y-4 sm:pl-9">{children}</div></section>;

function Choice<T extends string>({ name, value, onChange, items }: { name: string; value: T; onChange: (v: T) => void; items: [T, string, string][] }) {
  return <fieldset className="grid gap-2 sm:grid-cols-2"><legend className="sr-only">{name}</legend>{items.map(([v, title, text]) => <label key={v} className={cx("flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 has-focus-visible:outline-2 has-focus-visible:outline-gold", value === v ? "border-gold bg-gold/5" : "border-line hover:bg-raised")}><input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} className="mt-0.5 size-4 shrink-0 accent-gold" /><span><span className="block font-medium">{title}</span><span className="block text-xs text-faint">{text}</span></span></label>)}</fieldset>;
}

function ServerForm({ site, reload, done }: { site: Site; reload: () => Promise<unknown>; done: () => void }) {
  const s = site.server, [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [login, setLogin] = useState<"password" | "key">(s ? "key" : "password"), [restart, setRestart] = useState<"pm2" | "command">(s?.command ? "command" : "pm2");
  // "new-password" and unusual names keep the browser from filling in a login it saved for another form.
  const off = { autoComplete: "off", autoCapitalize: "none", spellCheck: false, "data-lpignore": "true", "data-1p-ignore": true } as const;
  return <form autoComplete="off" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget), v = (k: string) => String(f.get(k) ?? "").trim(); setBusy(true); setError(""); try { await send("PUT", `servers/${site.id}`, { host: v("server-host"), port: Number(v("server-port")) || 22, user: v("server-account"), path: v("server-folder"), command: restart === "command" ? v("server-restart") : "", password: login === "password" ? String(f.get("server-once") ?? "") : "" }); await reload(); done(); } catch (err) { setError((err as Error).message); } setBusy(false); }}>
    <Part n={1} title="Your server" text="You find the address in your hosting company's panel.">
      <div className="grid gap-4 sm:grid-cols-[1fr_6rem]"><Field label="Server address (IP)"><input className="input" name="server-host" required defaultValue={s?.host} placeholder="For example 203.0.113.10" {...off} /></Field><Field label="Port"><input className="input" name="server-port" type="number" min={1} max={65535} required defaultValue={s?.port ?? 22} /></Field></div>
    </Part>
    <Part n={2} title="Login" text="RankPilot uses its own key. Your password is never saved.">
      <Field label="User name on the server" hint="The user that runs the website, often root or ubuntu. Not an email address or a Google ID."><input className="input" name="server-account" required maxLength={64} defaultValue={s?.user} placeholder="For example ubuntu" {...off} /></Field>
      <Choice name="login-method" value={login} onChange={setLogin} items={s ? [["key", "Keep the current key", "Nothing to enter"], ["password", "Add the key again", "With the server password"]] : [["password", "With the password", "Used once, to add the key"], ["key", "Without a password", "You get a line to paste on the server"]]} />
      {login === "password" && <Field label="Server password"><input className="input" name="server-once" type="password" required {...off} autoComplete="new-password" /></Field>}
    </Part>
    <Part n={3} title="Website" text="Where the code is, and how the website restarts.">
      <Field label="Folder of the code" hint="The full path of the folder that contains package.json"><input className="input" name="server-folder" required defaultValue={s?.path} placeholder="For example /var/www/my-website" {...off} /></Field>
      <Choice name="restart-method" value={restart} onChange={setRestart} items={[["pm2", "It runs with pm2", "RankPilot finds it by itself"], ["command", "Another way", "You enter the restart command"]]} />
      {restart === "command" && <Field label="Restart command"><input className="input" name="server-restart" required defaultValue={s?.command} placeholder="For example sudo systemctl restart my-website" {...off} /></Field>}
      <details className="text-muted"><summary className="cursor-pointer">I don&apos;t know the folder</summary><p className="mt-2">Log in to the server and run this. The folder is next to <b className="font-medium text-text">exec cwd</b>.</p><code className="mt-2 block rounded-lg bg-raised px-3 py-2 text-xs text-text [overflow-wrap:anywhere]">pm2 describe 0 | grep &quot;exec cwd&quot;</code><p className="mt-2 text-xs text-faint">With more than one website, run pm2 list first and use the number of this one instead of 0.</p></details>
    </Part>
    <div className="space-y-3 p-5 sm:px-6">{error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3"><Button kind="primary" type="submit" busy={busy}>{busy ? "Connecting" : s ? "Save and check" : "Connect server"}</Button><p className="flex min-w-0 flex-1 basis-48 items-center gap-2 text-xs text-faint"><Lock size={14} aria-hidden className="shrink-0" />This only checks the server. Your website is not changed.</p>
        {s && <Button kind="danger" disabled={busy} onClick={async () => { if (!confirm(`Disconnect the server of ${site.name}? The website keeps running there.`)) return; await send("DELETE", `servers/${site.id}`); await reload(); done(); }}>Disconnect</Button>}</div></div>
  </form>;
}

const STEPS = [[CircleCheck, "You approve a change", "RankPilot adds it to your code on GitHub."], [Hammer, "The server builds it", "In a separate folder, while your website stays online."], [Rocket, "It goes live", "Only if the build worked. The website restarts for a moment."], [Undo2, "RankPilot checks the website", "If it does not open, the old version comes back."]] as const;
const HowItWorks = ({ branch }: { branch: string | null }) => <aside className="border-b border-line bg-raised/40 p-5 sm:p-6 lg:border-b-0 lg:border-r"><h3 className="flex items-center gap-2 text-base font-semibold"><ServerIcon size={18} aria-hidden className="text-gold" />Connect the live server</h3><p className="mt-1.5 text-muted">Today an approved change stops at GitHub. With the server connected, it goes live by itself.</p>
  <ol className="mt-6">{STEPS.map(([Icon, title, text], i) => <li key={title} className="relative flex gap-3.5 pb-6 last:pb-0">{i < STEPS.length - 1 && <span aria-hidden className="absolute bottom-0 left-4 top-8 w-px bg-line" />}<span className="grid size-8 shrink-0 place-items-center rounded-full border border-line bg-card text-gold"><Icon size={15} aria-hidden /></span><div className="pt-1"><p className="font-medium">{title}</p><p className="text-muted">{text}</p></div></li>)}</ol>
  <div className="mt-6 border-t border-line pt-5"><p className="font-medium">Before you start</p><ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted marker:text-gold">{["Make a backup or snapshot of the server", "The folder on the server was made with git clone", branch ? `The server uses the branch ${branch}` : "The server uses the same branch as RankPilot"].map((x) => <li key={x} className="[overflow-wrap:anywhere]">{x}</li>)}</ul></div></aside>;

function RunRow({ r }: { r: Run }) {
  const [Icon, tone, label] = r.state === "running" ? [Loader2, "text-gold animate-spin", "Deploying"] as const : r.state === "failed" ? [CircleAlert, "text-bad", "Not deployed"] as const : [CircleCheck, "text-good", r.same ? "Already up to date" : "Deployed"] as const;
  return <li className="px-5 py-3.5"><div className="flex items-start gap-3"><Icon size={17} aria-hidden className={cx("mt-0.5 shrink-0", tone)} /><div className="min-w-0 flex-1"><p className="flex flex-wrap justify-between gap-x-3"><span className="font-medium">{label}{r.to && !r.same && <span className="ml-2 font-normal text-faint">{short(r.from)} to {short(r.to)}</span>}</span><span className="text-xs text-faint">{when(r.at)}{r.seconds > 0 && `, ${num(r.seconds)} s`}</span></p>
    {r.state === "running" && <p className="text-muted">{r.log.at(-1) ?? "Connecting to the server"}</p>}{r.problem && <p className="text-bad [overflow-wrap:anywhere]">{r.problem}</p>}{r.changes.length > 0 && <p className="text-muted">{r.changes.join(", ")}</p>}
    {r.state !== "running" && r.log.length > 0 && <details className="mt-1 text-xs text-faint"><summary className="cursor-pointer">Details</summary><pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-raised p-3 [overflow-wrap:anywhere]">{r.log.join("\n")}</pre></details>}</div></div></li>;
}

function SiteCard({ site, paused, reload }: { site: Site; paused: boolean; reload: () => Promise<unknown> }) {
  const { withSite } = useSite(), [busy, setBusy] = useState(""), [error, setError] = useState(""), [open, setOpen] = useState(false), s = site.server, c = s?.check;
  const act = async (name: string, f: () => Promise<unknown>) => { setBusy(name); setError(""); try { await f(); } catch (e) { setError((e as Error).message); } await reload(); setBusy(""); };
  const current = !!c?.commit && c.commit === site.newest?.sha, head = <header className="flex flex-wrap items-center gap-3.5 border-b border-line px-5 py-4"><SiteLogo site={site} className="size-10 rounded-lg" /><div className="min-w-0 flex-1 basis-52"><h2 className="font-semibold">{site.name}</h2><a href={`https://${site.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted hover:text-gold">{site.domain}<ExternalLink size={12} aria-hidden /></a></div>
    {site.repo && <Badge tone={!s ? "plain" : site.running ? "warn" : c?.ready ? "good" : "bad"}>{!s ? "Server not connected" : site.running ? "Deploying" : c?.ready ? "Server ready" : "Not ready"}</Badge>}</header>;
  if (!site.repo) return <Card>{head}<Empty title="Connect its GitHub repository first">RankPilot brings code from GitHub to the server. <Link className="text-gold" href={withSite("/system/seo-tools?tool=github")}>Connect GitHub</Link></Empty></Card>;
  if (!s) return <Card>{head}<div className="grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"><HowItWorks branch={site.branch} /><ServerForm site={site} reload={reload} done={() => {}} /></div></Card>;
  return <Card>{head}
    <dl className="grid gap-px border-b border-line bg-line sm:grid-cols-2 xl:grid-cols-4">{([["On the server", short(c?.commit), c?.commitDate ? `From ${when(c.commitDate)}` : "Not read yet"], ["Newest on GitHub", short(site.newest?.sha), site.newest ? `${current ? "The same as the server" : site.newest.message}` : "Not read"], ["Branch", site.branch ?? c?.branch ?? "Unknown", c?.branch && site.branch && c.branch !== site.branch ? `The server uses ${c.branch}` : "Chosen for this website"], ["Server", `${s.user}@${s.host}`, s.path]] as const).map(([l, v, note]) => <div key={l} className="min-w-0 bg-card px-5 py-4"><dt className="text-muted">{l}</dt><dd className="mt-1 font-semibold [overflow-wrap:anywhere]">{v}</dd><p className="text-xs text-faint [overflow-wrap:anywhere]">{note}</p></div>)}</dl>
    <div className="space-y-4 p-5">
      {c && !c.ready && <div className="rounded-lg bg-bad/10 p-4"><p className="font-medium text-bad">Solve this first</p><ul className="mt-1.5 list-disc space-y-1 pl-5">{c.problems.map((p) => <li key={p} className="[overflow-wrap:anywhere]">{p}</li>)}</ul></div>}
      {c?.needsKey && <KeyLine server={s} />}
      {paused && <p className="rounded-lg bg-warn/10 px-3 py-2 text-warn">All code changes are paused in <Link href="/system/policies" className="underline">Autonomy &amp; Approval Policies</Link>.</p>}
      {c?.ready && <p className="text-muted">{current ? "Your server has the newest version." : "GitHub has a newer version than your server."}{c.apps.length > 0 && ` It runs as ${c.apps.join(", ")} in pm2.`}{site.waiting > 0 && <> {num(site.waiting)} changes wait for your decision in <Link href={withSite("/approvals")} className="text-gold">Approvals</Link>.</>}</p>}
      {error && <ErrorNote>{error}</ErrorNote>}
      <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-gold" checked={s.auto} disabled={!!busy} onChange={(e) => { const auto = e.target.checked; act("auto", () => send("PATCH", `servers/${site.id}`, { auto })); }} /><span><span className="font-medium">Deploy by itself after I approve a change</span><span className="block text-xs text-faint">{s.auto ? "On. It brings everything that is new on this branch, also changes made by others." : "Off. Changes reach the server when you press Deploy now."}</span></span></label>
      <div className="flex flex-wrap gap-2"><Button kind="primary" busy={busy === "deploy" || site.running} disabled={!c?.ready || paused || !!busy} onClick={() => confirm(`Deploy the newest code of ${site.name} from GitHub${site.branch ? ` (branch ${site.branch})` : ""} to the live server?`) && act("deploy", () => send("POST", `servers/${site.id}/deploy`))}>{!site.running && busy !== "deploy" && <Rocket size={14} aria-hidden />}{site.running ? "Deploying" : "Deploy now"}</Button><Button busy={busy === "check"} disabled={!!busy || site.running} onClick={() => act("check", () => send("POST", `servers/${site.id}/check`))}>{busy !== "check" && <RefreshCw size={14} aria-hidden />}Check again</Button><Button onClick={() => setOpen(true)}><Settings2 size={14} aria-hidden />Settings</Button></div>
      {c && <p className="text-xs text-faint">Checked {when(c.at)}{c.node && `, Node.js ${c.node}`}{c.freeMb !== null && `, ${num(c.freeMb / 1024, 1)} GB free`}</p>}
    </div>
    <div className="border-t border-line"><h3 className="px-5 pt-4 font-semibold">History</h3>{!site.history.length ? <p className="px-5 pb-5 pt-1 text-muted">Nothing was deployed by RankPilot yet.</p> : <ul className="divide-y divide-line">{site.history.map((r) => <RunRow key={r.id} r={r} />)}</ul>}</div>
    {open && <Panel title={`Server of ${site.name}`} onClose={() => setOpen(false)}><ServerForm site={site} reload={reload} done={() => setOpen(false)} /></Panel>}
  </Card>;
}

export default function Deployments() {
  const { withSite } = useSite(), q = useApi<Data>(withSite("deployments"), { refreshInterval: (d?: Data) => (d?.sites.some((s) => s.running) ? 3000 : 30_000) });
  return <><PageHeader title="Deployments" text="Brings approved changes from GitHub to your live server." /><Loaded q={q}>{(d) => !d.sites.length ? <Card><Empty title="Add a website first" /></Card> : <div className="space-y-6">{d.sites.map((s) => <SiteCard key={s.id} site={s} paused={d.paused} reload={() => q.mutate()} />)}<p className="text-muted">To undo a change that went live, open it in <Link href={withSite("/approvals?show=approved")} className="text-gold">Approvals</Link>.</p></div>}</Loaded></>;
}
