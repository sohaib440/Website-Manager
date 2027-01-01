"use client";
import { GitBranch } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { send, useApi, type Site } from "@/lib";
import { Button, ErrorNote, Field } from "@/ui";

interface Branch { name: string; date: string; message: string; latest: boolean; isDefault: boolean; waiting: number }
const short = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const useBranches = (site: Site) => useApi<Branch[]>(site.repo ? `websites/${site.id}/branches` : null, { revalidateOnFocus: false });
const Options = ({ list, current }: { list?: Branch[]; current: string | null }) => <>
  {(!list || !list.some((b) => b.name === current)) && <option value={current ?? ""}>{current ?? "Default"}{list && current ? " (not found on GitHub)" : ""}</option>}
  {list?.map((b) => <option key={b.name} value={b.name}>{b.name} · {short(b.date)}{b.latest ? " · Latest" : ""}</option>)}
</>;

/** For a form that saves everything together. */
export function BranchField({ site }: { site: Site }) {
  const q = useBranches(site), latest = q.data?.find((b) => b.latest);
  return <Field label="Branch" hint={q.error ? <span className="text-bad">{q.error.message}</span> : latest && latest.name !== site.branch ? `The latest code is on ${latest.name}` : "The code your AIs read and fix"}>
    <select className="input" name="branch" key={q.data?.length} defaultValue={site.branch ?? ""} disabled={!q.data}><Options list={q.data} current={site.branch} /></select></Field>;
}

/** Shows which code is used and changes it on the spot. */
export function BranchPicker({ site, onSaved }: { site: Site; onSaved: () => unknown }) {
  const q = useBranches(site);
  const [chosen, setChosen] = useState<string | null>(null);
  const [state, setState] = useState<{ busy?: boolean; error?: string; ok?: string }>({});
  const value = chosen ?? site.branch ?? "", latest = q.data?.find((b) => b.latest), now = q.data?.find((b) => b.name === site.branch), picked = q.data?.find((b) => b.name === value);
  const old = now?.waiting ?? 0;
  const save = async (branch: string) => {
    setState({ busy: true });
    try { await send("PATCH", `websites/${site.id}`, { repo: site.repo, branch }); await onSaved(); setChosen(null); setState({ ok: `${site.name} now uses ${branch}.` }); } catch (e) { setState({ error: (e as Error).message }); }
  };
  return <div className="space-y-3">
    <Field label="Branch" hint={q.error ? <span className="text-bad">{q.error.message}</span> : picked ? `Last change: ${picked.message}` : undefined}>
      <select className="input" value={value} disabled={!q.data || state.busy} onChange={(e) => { setChosen(e.target.value); setState({}); }}><Options list={q.data} current={site.branch} /></select></Field>
    {value !== (site.branch ?? "") ? <>{old > 0 && <p className="text-xs text-muted">{old === 1 ? "1 fix" : `${old} fixes`} made for {site.branch} will still wait in <Link href="/approvals" className="text-gold">Approvals</Link>. Reject {old === 1 ? "it" : "them"} if you no longer use that branch.</p>}
        <div className="flex flex-wrap gap-2"><Button kind="primary" busy={state.busy} onClick={() => save(value)}>Save branch</Button><Button disabled={state.busy} onClick={() => setChosen(null)}>Cancel</Button></div></>
      : latest && latest.name !== site.branch && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-warn/10 px-3.5 py-2.5"><p className="flex min-w-0 items-start gap-2"><GitBranch size={16} className="mt-0.5 shrink-0 text-warn" /><span className="[overflow-wrap:anywhere]">Newer code is on <b className="font-medium">{latest.name}</b></span></p><Button onClick={() => { setChosen(latest.name); setState({}); }}>Select latest</Button></div>}
    {state.error && <ErrorNote>{state.error}</ErrorNote>}{state.ok && <p role="status" className="text-good">{state.ok}</p>}
  </div>;
}
