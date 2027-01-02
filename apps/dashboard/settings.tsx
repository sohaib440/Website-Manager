"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { BranchPicker } from "@/branches";
import { send, useApi, when, type Site } from "@/lib";
import { Badge, Button, Card, cx, Empty, ErrorNote, Field, Loaded } from "@/ui";

interface Settings { configured: Record<string, boolean>; googleClientId: string; aiModel: string; aiMonthlyBudgetUsd: string; models: { id: string; label: string; input: number; output: number }[]; googleRedirectUri: string; googleConnections: { id: string; email: string; lastError: string | null; scopes: string }[]; changesPaused: boolean; autoPrepare: boolean; autoPublish: boolean; disabledAgents: string[]; nightlyHour: string; dataforseoLogin: string }
const A = ({ href, children }: { href: string; children: React.ReactNode }) => <a className="text-gold" href={href} target="_blank" rel="noreferrer">{children}</a>;

function Form({ title, on, children, onSaved, build }: { title: string; on?: boolean; children: React.ReactNode; onSaved: () => void; build?: (f: FormData) => Record<string, unknown> }) {
  const [state, setState] = useState<{ busy?: boolean; error?: string; saved?: boolean }>({});
  return <Card title={title} action={on === undefined ? undefined : <Badge tone={on ? "good" : "plain"}>{on ? "Set up" : "Not set up"}</Badge>}><form className="space-y-4 p-4" onSubmit={async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    // Empty secret fields mean "keep the saved one".
    const body = build ? build(new FormData(form)) : Object.fromEntries([...new FormData(form)].filter(([, v]) => v !== ""));
    setState({ busy: true });
    try { await send("PUT", "settings", body); form.querySelectorAll<HTMLInputElement>("input[type=password]").forEach((i) => (i.value = "")); setState({ saved: true }); onSaved(); } catch (err) { setState({ error: (err as Error).message }); }
  }}>{children}{state.error && <ErrorNote>{state.error}</ErrorNote>}<div className="flex items-center gap-3"><Button kind="primary" type="submit" busy={state.busy}>Save</Button>{state.saved && <span role="status" className="text-good">Saved</span>}</div></form></Card>;
}
const Secret = ({ name, set }: { name: string; set: boolean }) => <input className="input" name={name} type="password" autoComplete="new-password" placeholder={set ? "Saved. Enter a new one to replace it" : ""} />;
const useSettings = () => useApi<Settings>("settings");
const Wrap = ({ children }: { children: (s: Settings, reload: () => void) => React.ReactNode }) => { const q = useSettings(); return <Loaded q={q}>{(s) => <div className="space-y-6">{children(s, () => q.mutate())}</div>}</Loaded>; };

const FIELDS = { gscProperty: "Search Console", ga4Property: "Google Analytics", adsenseAccount: "AdSense" } as const;
const HELP: Partial<Record<keyof typeof FIELDS, React.ReactNode>> = {
  ga4Property: <>No property to choose? Create one for your website in <A href="https://analytics.google.com/analytics/web/">Google Analytics</A> with the same Google account, add its tag to the website, then come back.</>,
  adsenseAccount: <>First turn on the <A href="https://console.cloud.google.com/apis/library/adsense.googleapis.com">AdSense Management API</A> in your Google project. Then choose the account for each website.</>,
};
export function Google({ field }: { field: keyof typeof FIELDS }) {
  const params = useSearchParams();
  const sites = useApi<Site[]>("websites");
  return <Wrap>{(s, reload) => { const ready = s.configured.googleClientId && s.configured.googleClientSecret;
    const app = <Form title="Google app" on={ready} onSaved={reload}>
      <details className="text-muted"><summary className="cursor-pointer text-gold">How to get these</summary><ol className="mt-2 list-decimal space-y-1 pl-5"><li>Open console.cloud.google.com and create a project.</li><li>In APIs &amp; Services, enable: Search Console API, Google Analytics Data API, Google Analytics Admin API, AdSense Management API.</li><li>Set up the OAuth consent screen. While it is in testing mode, add your own Google accounts as test users; Google then ends each sign-in after 7 days, until you publish the app.</li><li>Create an OAuth client ID of type Web application, with this redirect address: <code className="break-all text-text">{s.googleRedirectUri}</code></li></ol></details>
      <Field label="Client ID"><input className="input" name="googleClientId" defaultValue={s.googleClientId} autoComplete="off" /></Field>
      <Field label="Client secret"><Secret name="googleClientSecret" set={s.configured.googleClientSecret} /></Field>
    </Form>;
    const accounts = <Card title="Google accounts" action={ready && <a href="/api/google/start" className="rounded-lg border border-line px-3 py-1.5 font-medium hover:bg-raised">Connect account</a>}>
      {!s.googleConnections.length ? <p className="p-4 text-muted">None connected.</p> : <ul className="divide-y divide-line">{s.googleConnections.map((c) => <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3"><div><p>{c.email}</p>{c.lastError && <p className="text-xs text-bad">{c.lastError}. Connect it again.</p>}</div><Button kind="danger" onClick={async () => { if (confirm(`Disconnect ${c.email}? Websites using it will stop syncing.`)) { await send("DELETE", `google/${c.id}`); reload(); } }}>Disconnect</Button></li>)}</ul>}
    </Card>;
    const websites = <Card title={`${FIELDS[field]} for each website`}>{HELP[field] && <p className="border-b border-line p-4 text-muted">{HELP[field]}</p>}<Loaded q={sites}>{(l) => !l.length ? <Empty title="No websites yet" /> : <ul className="divide-y divide-line">{l.map((x) => <li key={x.id} className="flex items-center justify-between gap-3 px-4 py-3"><span><Link className="hover:text-gold" href={`/websites?edit=${x.id}`}>{x.name}</Link><span className="block break-all text-xs text-faint">{x[field]}</span></span>{x[field] ? <Badge tone="good">Connected</Badge> : s.googleConnections.length ? <Link href={`/websites?edit=${x.id}`} className="whitespace-nowrap rounded-lg border border-line px-3 py-1.5 font-medium hover:bg-raised">Choose {FIELDS[field]}</Link> : <Badge>Not connected</Badge>}</li>)}</ul>}</Loaded></Card>;
    return <>
    <p className="text-muted">Search Console, Analytics and AdSense share one Google sign-in. Access is read-only, and RankPilot matches each website by itself.</p>
    {params.get("googleError") && <ErrorNote>{params.get("googleError")}</ErrorNote>}
    {params.get("google") === "connected" && <p role="status" className="text-good">Google account connected. RankPilot is now matching it to your websites.</p>}
    {s.googleConnections.length ? <>{websites}{accounts}<details><summary className="cursor-pointer text-muted hover:text-text">Google app settings</summary><div className="mt-3">{app}</div></details></> : <>{app}{accounts}{websites}</>}
  </>; }}</Wrap>;
}
interface Connecting { step: "idle" | "signing-in" | "checking" | "done" | "failed"; message: string }
export function RepoForm({ sites, reload, className }: { sites: Site[]; reload: () => void; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Connecting | null>(null);
  const live = useApi<Connecting>("github/connect", { refreshInterval: busy ? 1500 : 0, dedupingInterval: 0 });
  const step = live.data?.step;
  useEffect(() => { if (step === "signing-in" || step === "checking") setBusy(true); else if (busy && live.data && (step === "done" || step === "failed")) { setBusy(false); setResult(live.data); reload(); } }, [step, busy]); // eslint-disable-line react-hooks/exhaustive-deps
  return <form className={cx("space-y-4", className)} onSubmit={async (e) => {
    e.preventDefault(); const f = new FormData(e.currentTarget); setResult(null);
    try { const s = await send<Connecting>("POST", "github/connect", { site: f.get("site"), link: f.get("link") }); await live.mutate(s, { revalidate: false }); setBusy(true); } catch (err) { setResult({ step: "failed", message: (err as Error).message }); }
  }}>
    <Field label="Repository link" hint="Copy it from the address bar on GitHub"><input className="input" name="link" required placeholder="https://github.com/owner/name" autoComplete="off" disabled={busy} /></Field>
    {sites.length === 1 ? <input type="hidden" name="site" value={sites[0].id} /> : <Field label="Website"><select className="input" name="site" required disabled={busy}>{sites.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.domain})</option>)}</select></Field>}
    <Button kind="primary" type="submit" busy={busy}>{busy ? "Connecting" : "Connect"}</Button>
    <div role="status">{busy && live.data?.message && <p className="text-muted">{live.data.message}...</p>}{result?.step === "done" && <p className="text-good">{result.message}</p>}</div>
    {result?.step === "failed" && <ErrorNote>{result.message}</ErrorNote>}
    <p className="text-xs text-faint">RankPilot uses the GitHub sign-in on this computer and keeps it encrypted. It can then read and change the repositories your GitHub account can change. AIs with "Fix code" ticked in <Link className="text-gold" href="/system/ai-model">AI Model Settings</Link> receive the files they need.</p>
  </form>;
}
export function GitHub() {
  const sites = useApi<Site[]>("websites");
  return <Wrap>{(s, reload) => <>
    <p className="text-muted">With GitHub connected, your AIs can prepare fixes for your website's code. What may go live without you is set in <Link className="text-gold" href="/system/policies">Autonomy &amp; Approval Policies</Link>.</p>
    <Loaded q={sites}>{(l) => !l.length ? <Card><Empty title="Add a website first" /></Card> : <>
      <Card title="Connect your repository"><RepoForm className="p-4" sites={l} reload={() => { reload(); sites.mutate(); }} /></Card>
      <Card title="Connected repositories"><ul className="divide-y divide-line">{l.map((x) => <li key={x.id} className="space-y-4 px-4 py-4"><div className="flex items-center justify-between gap-3"><span className="min-w-0">{x.name}<span className="block text-xs text-faint [overflow-wrap:anywhere]">{x.repo ? `${x.repo} · ${x.framework}` : x.domain}</span></span><Badge tone={x.repo ? "good" : "plain"}>{x.repo ? "Connected" : "Not connected"}</Badge></div>{x.repo && <BranchPicker site={x} onSaved={() => sites.mutate()} />}</li>)}</ul></Card>
    </>}</Loaded>
    <details><summary className="cursor-pointer text-muted hover:text-text">Use an access token instead</summary><div className="mt-3"><Form title="Access token" on={s.configured.githubToken} onSaved={reload}>
      <Field label="Access token" hint="Encrypted before it is saved, and never shown again."><Secret name="githubToken" set={s.configured.githubToken} /></Field>
      <div className="text-muted"><p>Create a <A href="https://github.com/settings/personal-access-tokens/new">fine-grained token</A> for your website repositories only, with these permissions:</p><ul className="mt-2 list-disc space-y-1 pl-5"><li><b className="text-text">Contents</b> and <b className="text-text">Pull requests</b>: read and write (needed for fixes)</li><li><b className="text-text">Actions</b>, <b className="text-text">Commit statuses</b> and <b className="text-text">Deployments</b>: read (test and deployment results)</li></ul></div>
    </Form></div></details></>}</Wrap>;
}
const Disconnect = ({ name, keys, on, onDone }: { name: string; keys: string[]; on: boolean; onDone: () => void }) => on ? <Button kind="danger" onClick={async () => { if (confirm(`Disconnect ${name}? The data already saved stays.`)) { await send("PUT", "settings", Object.fromEntries(keys.map((k) => [k, ""]))); onDone(); } }}>Disconnect {name}</Button> : null;
export const DataForSeo = () => <Wrap>{(s, reload) => <><Form title="DataForSEO" on={s.configured.dataforseoLogin && s.configured.dataforseoPassword} onSaved={reload}>
  <p className="text-muted">A paid service for keyword research, competitors, live Google results and backlinks. RankPilot uses it only when you press a Look up button. Copy the API login and password from <A href="https://app.dataforseo.com/api-access">app.dataforseo.com</A>. Backlink pages may need their separate Backlinks subscription.</p>
  <Field label="API login"><input className="input" name="dataforseoLogin" defaultValue={s.dataforseoLogin} autoComplete="off" /></Field><Field label="API password"><Secret name="dataforseoPassword" set={s.configured.dataforseoPassword} /></Field></Form><Disconnect name="DataForSEO" keys={["dataforseoLogin","dataforseoPassword"]} on={!!s.configured.dataforseoLogin} onDone={reload} /></>}</Wrap>;
export const PageSpeedSettings = () => <Wrap>{(s, reload) => <><Form title="PageSpeed Insights" on={s.configured.pagespeedKey} onSaved={() => { reload(); send("POST", "agents/run", { agent: "speed" }).catch(() => {}); }}>
  <p className="text-muted">Free from Google. RankPilot tests up to three pages of each website once a week. The first test starts when you save.</p><p className="text-muted">Open <A href="https://developers.google.com/speed/docs/insights/v5/get-started#APIKey">Google's PageSpeed page</A>, click Get a Key, choose your Google project, then copy the key here.</p><Field label="API key"><Secret name="pagespeedKey" set={s.configured.pagespeedKey} /></Field></Form><Disconnect name="PageSpeed Insights" keys={["pagespeedKey"]} on={!!s.configured.pagespeedKey} onDone={reload} /></>}</Wrap>;
export const PixabaySettings = () => <Wrap>{(s, reload) => <><Form title="Pixabay" on={s.configured.pixabayKey} onSaved={reload}>
  <p className="text-muted">A large library of professional photos, free for business websites. Without a key, RankPilot uses the smaller StockSnap library, which allows only 10 searches a day. Log in to Pixabay, open <A href="https://pixabay.com/api/docs/">its API page</A> and copy the text after &quot;Your API key&quot;.</p>
  <Field label="API key"><Secret name="pixabayKey" set={s.configured.pixabayKey} /></Field></Form><Disconnect name="Pixabay" keys={["pixabayKey"]} on={!!s.configured.pixabayKey} onDone={reload} /></>}</Wrap>;
export const PexelsSettings = () => <Wrap>{(s, reload) => <><Form title="Pexels" on={s.configured.pexelsKey} onSaved={reload}>
  <p className="text-muted">A large library of professional photos, free for business websites. Pexels has paused <A href="https://www.pexels.com/api/">new keys</A> for now. Pixabay does the same job.</p>
  <Field label="API key"><Secret name="pexelsKey" set={s.configured.pexelsKey} /></Field></Form><Disconnect name="Pexels" keys={["pexelsKey"]} on={!!s.configured.pexelsKey} onDone={reload} /></>}</Wrap>;
export const BingSettings = () => <Wrap>{(s, reload) => <><Form title="Bing Webmaster Tools" on={s.configured.bingKey} onSaved={() => { reload(); send("POST", "agents/run", { agent: "bing" }).catch(() => {}); }}>
  <p className="text-muted">Free. It adds your clicks and searches in Bing, websites that link to you, and keyword ideas with real search numbers.</p>
  <ol className="list-decimal space-y-1 pl-5 text-muted"><li>Open <A href="https://www.bing.com/webmasters">Bing Webmaster Tools</A> and sign in with the Google account you use for Search Console.</li><li>Choose Import from Google Search Console and pick your websites.</li><li>Open the settings (the gear at the top), then API access, and generate an API key.</li></ol>
  <Field label="API key"><Secret name="bingKey" set={s.configured.bingKey} /></Field></Form><Disconnect name="Bing Webmaster Tools" keys={["bingKey"]} on={!!s.configured.bingKey} onDone={reload} /></>}</Wrap>;
export const SerpApiSettings = () => <Wrap>{(s, reload) => <><Form title="SerpApi" on={s.configured.serpapiKey} onSaved={reload}>
  <p className="text-muted">Shows RankPilot the top Google results. Each website uses about 70 to 100 searches a month for content gaps, competitors and better pages, so the free 250 are enough for two or three websites. See what was found in <Link className="text-gold" href="/competitors/gaps">Content Gaps</Link>.</p><p className="text-muted">Sign up at <A href="https://serpapi.com/users/sign_up">serpapi.com</A> with the free plan, then copy your key from <A href="https://serpapi.com/manage-api-key">its key page</A>.</p>
  <Field label="API key"><Secret name="serpapiKey" set={s.configured.serpapiKey} /></Field></Form><Disconnect name="SerpApi" keys={["serpapiKey"]} on={!!s.configured.serpapiKey} onDone={reload} /></>}</Wrap>;
interface Ai { id: string; label: string; by: string; keyUrl: string; note: string | null; shares: string | null; connected: boolean; noCredit: boolean; model: string | null; jobs: Record<string, boolean>; limit: number; used: number }
interface Job { id: string; label: string; text: string }
function AiCard({ ai, work, reload }: { ai: Ai; work: Job[]; reload: () => Promise<unknown> }) {
  const path = `ai/providers/${ai.id}`;
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ busy?: string; error?: string; ok?: string }>({});
  const s = useApi<Settings>("settings");
  const claude = ai.id === "claude";
  const models = useApi<string[]>(open && ai.connected && !claude ? `${path}/models` : null, { revalidateOnFocus: false });
  const run = async (busy: string, f: () => Promise<string>) => { setState({ busy }); try { const ok = await f(); await reload(); setState({ ok }); } catch (e) { await reload(); setState({ error: (e as Error).message }); } };
  const test = async () => { const r = await send<{ model: string }>("POST", `${path}/test`); return `Working. Answered with ${r.model}`; };
  const setJobs = (jobs: Record<string, boolean>) => run("jobs", async () => { await send("PUT", path, { jobs }); return "Saved"; });
  const on = work.filter((j) => ai.jobs[j.id]).length, tick = "size-4 shrink-0 accent-gold";
  return <section className={cx("rounded-xl border bg-card p-4", ai.connected ? "border-good/50" : "border-line")}>
    <div className="flex items-start justify-between gap-2"><div><h2 className="font-medium">{ai.label}</h2><p className="text-xs text-faint">{ai.by}{ai.connected && ai.model && ` · ${ai.model}`}</p></div><Badge tone={ai.connected ? ai.noCredit ? "warn" : "good" : "plain"}>{ai.connected ? ai.noCredit ? "No credit" : "Connected" : "Not connected"}</Badge></div>
    {ai.connected && ai.noCredit && <p className="mt-3 text-xs text-muted">It gets no work until {ai.by} has credit for it. RankPilot tries again once a day, or click Test after you added credit.</p>}
    {ai.note && <p className="mt-2 text-xs text-muted">{ai.note}</p>}
    {ai.connected && <><fieldset disabled={!!state.busy} className="mt-4 rounded-lg border border-line"><legend className="sr-only">Work for {ai.label}</legend>
      <label className="flex cursor-pointer items-center gap-3 border-b border-line px-3 py-2.5 font-medium"><input type="checkbox" className={tick} checked={on === work.length} ref={(e) => { if (e) e.indeterminate = on > 0 && on < work.length; }} onChange={(e) => setJobs(Object.fromEntries(work.map((j) => [j.id, e.target.checked])))} />All work<span className="ml-auto text-xs font-normal text-faint">{on} of {work.length}</span></label>
      <div className="grid gap-x-4 px-3 py-1.5 sm:grid-cols-2">{work.map((j) => <label key={j.id} title={j.text} className="flex cursor-pointer items-center gap-3 py-1.5"><input type="checkbox" className={tick} checked={!!ai.jobs[j.id]} onChange={(e) => setJobs({ [j.id]: e.target.checked })} />{j.label}</label>)}</div></fieldset>{!claude && <p className="mt-2 text-xs text-faint">{ai.used.toLocaleString("en-US")} of {ai.limit.toLocaleString("en-US")} tokens used this month</p>}</>}
    {(open || !ai.connected) && <form key={String(ai.connected)} className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget, f = new FormData(form), key = String(f.get("key") ?? "").trim(); run("save", async () => {
      if (claude) await send("PUT", "settings", { ...(key ? { anthropicApiKey: key } : {}), ...(f.get("model") ? { aiModel: f.get("model"), aiMonthlyBudgetUsd: f.get("budget") } : {}) });
      else await send("PUT", path, { ...(key ? { key } : {}), ...(f.get("model") ? { model: f.get("model") } : {}), ...(f.get("limit") ? { limit: Number(f.get("limit")) } : {}) });
      form.reset(); s.mutate(); return key || !ai.connected ? test() : "Saved"; }); }}>
      <Field label="API key" hint={<><A href={ai.keyUrl}>Get a key</A>. {ai.by} bills you for what is used.</>}><input className="input" name="key" type="password" autoComplete="new-password" required={!ai.connected && !ai.shares} placeholder={ai.connected ? "Saved. Enter a new one to replace it" : ai.shares ? "Leave empty to use the GPT key" : ""} /></Field>
      {ai.connected && (claude ? s.data && <><Field label="Model"><select className="input" name="model" defaultValue={s.data.aiModel}>{s.data.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field><Field label="Monthly limit (USD)"><input className="input" name="budget" required inputMode="decimal" defaultValue={s.data.aiMonthlyBudgetUsd} /></Field></> :
        <><Field label="Model" hint={models.error ? <span className="text-bad">{models.error.message}</span> : undefined}><select className="input" name="model" key={models.data?.length} defaultValue={ai.model ?? ""}>{[...new Set([ai.model ?? "", ...(models.data ?? [])])].map((m) => <option key={m} value={m}>{m}</option>)}</select></Field><Field label="Monthly limit (tokens)" hint="No new work starts after this. 1,000 tokens are about 750 words."><input className="input" name="limit" type="number" min={1000} required defaultValue={ai.limit} /></Field></>)}
      <div className="flex flex-wrap gap-2"><Button kind="primary" type="submit" busy={state.busy === "save"}>{ai.connected ? "Save" : "Connect"}</Button>{ai.connected && <Button kind="danger" onClick={() => confirm(`Disconnect ${ai.label}?`) && run("off", async () => { if (claude) await send("PUT", "settings", { anthropicApiKey: "" }); else await send("DELETE", path); setOpen(false); return "Disconnected"; })}>Disconnect</Button>}</div></form>}
    {ai.connected && <div className="mt-3 flex gap-2"><Button busy={state.busy === "test"} onClick={() => run("test", test)}>Test</Button><Button onClick={() => setOpen(!open)}>{open ? "Close" : "Settings"}</Button></div>}
    {state.error && <div className="mt-3"><ErrorNote>{state.error}</ErrorNote></div>}{state.ok && <p role="status" className="mt-3 text-xs text-good">{state.ok}</p>}
  </section>;
}
export function AiModel() {
  const q = useApi<Ai[]>("ai/providers"), work = useApi<Job[]>("ai/jobs").data ?? [];
  return <div className="space-y-6"><div className="max-w-3xl space-y-2 text-muted"><p>Tick the work each AI may do. When several AIs are ticked for the same work, the next one takes over if one cannot answer. For improvements they all give advice, and for code they share the work.</p><p>An AI receives the website data its work needs. With "Fix code and build tools" it also receives source files, so leave that off for any company that should not see your code.</p></div>
    <Loaded q={q}>{(l) => <><WhoDoesWhat ais={l.filter((x) => x.connected)} work={work} /><div className="grid items-start gap-4 md:grid-cols-2 2xl:grid-cols-3">{l.map((x) => <AiCard key={x.id} ai={x} work={work} reload={() => q.mutate()} />)}</div></>}</Loaded></div>;
}
function WhoDoesWhat({ ais, work }: { ais: Ai[]; work: Job[] }) {
  if (!ais.length || !work.length) return null;
  return <Card title="Who does what"><dl className="grid gap-px overflow-hidden rounded-b-xl bg-line sm:grid-cols-2 xl:grid-cols-4">{work.map((j) => { const who = ais.filter((a) => a.jobs[j.id]); return <div key={j.id} className="bg-card px-4 py-3.5"><dt className="font-medium">{j.label}</dt><dd><p className="text-xs text-faint">{j.text}</p><p className={cx("mt-1.5", who.length ? "text-gold" : "text-bad")}>{who.length ? who.map((a) => a.label).join(", ") : "No AI is ticked, so this does not happen"}</p></dd></div>; })}<div aria-hidden className="hidden bg-card sm:block" /></dl></Card>;
}
const Check = ({ name, on, label, hint, value }: { name: string; on: boolean; label: string; hint?: string; value?: string }) => <label className="flex cursor-pointer items-start justify-between gap-6"><span><span className="font-medium">{label}</span>{hint && <span className="mt-0.5 block max-w-2xl text-xs text-muted">{hint}</span>}</span><input type="checkbox" role="switch" name={name} value={value} defaultChecked={on} className="relative mt-0.5 h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full border border-line bg-raised transition-colors before:absolute before:left-0.5 before:top-0.5 before:size-[18px] before:rounded-full before:bg-muted before:transition-transform checked:border-accent checked:bg-accent checked:before:translate-x-5 checked:before:bg-black" /></label>;
const Rows = ({ rows }: { rows: [string, React.ReactNode][] }) => <dl className="divide-y divide-line">{rows.map(([k, v]) => <div key={k} className="flex items-center justify-between gap-4 px-4 py-3"><dt className="text-muted">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl>;
export const Policies = () => <Wrap>{(s, reload) => <div className="grid items-start gap-6 xl:grid-cols-2"><Form title="What the AIs may do by themselves" onSaved={reload} build={(f) => ({ autoPrepare: String(f.has("autoPrepare")), autoPublish: String(f.has("autoPublish")), changesPaused: String(f.has("changesPaused")) })}>
    <Check name="autoPrepare" on={s.autoPrepare} label="Prepare fixes every night" hint="The 3 most serious problems on each website. Better content for pages is started every day too, up to 2 a day." />
    <Check name="autoPublish" on={s.autoPublish} label="Publish safe fixes without asking" hint="Only small text and link fixes, and only after the tests on GitHub pass. If the website then has a problem, RankPilot undoes the change by itself. Everything else waits for your approval." />
    <Check name="changesPaused" on={s.changesPaused} label="Emergency stop: pause all code changes" hint="Nothing new is prepared and nothing can be approved until you turn this off." /></Form>
  <Card title="Rules that are always on"><ul className="list-disc space-y-1.5 p-4 pl-9 text-muted"><li>Large or risky changes, new files, sitemaps, canonical tags and structured data always need your approval.</li><li>A website without tests or build checks on GitHub is never changed without your approval.</li><li>If tests on GitHub fail or are still running, approval is blocked.</li><li>Secrets, login, payment, database, dependency, deployment and AdSense code cannot be changed.</li><li>After a change goes live, RankPilot checks that the pages still open, and you can roll it back.</li></ul></Card></div>}</Wrap>;
export function AgentConfig() {
  const agents = useApi<{ agents: { id: string; name: string; role: string; optional: boolean }[] }>("agents");
  return <Wrap>{(s, reload) => <Loaded q={agents}>{(d) => <Form title="Agents" onSaved={reload} build={(f) => ({ disabledAgents: d.agents.filter((a) => a.optional && !f.has(a.id)).map((a) => a.id).join(",") })}>
    {d.agents.map((a) => a.optional ? <Check key={a.id} name={a.id} on={!s.disabledAgents.includes(a.id)} label={a.name} hint={a.role} /> : <div key={a.id} className="flex items-start gap-3"><Badge tone="good">Always on</Badge><span><span className="font-medium">{a.name}</span><span className="mt-0.5 block text-xs text-muted">{a.role}</span></span></div>)}</Form>}</Loaded>}</Wrap>;
}
function Autostart() {
  const q = useApi<{ possible: boolean; on: boolean }>("autostart"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const set = async (on: boolean) => { setBusy(true); setError(""); try { await q.mutate(send<{ possible: boolean; on: boolean }>("POST", "autostart", { on }), { revalidate: false }); } catch (e) { setError((e as Error).message); } setBusy(false); };
  return <Loaded q={q}>{(s) => <Card title="Start with Windows" action={<Badge tone={s.on ? "good" : "plain"}>{s.on ? "On" : "Off"}</Badge>}><div className="space-y-4 p-4"><p className="text-muted">{s.possible ? "RankPilot starts in the background when you sign in to Windows, so the daily work happens without opening anything. This page opens about a minute later." : "This works on Windows only."}</p>{error && <ErrorNote>{error}</ErrorNote>}{s.possible && <Button kind={s.on ? "normal" : "primary"} busy={busy} onClick={() => set(!s.on)}>{s.on ? "Turn off" : "Turn on"}</Button>}</div></Card>}</Loaded>;
}
export function General() {
  const sys = useApi<{ worker: boolean; nextNightlyRun: number | null; freeBytes: number | null }>("system");
  return <Wrap>{(s, reload) => <div className="grid items-start gap-6 xl:grid-cols-2"><Form title="Daily run" onSaved={() => { reload(); sys.mutate(); }}><Field label="Start time (Pakistan time)" hint="This computer must be on. A missed run starts the next time RankPilot opens."><select className="input" name="nightlyHour" defaultValue={s.nightlyHour}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}</select></Field></Form>
    <Card title="Status"><Loaded q={sys}>{(x) => <Rows rows={[["Background worker", <Badge key="w" tone={x.worker ? "good" : "bad"}>{x.worker ? "Running" : "Not running"}</Badge>], ["Next daily run", when(x.nextNightlyRun)], ["Free space on this computer", x.freeBytes === null ? "-" : `${(x.freeBytes / 1e9).toFixed(1)} GB`]]} />}</Loaded></Card><Autostart /></div>}</Wrap>;
}
export function Users() {
  const q = useApi<{ id: string; email: string; role: string; createdAt: string }[]>("users");
  const auth = useApi<{ loginOff: boolean }>("auth/status");
  const [error, setError] = useState("");
  const act = async (f: () => Promise<unknown>) => { setError(""); try { await f(); await q.mutate(); return true; } catch (e) { setError((e as Error).message); return false; } };
  return <div className="space-y-6">{auth.data?.loginOff && <p className="text-muted">Login is turned off, so everyone on this computer has full access. Accounts are used once you set LOGIN_REQUIRED=true in the .env file and restart.</p>}{error && <ErrorNote>{error}</ErrorNote>}
    <div className="grid items-start gap-6 xl:grid-cols-2"><Card title="Users"><Loaded q={q}>{(l) => !l.length ? <Empty title="No accounts yet" /> : <ul className="divide-y divide-line">{l.map((u) => <li key={u.id} className="flex items-center justify-between gap-3 px-4 py-3"><span>{u.email} <Badge>{u.role === "admin" ? "Administrator" : "View only"}</Badge></span><Button kind="danger" onClick={() => confirm(`Remove ${u.email}?`) && act(() => send("DELETE", `users/${u.id}`))}>Remove</Button></li>)}</ul>}</Loaded></Card>
    <Card title="Add a user"><form className="space-y-4 p-4" onSubmit={async (e) => { e.preventDefault(); const form = e.currentTarget; if (await act(() => send("POST", "users", Object.fromEntries(new FormData(form))))) form.reset(); }}><Field label="Email"><input className="input" name="email" type="email" required autoComplete="off" /></Field><Field label="Password" hint="At least 10 characters"><input className="input" name="password" type="password" minLength={10} required autoComplete="new-password" /></Field><Field label="Access"><select className="input" name="role"><option value="admin">Administrator: full access</option><option value="viewer">View only: cannot change or approve anything</option></select></Field><Button kind="primary" type="submit">Add user</Button></form></Card></div></div>;
}
export function Security() {
  const q = useApi<{ sessions: number; users: number }>("security");
  const auth = useApi<{ loginOff: boolean }>("auth/status");
  const s = useSettings();
  return <div className="space-y-6"><div className="grid items-start gap-6 xl:grid-cols-2">
    <Card title="Access" action={auth.data && !auth.data.loginOff && <Button onClick={async () => { await send("POST", "security/log-out-others"); q.mutate(); }}>Log out everywhere else</Button>}><Loaded q={q}>{(x) => <Rows rows={[["Login", auth.data ? <Badge tone={auth.data.loginOff ? "warn" : "good"}>{auth.data.loginOff ? "Off" : "On"}</Badge> : null], ["Who can connect", "Only this computer"], ["Accounts", x.users], ["Active logins", x.sessions]]} />}</Loaded></Card>
    <Card title="Saved keys (encrypted)"><Loaded q={s}>{(x) => <Rows rows={([["anthropicApiKey", "Claude"], ["aiProviders", "Other AIs"], ["googleClientSecret", "Google"], ["githubToken", "GitHub"], ["dataforseoPassword", "DataForSEO"], ["pagespeedKey", "PageSpeed Insights"], ["serpapiKey", "SerpApi"], ["bingKey", "Bing"], ["pixabayKey", "Pixabay"], ["pexelsKey", "Pexels"]] as const).map(([k, l]) => [l, <Badge key={k} tone={x.configured[k] ? "good" : "plain"}>{x.configured[k] ? "Saved" : "Not set"}</Badge>])} />}</Loaded></Card></div>
    <p className="text-muted">Every change made in RankPilot is recorded in <Link className="text-gold" href="/system/activity">Activity Logs</Link>.</p></div>;
}
export function Backup() {
  const [state, setState] = useState<{ busy?: boolean; error?: string; done?: boolean }>({});
  return <div className="grid items-start gap-6 xl:grid-cols-2"><Card title="Download a backup"><div className="space-y-3 p-4 text-muted"><p>Contains your websites, history, reports, decisions, users and settings. Crawled page details and per-keyword history are left out, because RankPilot collects them again.</p><p>Saved keys stay encrypted inside the file. Restoring them on another computer also needs the <b className="text-text">.env</b> file from this one, so keep a private copy of it.</p><a href="/api/backup" download className="inline-block rounded-lg bg-accent px-3 py-1.5 font-medium text-black">Download backup</a></div></Card>
    <Card title="Restore a backup"><form className="space-y-4 p-4" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget).get("file") as File; if (!confirm("Replace everything in RankPilot with this backup? What is here now is deleted. Your websites are not affected.")) return; setState({ busy: true }); try { const r = await fetch("/api/backup/restore", { method: "POST", headers: { "x-rankpilot": "1", "content-type": "text/plain" }, body: await f.text() }); if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? "The backup could not be restored"); setState({ done: true }); } catch (err) { setState({ error: (err as Error).message }); } }}>
      <p className="text-muted">This replaces all current data. Download a backup of the current data first.</p><input className="input" type="file" name="file" accept=".json" required aria-label="Backup file" />{state.error && <ErrorNote>{state.error}</ErrorNote>}{state.done && <p role="status" className="text-good">Restored. <a className="text-gold" href="/">Open the dashboard</a></p>}<Button kind="danger" type="submit" busy={state.busy}>Restore</Button></form></Card></div>;
}
