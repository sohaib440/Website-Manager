"use client";
import { useState } from "react";
import { num, send, useApi, useSite, when, type Site } from "@/lib";
import { Badge, Button, Card, Empty, ErrorNote, Loaded, Tabs } from "@/ui";

interface Planned { keyword: string; impressions: number; position: number | null; source: "search-console" | "google" | "idea"; wants: "buy" | "compare" | "learn" | "find"; page: string | null; why: string; volume?: number }
interface Saved { id: string; createdAt: string; data: { ai: string | null; keywords: Planned[]; tracked: string[] } }
type Show = "all" | "near" | "new";
const WANTS = { buy: "To buy or use", compare: "To compare", learn: "To learn", find: "To find a website" };
const FROM = { "search-console": "Your Search Console", google: "Google suggestions", idea: "AI idea, not measured" };
const near = (k: Planned) => k.position !== null && k.position > 3.5 && k.position <= 20;
const step = (k: Planned) => (!k.page ? ["warn", "New page needed"] : k.position !== null && k.position <= 3.5 ? ["good", "Already at the top"] : near(k) ? ["good", "Close to the top"] : ["plain", "Improve the page"]) as ["good" | "warn" | "plain", string];

/** The keywords RankPilot chose by itself. Nothing has to be typed. */
export function KeywordPlan() {
  const { site } = useSite(), sites = useApi<Site[]>("websites", { refreshInterval: 5000 }), w = sites.data?.find((x) => x.id === site) ?? (sites.data?.length === 1 ? sites.data[0] : null);
  const working = !!w?.running.includes("keywords"), q = useApi<Saved[]>(w ? `research?kind=keyword-plan&site=${w.id}` : null, { refreshInterval: 5000 });
  const [show, setShow] = useState<Show>("all"), [error, setError] = useState("");
  if (sites.data && !w) return <Card><Empty title="Choose one website first">Use the website switcher at the top of the menu.</Empty></Card>;
  const run = async () => { setError(""); try { await send("POST", "agents/run", { site: w!.id, agent: "keywords" }); await sites.mutate(); } catch (e) { setError((e as Error).message); } };
  const button = <Button busy={working} disabled={!w} onClick={run}>{working ? "Choosing keywords" : "Update now"}</Button>;
  return <Loaded q={q}>{([p]) => !p ? <Card><Empty title={working ? "RankPilot is choosing your keywords" : "The first list comes with the next daily run"}>{working ? "This takes a minute or two. You can leave this page." : <><p>You do not have to type anything.</p><div className="mt-4 flex justify-center">{button}</div></>}{error && <ErrorNote>{error}</ErrorNote>}</Empty></Card> : (() => {
    const all = p.data.keywords, lists: Record<Show, Planned[]> = { all, near: all.filter(near), new: all.filter((k) => !k.page) };
    return <div className="space-y-4">
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex flex-wrap items-center justify-between gap-x-4"><Tabs value={show} onChange={setShow} items={[["all", `All (${all.length})`], ["near", `Close to the top (${lists.near.length})`], ["new", `New page needed (${lists.new.length})`]]} /><div className="mb-4 flex items-center gap-3"><p className="text-xs text-faint">Chosen {when(p.createdAt)}{p.data.ai && ` by ${p.data.ai}`}</p>{button}</div></div>
      <Card>{!lists[show].length ? <Empty title="None right now" /> : <div className="overflow-x-auto"><table className="table"><thead><tr><th>Keyword</th><th className="num">Google position</th><th className="num">Impressions, 90 days</th><th className="num">Bing searches / month</th><th>People want</th><th>Next step</th><th>Found in</th></tr></thead><tbody>{lists[show].map((k) => { const [tone, text] = step(k); return <tr key={k.keyword}><td className="min-w-64"><span className="font-medium [overflow-wrap:anywhere]" dir="auto">{k.keyword}</span><span className="mt-0.5 block text-xs text-muted">{k.why}</span></td><td className="num">{k.position === null ? <span className="text-faint">Not shown yet</span> : num(k.position, 1)}</td><td className="num">{k.impressions ? num(k.impressions) : <span className="text-faint">-</span>}</td><td className="num">{k.volume ? num(k.volume) : <span className="text-faint">{k.volume === 0 ? "Few" : "-"}</span>}</td><td className="whitespace-nowrap">{WANTS[k.wants]}</td><td className="min-w-44"><Badge tone={tone}>{text}</Badge>{k.page && <span className="mt-1 block text-xs text-muted [overflow-wrap:anywhere]">{k.page}</span>}</td><td className="whitespace-nowrap text-muted">{FROM[k.source]}</td></tr>; })}</tbody></table></div>}</Card>
    </div>;
  })()}</Loaded>;
}

interface Checks { id: string; input: string; createdAt: string; data: { country: string; keywords: { keyword: string; position: number | null; top: { position: number; domain: string; url: string; title: string }[] }[] } }
/** The Google results RankPilot already looked at in its weekly check. */
export function CheckedResults() {
  const { site } = useSite(), q = useApi<Checks[]>(site ? `research?kind=content-gaps&site=${site}` : null);
  if (!site) return null;
  return <Loaded q={q}>{(l) => { const seen = new Set<string>(), rows = l.flatMap((r) => r.data.keywords.flatMap((k) => { if (seen.has(k.keyword)) return []; seen.add(k.keyword); return [{ ...k, at: r.createdAt }]; }));
    return <Card title={l[0] ? `Google results in ${l[0].data.country}` : undefined}>{!rows.length ? <Empty title="No results yet">RankPilot checks up to 8 of your keywords by itself every week.</Empty> : <div className="overflow-x-auto"><table className="table"><thead><tr><th>Keyword</th><th className="num">Your position</th><th>At the top of Google</th><th>Checked</th></tr></thead><tbody>{rows.map((k) => <tr key={k.keyword}><td className="min-w-44 font-medium">{k.keyword}</td><td className="num">{k.position ?? <span className="text-faint">Not on page one</span>}</td><td className="min-w-64"><span className="flex flex-wrap gap-x-4 gap-y-1">{k.top.slice(0, 5).map((t) => <a key={t.url} href={t.url} target="_blank" rel="noreferrer" title={t.title} className="hover:text-gold"><span className="text-faint">{t.position}</span> {t.domain}</a>)}</span></td><td className="whitespace-nowrap text-muted">{when(k.at)}</td></tr>)}</tbody></table></div>}</Card>; }}</Loaded>;
}
