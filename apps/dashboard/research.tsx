"use client";
import Link from "next/link";
import { useState } from "react";
import { send, useApi, useSite, when } from "@/lib";
import { Button, Card, Empty, ErrorNote, Field, Loaded } from "@/ui";
import { DataTable } from "@/view";

interface Saved { id: string; input: string; data: Record<string, unknown>[]; costUsd: number; createdAt: string }
type Cols = [string, string, string?][];
const KW: Cols = [["keyword", "Keyword"], ["volume", "Searches/month", "num"], ["difficulty", "Difficulty (0-100)", "num"], ["cpc", "Ad price (USD)"]];
const BING_KW: Cols = [["keyword", "Keyword"], ["bing", "Searches in Bing, 3 months", "num"], ["broad", "With similar words", "num"]];
const LINK: Cols = [["from", "From", "url"], ["to", "To your page", "url"], ["anchor", "Link text"], ["rank", "Site strength", "num"], ["seen", "First seen"]];
const KINDS: Record<string, { text: string; input?: [label: string, placeholder: string]; cols: Cols; map?: (r: Record<string, unknown>) => Record<string, unknown> }> = {
  keywords: { text: "Find related keywords with their search volume and difficulty in your target country.", input: ["Keyword", "cctv installation"], cols: [...KW, ["intent", "Searcher wants"]] },
  competitors: { text: "Websites that appear in Google for the same keywords as yours.", cols: [["domain", "Competitor"], ["shared", "Shared keywords", "num"], ["position", "Average position", "pos"], ["keywords", "All its keywords", "num"], ["traffic", "Estimated visits/month", "num"]] },
  "competitor-keywords": { text: "The keywords a competitor ranks for.", input: ["Competitor's domain", "competitor.com"], cols: [...KW, ["position", "Its position", "num"], ["url", "Its page", "url"]] },
  serp: { text: "The Google results right now for one keyword.", input: ["Keyword", "cctv installation lahore"], cols: [["position", "Position", "num"], ["title", "Title"], ["domain", "Website"], ["url", "Page", "url"], ["you", ""]], map: (r) => ({ ...r, you: r.mine ? "Your website" : "" }) },
  gaps: { text: "Keywords a competitor ranks for and your website does not.", input: ["Competitor's domain", "competitor.com"], cols: [...KW, ["position", "Its position", "num"], ["url", "Its page", "url"]] },
  "backlink-compare": { text: "Compare links from other websites to you and to a competitor.", input: ["Competitor's domain", "competitor.com"], cols: [["domain", "Website"], ["rank", "Strength (0-1000)", "num"], ["backlinks", "Links", "num"], ["domains", "Linking websites", "num"], ["broken", "Broken links", "num"]] },
  backlinks: { text: "Websites that link to you, one link per website.", cols: [...LINK, ["type", "Type"]], map: (r) => ({ ...r, type: r.follow ? "Normal" : "Nofollow" }) },
  "backlink-opportunities": { text: "Websites that link to a competitor and not to you. Contacting relevant ones is the safe way to earn links; never buy them.", input: ["Competitor's domain", "competitor.com"], cols: [["domain", "Website"], ["backlinks", "Links to competitor", "num"], ["rank", "Strength (0-1000)", "num"]] },
  "backlink-changes": { text: "Links you recently gained or lost.", cols: [...LINK, ["change", "Change"]], map: (r) => ({ ...r, change: r.isLost ? "Lost" : "New" }) },
};

export function Research({ kind }: { kind: string }) {
  const k = KINDS[kind];
  const { site } = useSite();
  const settings = useApi<{ configured: Record<string, boolean> }>("settings");
  const q = useApi<Saved[]>(site ? `research?kind=${kind}&site=${site}` : null);
  const [pick, setPick] = useState("");
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const free = kind === "serp" && !!settings.data?.configured.serpapiKey;
  const bing = (kind === "keywords" || kind === "backlinks") && !!settings.data?.configured.bingKey && !settings.data.configured.dataforseoLogin;
  const connected = free || bing || (!!settings.data?.configured.dataforseoLogin && !!settings.data.configured.dataforseoPassword);
  const note = <p className="mb-4 max-w-3xl text-muted">{k.text}</p>;
  if (settings.data && !connected) return <>{note}<Card><Empty title={kind === "serp" ? "Connect SerpApi to use this" : kind === "keywords" || kind === "backlinks" ? "Connect Bing Webmaster Tools to use this" : "This needs a DataForSEO account"}>{kind === "serp" ? "Its free plan is enough. " : kind === "keywords" || kind === "backlinks" ? "It is free. DataForSEO gives more data, but it is paid. " : "Google does not share this information, so it comes from a paid service. "}<Link className="text-gold" href="/system/seo-tools">Open SEO Tools</Link>.</Empty></Card></>;
  if (!site) return <>{note}<Card><Empty title="Choose one website first">Use the website switcher at the top of the menu.</Empty></Card></>;
  return <>{note}
    <Card className="mb-6"><form className="flex flex-wrap items-end gap-3 p-4" onSubmit={async (e) => { e.preventDefault(); const input = String(new FormData(e.currentTarget).get("input") ?? ""); setState({ busy: true }); try { const r = await send<Saved>("POST", "research", { websiteId: site, kind, input }); setPick(r.id); await q.mutate(); setState({}); } catch (err) { setState({ error: (err as Error).message }); } }}>
      {k.input && <div className="min-w-60 flex-1"><Field label={k.input[0]}><input className="input" name="input" required maxLength={200} placeholder={k.input[1]} /></Field></div>}
      <Button kind="primary" type="submit" busy={state.busy} disabled={!connected}>Look up</Button><p className="w-full text-xs text-faint">{bing ? "Free, from Bing. Bing has fewer visitors than Google, so use the numbers to compare keywords with each other." : free ? "Each lookup uses one of your free SerpApi searches." : "Each lookup is charged to your DataForSEO account."} Results are saved, so viewing them again is free.</p>
      {state.error && <div className="w-full"><ErrorNote>{state.error}</ErrorNote></div>}
    </form></Card>
    <Loaded q={q}>{(list) => { const r = list.find((x) => x.id === pick) ?? list[0]; if (!r) return <Card><Empty title="No lookups yet" /></Card>; return <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-xs text-faint">{list.length > 1 && <select className="input !w-auto" aria-label="Saved results" value={r.id} onChange={(e) => setPick(e.target.value)}>{list.map((x) => <option key={x.id} value={x.id}>{x.input ? `${x.input}, ` : ""}{when(x.createdAt)}</option>)}</select>}<span>{r.input && `"${r.input}", `}{when(r.createdAt)}{r.costUsd > 0 && ` · cost ${r.costUsd.toFixed(3)} USD`}</span></div>
      <DataTable cols={kind === "keywords" && r.data[0] && "bing" in r.data[0] ? BING_KW : k.cols} rows={k.map ? r.data.map(k.map) : r.data} empty="No results for this lookup" /></div>; }}</Loaded></>;
}
