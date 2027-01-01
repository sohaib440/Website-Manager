"use client";
import { useState } from "react";
import { mutate } from "swr";
import { send, useApi, useSite, when, type Rec, type Site } from "@/lib";
import { Badge, Button, Card, Empty, ErrorNote, Loaded, PageHeader, Tabs } from "@/ui";

export default function Recommendations() {
  const { withSite } = useSite();
  const [status, setStatus] = useState("proposed");
  const [error, setError] = useState("");
  const q = useApi<Rec[]>(withSite("recommendations"));
  const sites = useApi<Site[]>("websites");
  const prepare = async (id: string) => { setError(""); try { await send("POST", `recommendations/${id}/fix`); await q.mutate(); setSent(id); } catch (e) { setError((e as Error).message); } };
  const [sent, setSent] = useState("");
  const set = async (id: string, s: string) => { setError(""); try { await send("PATCH", `recommendations/${id}`, { status: s }); await q.mutate(); mutate("websites"); } catch (e) { setError((e as Error).message); } };
  return (
    <>
      <PageHeader title="Strategy Recommendations" text="Suggestions from your AIs, based on your data. Accept one to add it to your to-do list, or let AI prepare it as a code change that you approve." />
      <Tabs value={status} onChange={setStatus} items={[["proposed", "To decide"], ["accepted", "To do"], ["done", "Done"], ["rejected", "Rejected"]]} />
      {error && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
      {sent && <p role="status" className="mb-4 text-good">An AI is preparing the change. It will wait for you in Approvals.</p>}
      <Loaded q={q}>{(all) => {
        const list = all.filter((r) => r.status === status);
        if (!list.length) return <Card><Empty title="Nothing here">{!all.length && "Connect an AI under System > AI Model Settings, then run the agents for a website."}</Empty></Card>;
        return <div className="space-y-4">{list.map((r) => (
          <Card key={r.id}><div className="space-y-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 className="font-medium">{r.title}</h2><p className="mt-0.5 text-xs text-faint">{r.website.name} · {r.category.replace("-", " ")} · {when(r.createdAt)}{r.ai && ` · Suggested by ${r.ai}`}</p></div><div className="flex gap-2"><Badge tone={r.impact === "high" ? "good" : "plain"}>{r.impact} impact</Badge><Badge tone={r.risk === "high" ? "bad" : r.risk === "medium" ? "warn" : "plain"}>{r.risk} risk</Badge></div></div>
            <dl className="grid gap-3 [overflow-wrap:anywhere] md:grid-cols-3">{[["Problem", r.problem], ["Evidence", r.evidence], ["What to do", r.action]].map(([k, v]) => <div key={k}><dt className="text-xs font-medium text-faint">{k}</dt><dd className="mt-1 whitespace-pre-line text-muted">{v}</dd></div>)}</dl>
            {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="block break-all text-xs text-gold">{r.url}</a>}
            <div className="flex gap-2">
              {status === "proposed" && <><Button kind="primary" onClick={() => set(r.id, "accepted")}>Accept</Button><Button onClick={() => set(r.id, "rejected")}>Reject</Button></>}
              {status === "accepted" && <Button kind="primary" onClick={() => set(r.id, "done")}>Mark as done</Button>}
              {(status === "proposed" || status === "accepted") && r.id !== sent && sites.data?.find((s) => s.id === r.websiteId)?.repo && <Button onClick={() => prepare(r.id)}>Let AI prepare it</Button>}
              {status !== "proposed" && <Button onClick={() => set(r.id, "proposed")}>Move back</Button>}
            </div></div></Card>))}</div>;
      }}</Loaded>
    </>
  );
}
