"use client";
import { ChevronDown, FileText, Hammer, Info, TriangleAlert, Undo2, Wrench } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { mutate } from "swr";
import { Checks, Diff, type Change } from "@/changes";
import { pathOf, send, useApi, useSite, when } from "@/lib";
import { Badge, Button, Card, cx, Empty, ErrorNote, Loaded, PageHeader } from "@/ui";

type Show = "waiting" | "approved" | "rejected" | "all";
const FILTERS: [Show, string, string[], string, string][] = [
  ["waiting", "Waiting for you", ["pending"], "You are all caught up", "New fixes and pages appear here when they need your decision."],
  ["approved", "Approved", ["merged"], "Nothing approved yet", "Changes you approve are listed here, and you can undo them."],
  ["rejected", "Rejected", ["rejected"], "Nothing rejected", "Changes you reject are listed here. They never reach your website."],
  ["all", "All", ["pending", "merged", "rejected"], "No changes yet", "RankPilot prepares fixes and pages, and you decide here."],
];
const KIND = { fix: [Wrench, "Fix"], article: [FileText, "Page"], tool: [Hammer, "New tool"], rollback: [Undo2, "Undo"] } as const;
const kindOf = (c: Change) => KIND[c.kind as keyof typeof KIND] ?? KIND.fix;
const oldBranch = (c: Change) => c.kind !== "rollback" && !!c.baseBranch && !!c.website.branch && c.baseBranch !== c.website.branch;
type Act = (c: Change, what: "approve" | "reject" | "rollback", ask: string) => void;
interface RowProps { c: Change; act: Act; busy: string; withSite: (p: string) => string }

function Title({ c, small }: { c: Change; small?: boolean }) {
  const [Icon, label] = kindOf(c);
  return <div className="flex min-w-0 items-start gap-3"><span className={cx("grid shrink-0 place-items-center rounded-lg bg-raised text-muted", small ? "size-8" : "size-10")}><Icon size={small ? 15 : 18} /></span>
    <div className="min-w-0"><h2 className={cx("[overflow-wrap:anywhere]", small ? "font-medium" : "font-semibold")}>{c.title}</h2><p className="mt-0.5 text-xs text-faint [overflow-wrap:anywhere]">{label} · {c.website.name}{c.url && ` · ${pathOf(c.url)}`}{c.ai && ` · ${c.ai}`} · {when(c.createdAt)}</p></div></div>;
}
const Details = ({ c }: { c: Change }) => <div className="space-y-3">
  <details className="text-muted"><summary className="cursor-pointer">Why this change</summary><p className="mt-2 whitespace-pre-line text-xs [overflow-wrap:anywhere]">{c.reason}</p></details>
  {c.edits.length > 0 && <Diff id={c.id} edits={c.edits} />}
</div>;

function Waiting({ c, act, busy, withSite }: RowProps) {
  const old = oldBranch(c);
  return <Card><div className="space-y-4 p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><Title c={c} /><Badge tone={c.risk === "high" ? "bad" : c.risk === "medium" ? "warn" : "plain"}>{c.risk[0].toUpperCase() + c.risk.slice(1)} risk</Badge></div>
    {c.summary && c.kind !== "article" && <p className="max-w-3xl leading-relaxed">{c.summary}</p>}
    {c.kind === "article" && <p className="max-w-3xl leading-relaxed">{c.title.startsWith("New page") ? "A new page is written and ready." : "New sections for this page are written and ready."} Read the text before you decide.</p>}
    {old && <p className="flex items-start gap-2 rounded-lg bg-warn/10 px-3 py-2 text-warn"><TriangleAlert size={16} className="mt-0.5 shrink-0" /><span>Made for the branch {c.baseBranch}, but this website now uses {c.website.branch}. Reject it, so RankPilot can prepare it for the right code.</span></p>}
    <Checks id={c.id} />
    {c.automatic && !old && <p className="flex items-start gap-2 text-muted"><Info size={16} className="mt-0.5 shrink-0" />Safe to publish by itself once the tests on GitHub pass. Without tests, it waits for you.</p>}
    <Details c={c} /></div>
    <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3.5">
      {c.kind === "article" ? <Link href={withSite(`/content/writer?read=${c.id}`)} className="inline-flex h-9 items-center rounded-lg bg-accent px-3.5 font-medium text-black">Read and approve</Link>
        : <Button kind={old ? "normal" : "primary"} busy={busy === `${c.id}approve`} onClick={() => act(c, "approve", old ? `"${c.title}" was made for the old branch ${c.baseBranch}. Approve it anyway?` : `Approve "${c.title}"? This merges it into the live code of ${c.website.name}.`)}>Approve and publish</Button>}
      <Button kind={old ? "primary" : "normal"} busy={busy === `${c.id}reject`} onClick={() => act(c, "reject", `Reject "${c.title}"? The pull request is closed and nothing changes on the website.`)}>Reject</Button>
      {c.prUrl && <a href={c.prUrl} target="_blank" rel="noreferrer" className="px-2 text-gold">View on GitHub</a>}
    </div></Card>;
}

function Decided({ c, act, busy, undone }: RowProps & { undone: boolean }) {
  const [open, setOpen] = useState(false), live = c.status === "merged";
  return <li><button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-raised/50 sm:flex-nowrap"><Title c={c} small />
    <span className="flex shrink-0 items-center gap-3">{live && c.health === "problem" && <Badge tone="bad">Problem</Badge>}{undone && <Badge>Undone</Badge>}<span className="text-right"><Badge tone={live ? "good" : "plain"}>{live ? "Approved" : "Rejected"}</Badge><span className="mt-1 block text-xs text-faint">{when(c.decidedAt)}</span></span><ChevronDown size={16} className={cx("text-faint transition-transform", open && "rotate-180")} /></span></button>
    {open && <div className="space-y-3 px-5 pb-5 sm:pl-16">
      {c.summary && <p className="max-w-3xl leading-relaxed">{c.summary}</p>}
      <p className="text-muted">{live ? "Approved" : "Rejected"} by {c.decidedBy ?? "someone"}, {when(c.decidedAt)}.{live && c.health !== "problem" && (c.health === "ok" ? " The website opens normally after the approval. The Results page shows whether visitors see this change." : " RankPilot checks the website about 5 minutes after approval.")}</p>
      {live && c.health === "problem" && <ErrorNote>The website had a problem after this change: {c.healthDetail}</ErrorNote>}
      <Details c={c} />
      <div className="flex flex-wrap items-center gap-2">{live && c.kind !== "rollback" && !undone && <Button kind="danger" busy={busy === `${c.id}rollback`} onClick={() => act(c, "rollback", `Prepare to undo "${c.title}"? It then waits here for your approval.`)}>Undo this change</Button>}{c.prUrl && <a href={c.prUrl} target="_blank" rel="noreferrer" className="text-gold">View on GitHub</a>}</div>
    </div>}</li>;
}

export function Approvals() {
  const { withSite } = useSite(), router = useRouter(), params = useSearchParams();
  const q = useApi<Change[]>(withSite("changes"), { refreshInterval: 5000 });
  const [error, setError] = useState(""), [busy, setBusy] = useState("");
  const show = FILTERS.find((f) => f[0] === params.get("show")) ?? FILTERS[0];
  const go = (id: Show) => { const p = new URLSearchParams(params); if (id === "waiting") p.delete("show"); else p.set("show", id); router.replace(`/approvals${p.size ? `?${p}` : ""}`, { scroll: false }); };
  const act: Act = async (c, what, ask) => { if (!confirm(ask)) return; setBusy(c.id + what); setError(""); try { await send("POST", `changes/${c.id}/${what}`); await Promise.all([q.mutate(), mutate("websites")]); if (what === "rollback") go("waiting"); } catch (e) { setError((e as Error).message); } setBusy(""); };
  return <><PageHeader title="Approvals" text="Everything RankPilot wants to change on your websites. You decide what goes live." />
    <Loaded q={q}>{(all) => {
      const rows = all.filter((c) => show[2].includes(c.status)), waiting = rows.filter((c) => c.status === "pending"), done = rows.filter((c) => c.status !== "pending").sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""));
      const preparing = all.filter((c) => c.status === "preparing").length, props = { act, busy, withSite };
      return <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><div role="group" aria-label="Show" className="flex flex-wrap gap-1 rounded-xl border border-line bg-card p-1">{FILTERS.map(([id, label, states]) => { const n = all.filter((c) => states.includes(c.status)).length, on = id === show[0]; return <button key={id} type="button" aria-pressed={on} onClick={() => go(id)} className={cx("inline-flex items-center gap-2 rounded-lg px-3 py-1.5 font-medium", on ? "bg-raised text-text" : "text-muted hover:text-text")}>{label}<span className={cx("rounded-md px-1.5 text-xs tabular-nums", id === "waiting" && n ? "bg-accent text-black" : "text-faint")}>{n}</span></button>; })}</div>
          {preparing > 0 && <p role="status" className="text-muted">{preparing === 1 ? "1 more change is" : `${preparing} more changes are`} being prepared</p>}</div>
        {error && <ErrorNote>{error}</ErrorNote>}
        {!rows.length && <Card><Empty title={show[3]}>{show[4]}</Empty></Card>}
        {waiting.map((c) => <Waiting key={c.id} c={c} {...props} />)}
        {done.length > 0 && <Card><ul className="divide-y divide-line">{done.map((c) => <Decided key={c.id} c={c} {...props} undone={all.some((x) => x.revertsId === c.id && ["preparing", "pending", "merged"].includes(x.status))} />)}</ul></Card>}
      </div>;
    }}</Loaded></>;
}
