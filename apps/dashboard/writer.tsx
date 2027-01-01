"use client";
import { Check, Copy, Download, ExternalLink, Monitor, Smartphone, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { mutate } from "swr";
import { pathOf, send, useApi, useSite, when, type Site } from "@/lib";
import { Badge, Button, Card, cx, Empty, ErrorNote, Field, Loaded, Panel, Tabs } from "@/ui";

type Kind = "pillar" | "article" | "how-to" | "comparison" | "landing" | "improve";
interface Article {
  id: string; websiteId: string; kind: Kind; topic: string; keyword: string | null; url: string | null; stage: string | null; state: string; error: string | null; notes: string | null; ai: string | null; createdAt: string; html: string | null;
  plan: { sections: { heading: string }[]; supporting: string[]; intent: string } | null;
  draft: { title: string; h1: string; description: string; words: number; seo?: Seo; facts: string[]; examples: string[]; images?: { heading: string | null; name: string; alt: string; width: number; height: number; source?: { page: string; by: string; library: string; license: string } }[] } | null;
  checks: { ok: boolean; text: string }[]; website: { name: string; domain: string; repo: string | null };
  change: { id: string; status: string; error: string | null; prUrl: string | null; health: string | null; healthDetail: string | null } | null;
}
interface Seo { keyword: string; secondary: string[]; terms: string[]; fixes: { part: string; old: string; new: string; why: string }[]; before: { ok: boolean; text: string }[]; after: { ok: boolean; text: string }[]; missed?: string[] }
const PART: Record<string, string> = { title: "Title in Google", description: "Description in Google", h1: "Main heading", h2: "Heading", h3: "Small heading", text: "Text" };
/** What changes in the present text of a page, line by line. */
function PageFixes({ seo }: { seo: Seo }) {
  const good = (l: Seo["before"]) => l.filter((c) => c.ok).length;
  return <><section className="space-y-3"><h3 className="font-semibold">Searches this page answers</h3><p><span className="text-muted">Main search: </span><b className="font-semibold">{seo.keyword}</b></p>{seo.secondary.length > 0 && <p className="text-muted">Also: {seo.secondary.join(", ")}</p>}{seo.terms.length > 0 && <details className="text-muted"><summary className="cursor-pointer">{seo.terms.length} expert terms that belong to this subject</summary><p className="mt-1.5">{seo.terms.join(", ")}</p></details>}</section>
    {seo.after.length > 0 && <section><h3 className="mb-2 font-semibold">On-page rules: {good(seo.before)} of {seo.before.length} before, {good(seo.after)} of {seo.after.length} after</h3><ul className="space-y-1.5">{seo.after.map((c, i) => <li key={c.text} className="flex items-start gap-2">{c.ok ? <Check size={16} className="mt-0.5 shrink-0 text-good" aria-label="Passed" /> : <TriangleAlert size={16} className="mt-0.5 shrink-0 text-warn" aria-label="Look at this" />}<span className="text-muted">{c.text}{c.ok && seo.before[i] && !seo.before[i].ok && <span className="ml-2 text-xs text-good">Fixed</span>}</span></li>)}</ul></section>}
    {seo.fixes.length > 0 && <section><h3 className="mb-1 font-semibold">Rewritten texts ({seo.fixes.length - (seo.missed?.length ?? 0)})</h3><ul className="divide-y divide-line">{seo.fixes.map((f) => <li key={f.old} className="space-y-1.5 py-3"><p className="text-xs text-faint">{PART[f.part] ?? f.part}{f.why && `: ${f.why}`}</p><p className="text-muted line-through decoration-bad/60 [overflow-wrap:anywhere]">{f.old}</p>{seo.missed?.includes(f.old) ? <p className="text-warn">Stays as it is, because this text was not found in the code of the website.</p> : <p className="[overflow-wrap:anywhere]">{f.new}</p>}</li>)}</ul></section>}</>;
}
export interface GapTopic { topic: string; keyword?: string; kind?: Kind; page?: string | null; points?: string[] }
const KINDS: [Kind, string][] = [["article", "Article"], ["pillar", "Pillar page (big main guide)"], ["how-to", "How-to guide"], ["comparison", "Comparison"], ["landing", "Service or product page"]];
const STATES: Record<string, [string, "plain" | "good" | "warn" | "bad"]> = { writing: ["Writing", "warn"], preparing: ["Fitting into your code", "warn"], waiting: ["Waiting for you", "warn"], ready: ["Draft ready", "good"], published: ["Published", "good"], rejected: ["Rejected", "plain"], failed: ["Not finished", "bad"] };
const name = (a: Article) => (a.kind === "improve" ? a.topic : a.draft?.h1 || a.draft?.title || a.topic);
const refresh = () => mutate((k) => typeof k === "string" && /articles|changes|websites/.test(k));

export function WriteButton({ site, gap }: { site: string; gap: GapTopic }) {
  const router = useRouter(), { withSite } = useSite();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  return <div className="space-y-2"><Button busy={busy} onClick={async () => { setBusy(true); setError(""); try { await send("POST", "articles", { site, ...gap }); router.push(withSite("/content/writer")); } catch (e) { setError((e as Error).message); setBusy(false); } }}>{gap.kind === "improve" ? "Write the missing parts" : "Write this page"}</Button>{error && <ErrorNote>{error}</ErrorNote>}</div>;
}

function CopyButton({ label, text, html }: { label: string; text: string; html?: string }) {
  const [done, setDone] = useState("");
  return <Button type="button" onClick={async () => { try { if (html) await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]); else await navigator.clipboard.writeText(text); setDone("Copied"); } catch { setDone("Could not copy"); } setTimeout(() => setDone(""), 2000); }}><Copy size={14} />{done || label}</Button>;
}

const uri = (id: string, name: string) => `/api/articles/${id}/images/${name}`;
/** Most website editors do not accept SVG files, so photos are saved as JPG and drawings as PNG. */
async function savePng(id: string, i: { name: string; width: number; height: number }) {
  const img = new Image(); img.src = uri(id, i.name); await img.decode();
  const c = document.createElement("canvas"), k = i.width < 1000 ? 2 : 1; c.width = i.width * k; c.height = i.height * k; c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  const photo = /-(photo|cover)-/.test(i.name), a = document.createElement("a"); a.href = c.toDataURL(photo ? "image/jpeg" : "image/png", 0.88); a.download = i.name.replace(/(svg|webp)$/, photo ? "jpg" : "png"); a.click();
}

function SitePreview({ a }: { a: Article }) {
  const q = useApi<{ html: string; basedOn: string }>(`articles/${a.id}/preview?v=${a.draft!.images?.[0]?.name ?? 0}`, { revalidateOnFocus: false }), [phone, setPhone] = useState(false);
  const pick = (on: boolean) => cx("grid size-9 place-items-center rounded-lg", on ? "bg-raised text-text" : "text-muted hover:text-text");
  if (q.error) return <ErrorNote>{q.error.message}</ErrorNote>;
  if (!q.data) return <p role="status" className="py-16 text-center text-muted">Opening your website&apos;s design...</p>;
  return <div className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-faint">{a.kind === "improve" ? "Your live page with the changes, marked with a dashed line. The exact position of new parts can differ a little." : `Your website's live design, taken from ${q.data.basedOn}. Menus and buttons do not work in this preview.`}</p><div className="flex gap-1"><button type="button" aria-label="Computer" aria-pressed={!phone} onClick={() => setPhone(false)} className={pick(!phone)}><Monitor size={17} /></button><button type="button" aria-label="Phone" aria-pressed={phone} onClick={() => setPhone(true)} className={pick(phone)}><Smartphone size={17} /></button></div></div>
    {/* No scripts can run in here: the sandbox is closed. */}<iframe title="Preview on your website" sandbox="" srcDoc={q.data.html} className={cx("mx-auto block h-[75vh] w-full rounded-lg border border-line bg-white", phone && "max-w-[390px]")} /></div>;
}

function Reader({ a, onClose }: { a: Article; onClose: () => void }) {
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [notes, setNotes] = useState(""), [tab, setTab] = useState<"site" | "text">("site");
  const act = async (what: string, path: string, body?: unknown, ask?: string) => { if (ask && !confirm(ask)) return; setBusy(what); setError(""); try { await send("POST", path, body); await refresh(); if (what !== "prepare") onClose(); } catch (e) { setError((e as Error).message); } setBusy(""); };
  const d = a.draft!, open = ["ready", "waiting"].includes(a.state), improve = a.kind === "improve", shown = (d.images ?? []).reduce((h, i) => h.replace(`src="/article-images/${i.name}"`, `src="${uri(a.id, i.name)}"`), a.html!), page = `<h1>${(d.h1 || d.title).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</h1>\n${a.html}`;
  return <Panel title={improve ? "Improved page" : "Read the page"} onClose={onClose} reading><div className="space-y-6 p-5">
    <Tabs value={tab} onChange={setTab} items={[["site", "On your website"], ["text", "Text and checks"]]} />
    {tab === "site" ? <SitePreview a={a} /> : <>
    {!improve && <div className="rounded-lg border border-line p-4"><p className="mb-2 text-xs text-faint">How it can look in Google</p><p className="text-xs text-muted [overflow-wrap:anywhere]">{a.url}</p><p className="text-lg text-gold">{d.title}</p><p className="text-muted">{d.description}</p></div>}
    {improve && a.url && <p className="text-muted">Changes for <a className="text-gold" href={a.url} target="_blank" rel="noreferrer">{pathOf(a.url) || "/"}</a>. {d.seo ? "Everything that is not listed here stays as it is." : "These parts are added, and the page itself stays as it is."}</p>}
    {d.seo && <PageFixes seo={d.seo} />}
    {d.facts.length > 0 && <section><h3 className="mb-2 flex items-center gap-2 font-semibold"><TriangleAlert size={16} className="text-warn" />Please confirm these facts</h3><ul className="list-disc space-y-1 pl-5 text-muted">{d.facts.map((f) => <li key={f}>{f}</li>)}</ul></section>}
    {d.examples.length > 0 && <section><h3 className="mb-2 font-semibold">Make it stronger with your own experience</h3><ul className="list-disc space-y-1 pl-5 text-muted">{d.examples.map((f) => <li key={f}>{f}</li>)}</ul></section>}
    <section><h3 className="mb-2 font-semibold">Checks</h3><ul className="space-y-1.5">{a.checks.map((c) => <li key={c.text} className="flex items-start gap-2">{c.ok ? <Check size={16} className="mt-0.5 shrink-0 text-good" aria-label="Passed" /> : <TriangleAlert size={16} className="mt-0.5 shrink-0 text-warn" aria-label="Look at this" />}<span className="text-muted [overflow-wrap:anywhere]">{c.text}</span></li>)}</ul></section>
    {d.images?.some((i) => i.source) && <p className="text-xs text-faint">Photos, free for business use: {d.images.filter((i) => i.source).map((i, n) => <span key={i.name}>{n > 0 && ", "}<a className="text-gold" href={i.source!.page} target="_blank" rel="noreferrer">{i.source!.by}</a> ({i.source!.library}, {i.source!.license})</span>)}</p>}
    {a.html && <article className="border-t border-line pt-6">{improve && <h3 className="mb-4 font-semibold">New sections</h3>}{!improve && <h1 className="mb-4 text-2xl font-semibold">{d.h1 || d.title}</h1>}{/* The API keeps only simple formatting tags, so this cannot run code. */}<div className="article" dangerouslySetInnerHTML={{ __html: shown }} /></article>}</>}
    <div className="space-y-4 border-t border-line pt-5">
      {error && <ErrorNote>{error}</ErrorNote>}
      {a.change?.status === "failed" && <ErrorNote>The page could not be added to your website&apos;s code: {a.change.error} Try again, or copy the page and add it yourself.</ErrorNote>}
      {a.state === "waiting" && <div className="flex flex-wrap gap-2"><Button kind="primary" busy={busy === "approve"} onClick={() => act("approve", `changes/${a.change!.id}/approve`, undefined, `Publish "${name(a)}" on ${a.website.name}? This merges it into the website's code.`)}>Approve and publish</Button>{a.change?.prUrl && <a className="inline-flex items-center gap-1 px-2 text-gold" href={a.change.prUrl} target="_blank" rel="noreferrer">See the code<ExternalLink size={13} /></a>}</div>}
      {a.state === "ready" && <div className="flex flex-wrap gap-2">{a.website.repo && <Button kind="primary" busy={busy === "prepare"} onClick={() => act("prepare", `articles/${a.id}/prepare`)}>{a.change ? "Try again" : "Prepare for publishing"}</Button>}<CopyButton label="Copy page" text={page} html={improve ? a.html! : page} /><CopyButton label="Copy HTML" text={a.html!} />{!!d.images?.length && <Button type="button" onClick={async () => { for (const i of d.images!) { await savePng(a.id, i); await new Promise((r) => setTimeout(r, 300)); } }}><Download size={14} />Save images</Button>}{!a.website.repo && <Button busy={busy === "published"} onClick={() => act("published", `articles/${a.id}/published`)}>I published it</Button>}</div>}
      {a.state === "ready" && !a.website.repo && <p className="text-xs text-faint">This website has no GitHub repository, so paste the page into WordPress, Shopify, Wix or your own editor. Copy page keeps the headings and lists. Save the images and upload them in your editor. Use {pathOf(a.url ?? "/")} as its address.</p>}
      {open && <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); act("rewrite", `articles/${a.id}/rewrite`, { notes }); }}><Field label="Want something different?"><textarea className="input min-h-24" value={notes} onChange={(e) => setNotes(e.target.value)} required maxLength={2000} placeholder="Make it shorter, and mention that our tool is free without an account" /></Field><div className="flex flex-wrap gap-2"><Button type="submit" busy={busy === "rewrite"}>Write again</Button>{(!improve || !!a.html) && <Button type="button" busy={busy === "images"} onClick={() => act("images", `articles/${a.id}/images`, {})}>{d.images?.length ? "Find other photos" : "Add photos"}</Button>}{(!improve || !!a.html) && <Button type="button" busy={busy === "graphics"} onClick={() => act("graphics", `articles/${a.id}/images`, { infographics: true })}>Photos and infographics</Button>}<Button type="button" kind="danger" busy={busy === "reject"} onClick={() => act("reject", `articles/${a.id}/reject`, undefined, `Reject "${name(a)}"? Nothing changes on the website.`)}>Reject</Button></div></form>}
    </div></div></Panel>;
}

function Row({ a, onRead }: { a: Article; onRead: () => void }) {
  const [error, setError] = useState(""), [label, tone] = STATES[a.state] ?? [a.state, "plain" as const];
  const post = async (path: string, body?: unknown) => { setError(""); try { await send("POST", path, body); await refresh(); } catch (e) { setError((e as Error).message); } };
  return <Card><div className="space-y-3 p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 className="font-semibold">{name(a)}</h2><p className="mt-0.5 text-xs text-faint [overflow-wrap:anywhere]">{a.kind === "improve" ? "Improve a page" : KINDS.find((k) => k[0] === a.kind)?.[1].replace(/ \(.*/, "")} · {a.website.name}{a.url && ` · ${pathOf(a.url)}`}{a.draft && ` · ${a.draft.words.toLocaleString("en-US")} words`}{a.ai && ` · ${a.ai}`} · {when(a.createdAt)}</p></div><Badge tone={tone}>{label}</Badge></div>
    {a.state === "writing" && <p role="status" className="text-muted">{a.stage ?? "Waiting to start"}. This takes a few minutes, and you can leave this page.</p>}
    {a.state === "preparing" && <p role="status" className="text-muted">The page is written. RankPilot is now fitting it into your website&apos;s code.</p>}
    {["writing", "failed"].includes(a.state) && a.plan && <details open={a.state === "writing"} className="text-muted"><summary className="cursor-pointer">Plan</summary><ol className="mt-2 list-decimal space-y-1 pl-5">{a.plan.sections.map((s) => <li key={s.heading}>{s.heading}</li>)}</ol></details>}
    {a.state === "failed" && <ErrorNote>{a.error}</ErrorNote>}{a.state === "ready" && a.change?.status === "failed" && <ErrorNote>The draft is finished, but it could not be added to your code: {a.change.error}</ErrorNote>}{error && <ErrorNote>{error}</ErrorNote>}
    {a.state === "published" && a.change && <p className="text-muted">{a.change.health === "problem" ? a.change.healthDetail : a.change.health === "ok" ? "Checked after publishing: the page opens normally." : "RankPilot checks the page about 5 minutes after approval."}</p>}
    {!!a.plan?.supporting.length && a.kind === "pillar" && a.draft && <details className="text-muted"><summary className="cursor-pointer">Supporting articles for this pillar ({a.plan.supporting.length})</summary><ul className="mt-3 space-y-3">{a.plan.supporting.map((t) => <li key={t} className="flex flex-wrap items-center justify-between gap-2"><span>{t}</span><Button onClick={() => post("articles", { site: a.websiteId, topic: t })}>Write this page</Button></li>)}</ul></details>}
    <div className="flex flex-wrap gap-2">{a.draft && a.state !== "writing" && <Button kind={["ready", "waiting"].includes(a.state) ? "primary" : "normal"} onClick={onRead}>{a.state === "waiting" ? "Read and approve" : "Read"}</Button>}{["failed", "rejected"].includes(a.state) && <Button onClick={() => post(`articles/${a.id}/rewrite`, {})}>{a.state === "failed" ? "Try again" : "Write again"}</Button>}{a.state === "failed" && <Button onClick={() => post(`articles/${a.id}/reject`)}>Remove</Button>}</div>
  </div></Card>;
}

export function Writer() {
  const { site, withSite } = useSite(), sites = useApi<Site[]>("websites");
  const q = useApi<Article[]>(withSite("articles"), { refreshInterval: 4000 });
  const [topic, setTopic] = useState(""), [kind, setKind] = useState<Kind>("article"), [read, setRead] = useState(useSearchParams().get("read") ?? ""), [busy, setBusy] = useState(""), [error, setError] = useState("");
  const w = sites.data?.find((x) => x.id === site) ?? (sites.data?.length === 1 ? sites.data[0] : null);
  const start = async (t: string) => { setBusy(t ? "topic" : "gap"); setError(""); try { await send("POST", "articles", { site: w!.id, ...(t ? { topic: t, kind } : {}) }); setTopic(""); await refresh(); } catch (e) { setError((e as Error).message); } setBusy(""); };
  return <div className="space-y-6"><p className="max-w-3xl text-muted">Writes new pages and the missing parts of existing ones. Nothing goes live until you approve it, and at most 2 new pages a week can go live on each website.</p>
    <Loaded q={sites}>{() => w ? <Card><form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); start(topic.trim()); }}>
      <div className="min-w-60 flex-[2]"><Field label="Topic"><input className="input" value={topic} onChange={(e) => setTopic(e.target.value)} required maxLength={200} placeholder="What the page should be about" /></Field></div>
      <div className="min-w-48 flex-1"><Field label="Type of page"><select className="input" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field></div>
      <Button kind="primary" type="submit" busy={busy === "topic"}>Write page</Button><Button type="button" busy={busy === "gap"} onClick={() => start("")}>Use the best content gap</Button>
      <p className="w-full text-xs text-faint">RankPilot also writes one draft a week by itself from your <Link className="text-gold" href={withSite("/competitors/gaps")}>content gaps</Link>. It waits while an earlier draft is not decided.</p>
      {error && <div className="w-full"><ErrorNote>{error}</ErrorNote></div>}</form></Card> : <Card><Empty title="Choose one website first">Use the website switcher at the top of the menu to write a page.</Empty></Card>}</Loaded>
    <Loaded q={q}>{(list) => { const a = list.find((x) => !!read && (x.id === read || x.change?.id === read)); return <>{!list.length && <Card><Empty title="No pages yet">Enter a topic, or let RankPilot choose the best content gap.</Empty></Card>}{list.map((x) => <Row key={x.id} a={x} onRead={() => setRead(x.id)} />)}{a?.draft && <Reader key={a.id} a={a} onClose={() => setRead("")} />}</>; }}</Loaded>
  </div>;
}
