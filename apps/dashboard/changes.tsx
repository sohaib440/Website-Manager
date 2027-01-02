"use client";
import Link from "next/link";
import { useState } from "react";
import { mutate } from "swr";
import { send, useApi, useSite, when, type Named } from "@/lib";
import { Badge, Button, Card, Empty, ErrorNote, Loaded } from "@/ui";
import { Status } from "@/view";

export interface Change extends Omit<Named, "website"> { website: Named["website"] & { branch: string | null }; baseBranch: string | null; ai: string | null; id: string; websiteId: string; automatic: boolean; kind: string; title: string; reason: string; url: string | null; status: string; risk: string; summary: string | null; edits: { path: string; old_text: string; new_text: string }[]; prUrl: string | null; health: string | null; healthDetail: string | null; error: string | null; revertsId: string | null; createdAt: string; decidedAt: string | null; decidedBy: string | null }
const CHECKS: Record<string, [string, string]> = { passed: ["ok", "Tests on GitHub passed"], failed: ["failed", "Tests on GitHub failed"], running: ["running", "Tests on GitHub are running"], none: ["", "This repository has no automatic tests, so nothing has checked that the website still builds. Review with care."], unknown: ["", "The test results could not be read from GitHub. Look at the pull request before approving."] };

export function Checks({ id }: { id: string }) {
  const q = useApi<{ checks: string }>(`changes/${id}/checks`, { refreshInterval: 15000 });
  if (q.error) return <ErrorNote>{q.error.message}</ErrorNote>;
  const c = q.data && CHECKS[q.data.checks];
  return <p className="flex flex-wrap items-center gap-2 text-muted">{c ? <>{c[0] && <Status s={c[0]} />}{c[1]}</> : "Checking the tests on GitHub..."}</p>;
}
export const Diff = ({ id, edits }: { id: string; edits: Change["edits"] }) => <details><summary className="cursor-pointer text-gold">Show the exact code change ({edits.length})</summary><div className="mt-3 space-y-3">{edits.map((e, i) => <div key={i} className="overflow-hidden rounded-lg border border-line"><p className="break-all bg-raised px-3 py-2 text-xs">{e.path}{!e.old_text && " (new)"}</p>{/\.(svg|webp)$/.test(e.path) ? <img loading="lazy" src={`/api/changes/${id}/image/${i}`} alt="" className="max-h-72 bg-white" /> : <pre className="max-h-96 overflow-auto text-xs">{e.old_text && <code className="block min-w-max bg-bad/10 px-3 py-2">{e.old_text.split("\n").map((l) => `- ${l}`).join("\n")}</code>}{e.new_text && <code className="block min-w-max bg-good/10 px-3 py-2">{e.new_text.split("\n").map((l) => `+ ${l}`).join("\n")}</code>}</pre>}</div>)}</div></details>;

export function Changes({ show, empty, rollback }: { show: (c: Change) => boolean; empty: string; rollback?: boolean }) {
  const { withSite } = useSite();
  const q = useApi<Change[]>(withSite("changes"), { refreshInterval: 5000 });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const act = async (c: Change, what: string, ask: string) => { if (!confirm(ask)) return; setBusy(c.id + what); setError(""); try { await send("POST", `changes/${c.id}/${what}`); await Promise.all([q.mutate(), mutate("websites")]); } catch (e) { setError((e as Error).message); } setBusy(""); };
  return <Loaded q={q}>{(all) => { const list = all.filter(show); return <div className="space-y-4">
    {error && <ErrorNote>{error}</ErrorNote>}
    {!list.length && <Card><Empty title={empty} /></Card>}
    {list.map((c) => { const undone = all.some((x) => x.revertsId === c.id && ["preparing", "pending", "merged"].includes(x.status)); return <Card key={c.id}><div className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 className="font-medium">{c.title}</h2><p className="mt-0.5 text-xs text-faint">{c.website.name} · {c.kind === "rollback" ? "Rollback" : c.kind === "article" ? "Page" : "Fix"}{c.ai && ` by ${c.ai}`} · {when(c.createdAt)}{c.decidedBy && ` · ${c.status === "merged" ? "Approved" : "Rejected"} by ${c.decidedBy}, ${when(c.decidedAt)}`}</p></div><div className="flex gap-2">{c.status !== "failed" && c.status !== "preparing" && <Badge tone={c.risk === "high" ? "bad" : c.risk === "medium" ? "warn" : "plain"}>{c.risk} risk</Badge>}<Status s={c.status} /></div></div>
      {c.status === "preparing" && <p className="text-muted">The Development Agent is reading the code and preparing this change.</p>}
      {c.summary && <p className="max-w-3xl leading-relaxed">{c.summary}</p>}
      {c.error && <ErrorNote>{c.error}</ErrorNote>}
      {c.status === "merged" && (c.health === "problem" ? <ErrorNote>The website had a problem after this change: {c.healthDetail}</ErrorNote> : <p className="text-muted">{c.health === "ok" ? "The website opens normally after the approval. The Results page shows whether visitors see this change." : "RankPilot checks the website about 5 minutes after approval."}</p>)}
      <details className="text-muted"><summary className="cursor-pointer">Why</summary><p className="mt-2 whitespace-pre-line text-xs [overflow-wrap:anywhere]">{c.reason}</p></details>
      {c.kind === "article" && <p><Link className="text-gold" href={withSite("/content/writer")}>Read the page in Article Writer</Link></p>}
      {c.edits.length > 0 && <Diff id={c.id} edits={c.edits} />}
      {c.status === "pending" && <Checks id={c.id} />}
      {c.automatic && <p className="text-muted">This one is safe to publish automatically. It goes live by itself when the tests on GitHub pass. If there are no tests, it waits for you.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {c.status === "pending" && <><Button kind="primary" busy={busy === c.id + "approve"} onClick={() => act(c, "approve", `Approve "${c.title}"? This merges it into the live code of ${c.website.name}.`)}>Approve and publish</Button><Button busy={busy === c.id + "reject"} onClick={() => act(c, "reject", `Reject "${c.title}"? The pull request is closed and nothing changes on the website.`)}>Reject</Button></>}
        {rollback && c.status === "merged" && c.kind !== "rollback" && (undone ? <Badge>Rollback requested or done</Badge> : <Button kind="danger" busy={busy === c.id + "rollback"} onClick={() => act(c, "rollback", `Prepare a rollback of "${c.title}"? You approve it before it goes live.`)}>Roll back</Button>)}
        {c.prUrl && <a href={c.prUrl} target="_blank" rel="noreferrer" className="px-2 text-gold">View on GitHub</a>}
      </div></div></Card>; })}
    {rollback && <p className="text-xs text-faint">A prepared rollback waits in <Link className="text-gold" href={withSite("/approvals")}>Approvals</Link>.</p>}
  </div>; }}</Loaded>;
}
