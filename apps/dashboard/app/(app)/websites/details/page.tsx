"use client";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useApi, useSite, type Site } from "@/lib";
import { usePeriod } from "@/period";
import { Filters, SiteCard, SiteForm } from "@/site-card";
import { Card, Empty, ErrorNote, Loaded } from "@/ui";

/** One website with everything RankPilot knows about its traffic. The website comes from the switcher. */
export default function WebsiteDetails() {
  const { site: id } = useSite();
  const q = useApi<Site[]>("websites", { refreshInterval: 5000 });
  const router = useRouter();
  const view = usePeriod();
  const [available, setAvailable] = useState<{ from: string; to: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const back = `/websites?${view.query}&by=${view.by}`;
  const act = async (f: () => Promise<unknown>) => { setError(""); try { await f(); const now = await q.mutate(); if (now && !now.some((s) => s.id === id)) router.push("/websites"); } catch (e) { setError((e as Error).message); } };
  return <>
    <Link href={back} className="mb-3 inline-flex items-center gap-1.5 text-muted hover:text-text"><ArrowLeft size={14} />All websites</Link>
    {error && <div className="mb-4"><ErrorNote>{error}</ErrorNote></div>}
    <Loaded q={q}>{(sites) => {
      const site = sites.find((s) => s.id === id);
      if (!site) return <Card><Empty title="Choose a website">Pick one from the switcher at the top of the menu, or go back to <Link href="/websites" className="text-gold">all websites</Link>.</Empty></Card>;
      return <>
        <h1 className="sr-only">{site.name} details</h1>
        {site.gscProperty && <Filters view={view} available={available} />}
        {editing && <SiteForm key={`edit-${site.id}`} site={site} groups={[...new Set(sites.map((s) => s.groupName).filter((g): g is string => !!g))].sort()} onDone={() => setEditing(false)} />}
        <SiteCard key={site.id} site={site} view={view} onAvailable={setAvailable} detail act={act} onEdit={() => setEditing(true)} />
      </>;
    }}</Loaded>
  </>;
}
