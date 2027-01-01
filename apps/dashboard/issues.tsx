"use client";
import { useState } from "react";
import { num, pathOf, send, SEVERITIES, useApi, useSite, when, type Named, type Severity } from "@/lib";
import { Badge, Button, Card, Empty, ErrorNote, Loaded, SeverityBadge, Tabs } from "@/ui";

interface Issue extends Named { fixable: boolean; id: string; websiteId: string; type: string; url: string; severity: Severity; title: string; evidence: string; fix: string; status: string; firstSeen: string; resolvedAt: string | null }
interface Crawl extends Named { id: string; status: string; truncated: boolean; error: string | null; createdAt: string; _count: { pages: number } }

export function Issues({ types }: { types?: string[] }) {
  const { withSite, site } = useSite();
  const [status, setStatus] = useState<"open" | "resolved" | "ignored">("open");
  const q = useApi<Issue[]>(withSite(`issues?status=${status}${types ? `&types=${types.join(",")}` : ""}`));
  const crawls = useApi<Crawl[]>(withSite("crawls"));
  const last = crawls.data?.[0];
  const [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null);
  const fix = async (websiteId: string, type: string) => { try { await send("POST", "issues/fix", { websiteId, type }); setNote({ text: "An AI is preparing a fix. It will wait for you in Approvals." }); } catch (e) { setNote({ bad: true, text: (e as Error).message }); } };
  return (
    <>
      {site && last && <p className="mb-4 text-muted">Last crawl {when(last.createdAt)}: {last.status === "failed" ? <span className="text-bad">failed. {last.error}</span> : `${num(last._count.pages)} pages${last.truncated ? ". The page limit was reached, so part of the site was not checked." : ""}`}</p>}
      <Tabs value={status} onChange={setStatus} items={[["open", "Open"], ["resolved", "Fixed"], ["ignored", "Ignored"]]} />
      {note && <div className="mb-4">{note.bad ? <ErrorNote>{note.text}</ErrorNote> : <p role="status" className="text-good">{note.text}</p>}</div>}
      <Loaded q={q}>{(issues) => {
        if (!issues.length) return <Card><Empty title={status === "open" ? (crawls.data?.length ? "No open issues" : "No website has been crawled yet") : "Nothing here"} /></Card>;
        const groups = new Map<string, Issue[]>();
        for (const i of issues) { const k = i.type + i.severity; groups.set(k, [...(groups.get(k) ?? []), i]); }
        return <div className="space-y-3">{[...groups.values()].sort((a, b) => SEVERITIES.indexOf(a[0].severity) - SEVERITIES.indexOf(b[0].severity) || b.length - a.length).map((g) => (
          <details key={g[0].type + g[0].severity} className="rounded-xl border border-line bg-card">
            <summary className="flex cursor-pointer items-center gap-3 px-4 py-3"><SeverityBadge s={g[0].severity} /><span className="flex-1 font-medium">{g[0].title.replace(/ on \d+ pages$/, " more than once")}</span><Badge>{g.length} {g.length === 1 ? "page" : "pages"}</Badge></summary>
            <div className="border-t border-line"><p className="px-4 py-3 text-muted"><span className="font-medium text-text">How to fix: </span>{g[0].fix}</p>
              {status === "open" && g.some((i) => i.fixable) && <div className="flex flex-wrap gap-2 px-4 pb-3">{[...new Map(g.filter((i) => i.fixable).map((i) => [i.websiteId, i.website.name]))].map(([id, name]) => <Button key={id} kind="primary" onClick={() => fix(id, g[0].type)}>Let AI fix it{!site && ` on ${name}`}</Button>)}</div>}
              <ul className="divide-y divide-line border-t border-line">{g.slice(0, 100).map((i) => <li key={i.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"><div className="min-w-0 flex-1"><a href={i.url} target="_blank" rel="noreferrer" className="break-all hover:text-gold">{site ? pathOf(i.url) : i.url}</a><p className="mt-0.5 text-xs text-muted [overflow-wrap:anywhere]">{i.evidence}</p><p className="mt-0.5 text-xs text-faint">{i.resolvedAt && status === "resolved" ? `Fixed ${when(i.resolvedAt)}` : `First seen ${when(i.firstSeen)}`}</p></div>
                {status !== "resolved" && <Button onClick={async () => { await send("PATCH", `issues/${i.id}`, { status: status === "open" ? "ignored" : "open" }); q.mutate(); }}>{status === "open" ? "Ignore" : "Reopen"}</Button>}</li>)}</ul>
              {g.length > 100 && <p className="border-t border-line px-4 py-3 text-xs text-faint">Showing 100 of {num(g.length)}.</p>}
            </div>
          </details>))}</div>;
      }}</Loaded>
    </>
  );
}
