"use client";
import { Plus } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useApi, type Site } from "@/lib";
import { usePeriod } from "@/period";
import { AddForm, Filters, SiteCard, SiteForm } from "@/site-card";
import { Button, Card, Empty, ErrorNote, Loaded, PageHeader, Tabs } from "@/ui";

export default function Websites() {
  const q = useApi<Site[]>("websites", { refreshInterval: 5000 });
  const [group, setGroup] = useState("");
  const params = useSearchParams();
  const router = useRouter();
  const [error, setError] = useState("");
  const view = usePeriod();
  const [available, setAvailable] = useState<{ from: string; to: string } | null>(null);
  const edit = params.get("edit");
  const close = () => router.replace("/websites", { scroll: false });
  const add = () => router.replace("/websites?add=1", { scroll: false });
  const act = async (f: () => Promise<unknown>) => { setError(""); try { await f(); await q.mutate(); } catch (e) { setError((e as Error).message); } };
  return (
    <>
      <PageHeader title="Websites" text="Every website RankPilot looks after, checked each night."><Button kind="primary" className="h-9" onClick={add}><Plus size={16} />Add website</Button></PageHeader>
      {params.get("add") && <AddForm onDone={close} />}
      {error && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
      <Loaded q={q}>{(sites) => {
        const groups = [...new Set(sites.map((s) => s.groupName).filter((g): g is string => !!g))].sort(), chosen = groups.includes(group) ? group : "";
        const editing = sites.find((s) => s.id === edit);
        return <>
          {groups.length > 0 && <Tabs value={chosen} onChange={setGroup} items={[["", "All"], ...groups.map((g): [string, string] => [g, g])]} />}
          {sites.some((s) => s.gscProperty) && <Filters view={view} available={available} />}
          {editing && <SiteForm key={editing.id} groups={groups} site={editing} onDone={close} />}
          {!sites.length ? <Card><Empty title="Add your first website">Enter its address and RankPilot works out the rest.<br /><Button kind="primary" className="mt-4" onClick={add}><Plus size={16} />Add website</Button></Empty></Card>
            : <div className="space-y-5">{sites.filter((s) => !chosen || s.groupName === chosen).map((s) => <SiteCard key={s.id} site={s} view={view} onAvailable={setAvailable} act={act} onEdit={() => router.replace(`/websites?edit=${s.id}`, { scroll: false })} />)}</div>}
        </>;
      }}</Loaded>
    </>
  );
}
