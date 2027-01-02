"use client";
import { ExternalLink, Lock, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { BranchPicker } from "@/branches";
import { send, useApi, useSite, when, type Site } from "@/lib";
import { BingSettings, DataForSeo, GitHub, Google, PageSpeedSettings, PexelsSettings, PixabaySettings, RepoForm, SerpApiSettings } from "@/settings";
import { ToolLogo } from "@/tool-logos";
import { Badge, Button, cx, ErrorNote, Field, Loaded, Panel } from "@/ui";

interface Settings { configured: Record<string, boolean>; googleConnections: { id: string; email: string; lastError: string | null }[] }
type GoogleField = "gscProperty" | "ga4Property" | "adsenseAccount";
interface Tool {
  id: string; name: string; by: string; gives: string; paid?: boolean; settings: () => React.ReactNode;
  google?: { field: GoogleField; list: "gsc" | "ga4" | "adsense"; label: string; none: React.ReactNode };
  keys?: { name: string; label: string; secret?: boolean }[]; hint?: React.ReactNode; after?: () => void;
}
const A = ({ href, children }: { href: string; children: React.ReactNode }) => <a className="text-gold" href={href} target="_blank" rel="noreferrer">{children}</a>;

const TOOLS: Tool[] = [
  { id: "search-console", name: "Search Console", by: "Google", gives: "Clicks, impressions, keywords and positions on Google.", settings: () => <Google field="gscProperty" />, google: { field: "gscProperty", list: "gsc", label: "Property", none: <>Add your website in <A href="https://search.google.com/search-console">Search Console</A> with this Google account first.</> } },
  { id: "analytics", name: "Google Analytics", by: "Google", gives: "Visitors, and what they do on your website.", settings: () => <Google field="ga4Property" />, google: { field: "ga4Property", list: "ga4", label: "Property", none: <>Not in the list? Create one in <A href="https://analytics.google.com/analytics/web/">Google Analytics</A> and add its tag to your website.</> } },
  { id: "pagespeed", name: "PageSpeed Insights", by: "Google", gives: "How fast your pages are, and what slows them down.", settings: () => <PageSpeedSettings />, keys: [{ name: "pagespeedKey", label: "API key", secret: true }], hint: <><A href="https://developers.google.com/speed/docs/insights/v5/get-started#APIKey">Get a key</A>. It is free.</>, after: () => { send("POST", "agents/run", { agent: "speed" }).catch(() => {}); } },
  { id: "github", name: "GitHub", by: "GitHub", gives: "Lets your AIs prepare fixes for your website's code.", settings: () => <GitHub /> },
  { id: "adsense", name: "Google AdSense", by: "Google", gives: "Your income from ads.", settings: () => <Google field="adsenseAccount" />, google: { field: "adsenseAccount", list: "adsense", label: "Account", none: <>This Google account has no AdSense account.</> } },
  { id: "serpapi", name: "SerpApi", by: "SerpApi", gives: "Who ranks at the top of Google, so your AIs can find content gaps.", settings: () => <SerpApiSettings />, keys: [{ name: "serpapiKey", label: "API key", secret: true }], hint: <><A href="https://serpapi.com/manage-api-key">Get a key</A>. The free plan gives 250 searches a month.</>, after: () => { send("POST", "agents/run", { agent: "gaps" }).catch(() => {}); } },
  { id: "pixabay", name: "Pixabay", by: "Pixabay", gives: "Relevant, professional photos for your new pages.", settings: () => <PixabaySettings />, keys: [{ name: "pixabayKey", label: "API key", secret: true }], hint: <>Free. Log in to Pixabay, open <A href="https://pixabay.com/api/docs/">its API page</A> and copy the text after &quot;Your API key&quot;.</> },
  { id: "pexels", name: "Pexels", by: "Pexels", gives: "Another photo library for your new pages. Not needed with Pixabay.", settings: () => <PexelsSettings />, keys: [{ name: "pexelsKey", label: "API key", secret: true }], hint: <>Free, but Pexels has paused <A href="https://www.pexels.com/api/">new keys</A> for now.</> },
  { id: "bing", name: "Bing Webmaster Tools", by: "Microsoft", gives: "Your searches in Bing, websites that link to you, and keyword ideas with real numbers.", settings: () => <BingSettings />, keys: [{ name: "bingKey", label: "API key", secret: true }], hint: <>Free. In <A href="https://www.bing.com/webmasters">Bing Webmaster Tools</A> import your websites from Search Console, then open Settings and API access.</>, after: () => { send("POST", "agents/run", { agent: "bing" }).catch(() => {}); } },
  { id: "dataforseo", paid: true, name: "DataForSEO", by: "DataForSEO", gives: "Keyword research, competitors and backlinks.", settings: () => <DataForSeo />, keys: [{ name: "dataforseoLogin", label: "API login" }, { name: "dataforseoPassword", label: "API password", secret: true }], hint: <><A href="https://app.dataforseo.com/api-access">Get the login and password</A>. DataForSEO bills you for each lookup.</> },
];

const GOLD = "inline-flex items-center gap-2 rounded-lg border border-accent bg-accent px-3 py-1.5 font-medium text-black transition-colors hover:bg-[#e2c04e]";
/** The bottom row of a card. It stays at the bottom, so buttons line up across cards. */
const Actions = ({ children }: { children: React.ReactNode }) => <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line px-5 py-3.5">{children}</div>;
const Body = ({ children }: { children: React.ReactNode }) => <div className="space-y-3 px-5 pb-5">{children}</div>;
const NoSite = () => <Body><p className="text-muted"><Link href="/websites?add=1" className="text-gold">Add a website</Link> first.</p></Body>;

/** Chooses which Google property belongs to which website. */
function PropertyForm({ tool, sites, settings, busy, save }: { tool: Tool; sites: Site[]; settings: Settings; busy: boolean; save: (site: string, body: Record<string, string>) => void }) {
  const g = tool.google!, { withSite } = useSite();
  const [siteId, setSite] = useState(sites[0]?.id ?? "");
  const site = sites.find((s) => s.id === siteId) ?? sites[0], account = site?.googleConnectionId ?? settings.googleConnections[0]?.id;
  const q = useApi<Record<"gsc" | "ga4" | "adsense", { items: { id: string; name: string }[]; error: string | null }>>(account ? `google/${account}/properties` : null, { revalidateOnFocus: false });
  const list = q.data?.[g.list], error = list?.error ?? q.error?.message;
  if (!settings.googleConnections.length) return <><Body><p className="text-muted">Sign in to Google once. It works for Search Console, Analytics and AdSense together.</p></Body><Actions>{settings.configured.googleClientId && settings.configured.googleClientSecret ? <a href="/api/google/start" className={GOLD}>Connect Google</a> : <Link href={withSite(`/system/seo-tools?tool=${tool.id}`)} className={GOLD}>Set up Google</Link>}</Actions></>;
  if (!site) return <NoSite />;
  const again = <Button busy={q.isValidating} onClick={() => q.mutate()}>{!q.isValidating && <RefreshCw size={14} />}Check again</Button>;
  if (list?.error && /has not been used|disabled/i.test(list.error)) return <><Body><p className="text-muted">{tool.name} is turned off in your Google project. Turn it on, wait a few minutes, then check again.</p></Body><Actions><a href={list.error.match(/https:\/\/console\S+/)?.[0] ?? "https://console.cloud.google.com/apis/library"} target="_blank" rel="noreferrer" className={GOLD}>Turn it on<ExternalLink size={14} /></a>{again}</Actions></>;
  if (error) return <><Body><ErrorNote>{error}</ErrorNote></Body><Actions>{again}</Actions></>;
  if (list && !list.items.length) return <><Body><p className="text-muted">{g.none}</p></Body><Actions>{again}</Actions></>;
  return <form className="flex flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get("property") ?? ""); if (v) save(site.id, { googleConnectionId: account!, [g.field]: v }); }}>
    <Body>{sites.length > 1 && <Field label="Website"><select className="input" value={site.id} onChange={(e) => setSite(e.target.value)}>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
      <Field label={sites.length > 1 ? g.label : `${g.label} for ${site.name}`} hint={g.none}><select className="input" name="property" required disabled={!list} key={`${site.id}${list?.items.length}`} defaultValue={site[g.field] ?? ""}><option value="">{list ? `Choose your ${g.label.toLowerCase()}` : "Loading..."}</option>{list?.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field></Body>
    <Actions><Button kind="primary" type="submit" busy={busy} disabled={!list}>Connect</Button></Actions>
  </form>;
}

interface Note { busy?: string; error?: string; ok?: string }
const fieldOf = (t: Tool) => t.google?.field ?? (t.id === "github" ? ("repo" as const) : null);
const isOn = (t: Tool, settings: Settings, sites: Site[]) => { const f = fieldOf(t); return f ? sites.some((s) => s[f]) : t.keys!.every((k) => settings.configured[k.name]); };

function ToolCard({ tool: t, on, settings, sites, reload, openSettings, note, setNote }: { tool: Tool; on: boolean; settings: Settings; sites: Site[]; reload: () => Promise<unknown>; openSettings: () => void; note: Note; setNote: (n: Note) => void }) {
  const field = fieldOf(t), linked = field ? sites.filter((s) => s[field]) : [];
  const signIn = t.google && on && settings.googleConnections.find((c) => c.lastError && linked.some((s) => s.googleConnectionId === c.id));
  const run = async (busy: string, f: () => Promise<string>) => { setNote({ busy }); try { const ok = await f(); await reload(); setNote({ ok }); } catch (e) { await reload(); setNote({ error: (e as Error).message }); } };
  const test = async () => (await send<{ message: string }>("POST", `tools/${t.id}/test`)).message;
  const one = linked.length === 1 ? linked[0] : null;
  const rows: [string, React.ReactNode][] = !field ? [["Used for", "All websites"]] : !one ? [["Websites", `${linked.length} of ${sites.length}`]] : [["Website", one.name],
    [t.google?.label ?? "Repository", String(one[field]).replace(/^https:\/\/|^sc-domain:|\/$/g, "")],
    ...(t.id === "search-console" && one.googleChecked ? [["Last checked", when(one.googleChecked)] as [string, string]] : [])];
  return <section className="flex min-w-0 flex-col rounded-xl border border-line bg-card">
    <header className="flex items-start gap-3.5 p-5 pb-4"><ToolLogo id={t.id} />
      <div className="min-w-0 flex-1"><h3 className="font-semibold">{t.name}</h3><p className="mt-0.5 text-muted">{t.gives}</p></div>
      {signIn ? <Badge tone="warn">Sign in again</Badge> : on ? <Badge tone="good"><span className="size-1.5 rounded-full bg-good" />Connected</Badge> : <Badge>{t.paid ? "Paid" : "Free"}</Badge>}</header>
    {on ? <><dl className="mx-5 mb-5 divide-y divide-line rounded-lg border border-line">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 px-3.5 py-2"><dt className="shrink-0 text-muted">{k}</dt><dd className="min-w-0 text-right [overflow-wrap:anywhere]">{v}</dd></div>)}</dl>
        {t.id === "github" && one && <div className="px-5 pb-5"><BranchPicker site={one} onSaved={reload} /></div>}
        <Actions><Button busy={note.busy === "test"} onClick={() => run("test", test)}>Test connection</Button><Button onClick={openSettings}>Settings</Button></Actions></>
      : t.google ? <PropertyForm tool={t} sites={sites} settings={settings} busy={note.busy === "save"} save={(id, body) => run("save", async () => { await send("PATCH", `websites/${id}`, body); await send("POST", "agents/run", { site: id, agent: { gscProperty: "search", ga4Property: "analytics", adsenseAccount: "revenue" }[t.google!.field] }).catch(() => {}); return "Connected. The first data is being downloaded"; })} />
      : t.id === "github" ? (sites.length ? <RepoForm className="px-5 pb-5" sites={sites} reload={reload} /> : <NoSite />)
      : <form className="flex flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run("save", async () => { await send("PUT", "settings", Object.fromEntries(t.keys!.map((k) => [k.name, String(f.get(k.name) ?? "").trim()]))); let ok; try { ok = await test(); } catch (err) { await send("PUT", "settings", Object.fromEntries(t.keys!.map((k) => [k.name, ""]))); throw new Error(`Not saved. ${(err as Error).message}`); } t.after?.(); return ok; }); }}>
        <Body><div className={cx("grid gap-3", t.keys!.length > 1 && "sm:grid-cols-2")}>{t.keys!.map((k) => <Field key={k.name} label={k.label}><input className="input" name={k.name} type={k.secret ? "password" : "text"} autoComplete="off" required /></Field>)}</div><p className="text-xs text-muted">{t.hint}</p></Body>
        <Actions><Button kind="primary" type="submit" busy={note.busy === "save"}>Connect</Button></Actions></form>}
    {note.error && <div className="px-5 pb-4"><ErrorNote>{note.error}</ErrorNote></div>}{note.ok && <p role="status" className="px-5 pb-4 text-good">{note.ok}</p>}
  </section>;
}

/** Every outside tool in one place. The address holds the open settings, so other pages can link straight to them. */
export function SeoTools() {
  const settings = useApi<Settings>("settings"), all = useApi<Site[]>("websites"), { site, withSite } = useSite();
  const router = useRouter(), tool = useSearchParams().get("tool"), open = TOOLS.find((t) => t.id === tool);
  // Kept here, because a card moves to the other group once it is connected.
  const [notes, setNotes] = useState<Record<string, Note>>({});
  const show = (id?: string) => router.replace(withSite(id ? `/system/seo-tools?tool=${id}` : "/system/seo-tools"), { scroll: false });
  const reload = () => Promise.all([settings.mutate(), all.mutate()]);
  return <>
    <Loaded q={settings}>{(s) => <Loaded q={all}>{(l) => {
      const chosen = l.filter((x) => x.id === site), sites = chosen.length ? chosen : l;
      const on = TOOLS.filter((t) => isOn(t, s, sites)), off = TOOLS.filter((t) => !on.includes(t));
      const group = (title: string, tools: Tool[]) => tools.length > 0 && <section aria-label={title}><h2 className="mb-3 flex items-center gap-2 font-semibold">{title}<span className="rounded-full bg-raised px-2 text-xs font-medium leading-5 text-muted">{tools.length}</span></h2>
        <div className="grid gap-4 xl:grid-cols-2">{tools.map((t) => <ToolCard key={t.id} tool={t} on={on.includes(t)} settings={s} sites={sites} reload={reload} openSettings={() => show(t.id)} note={notes[t.id] ?? {}} setNote={(n) => setNotes((x) => ({ ...x, [t.id]: n }))} />)}</div></section>;
      return <div className="space-y-8">
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl border border-line bg-card px-5 py-4">
          <div className="min-w-48 flex-1"><p><b className="font-semibold">{on.length} of {TOOLS.length}</b> <span className="text-muted">tools connected{chosen.length ? ` for ${chosen[0].name}` : ""}</span></p>
            <div aria-hidden className="mt-2.5 flex max-w-md gap-1.5">{TOOLS.map((t, i) => <span key={t.id} className={cx("h-1.5 flex-1 rounded-full", i < on.length ? "bg-good" : "bg-raised")} />)}</div></div>
          <p className="flex items-center gap-2 text-xs text-muted"><Lock size={14} className="shrink-0" />Keys and sign-ins are encrypted on this computer</p>
        </div>
        {group("Connected", on)}{group("Available", off)}
        <p className="text-muted">Looking for Gemini or DeepSeek? Your AIs are in <Link href={withSite("/system/ai-model")} className="text-gold">AI Model Settings</Link>.</p>
      </div>;
    }}</Loaded>}</Loaded>
    {open && <Panel key={open.id} title={open.name} onClose={() => { show(); reload(); }}><div className="p-5">{open.settings()}</div></Panel>}
  </>;
}
