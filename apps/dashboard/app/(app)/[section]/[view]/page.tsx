"use client";
import { notFound, useParams } from "next/navigation";
import { useState } from "react";
import { ActivityLog } from "@/activity";
import { Changes } from "@/changes";
import { Writer } from "@/writer";
import { Issues } from "@/issues";
import { Gaps } from "@/gaps";
import { CheckedResults, KeywordPlan } from "@/keyword-plan";
import { GoogleIndex, VisitorDetails } from "@/google-index";
import { KeywordMap } from "@/keyword-map";
import { PlacementCheck } from "@/placement";
import { Switch } from "@/keywords-ui";
import { findLeaf } from "@/nav";
import { Analytics, Tracked } from "@/pages";
import { Research } from "@/research";
import { AgentConfig, AiModel, Backup, General, Policies, Security, Users } from "@/settings";
import { SeoOverview } from "@/seo-overview";
import { SeoTools } from "@/seo-tools";
import { TopCompetitors } from "@/today";
import { PageHeader } from "@/ui";
import { ServerView } from "@/view";

const issues = (...types: string[]) => <Issues types={types} />;
const both = (path: string, ...types: string[]) => <div className="space-y-8"><Issues types={types} /><ServerView path={path} /></div>;
/** RankPilot does the work by itself. Typing a keyword is only for the curious. */
const Own = ({ children }: { children: React.ReactNode }) => <details><summary className="cursor-pointer font-medium text-muted hover:text-text">Look up a keyword yourself (optional)</summary><div className="mt-4">{children}</div></details>;
const Keywords = () => { const [view, setView] = useState<"pages" | "place" | "list">("pages"); return <div className="space-y-5"><div className="flex flex-wrap items-center justify-between gap-3"><p className="max-w-2xl text-muted">{view === "pages" ? "One main keyword for each page, and the supporting keywords that belong in the same page." : view === "place" ? "Whether Google shows the right page of yours for each search, and which page should answer it instead." : "The keywords most worth your work, chosen every week from real Google searches. The best ones are tracked and used for new and better pages."}</p><Switch label="View" value={view} onChange={setView} items={[["pages", "By page"], ["place", "Right page?"], ["list", "Best keywords"]]} /></div>{view === "pages" ? <KeywordMap /> : view === "place" ? <PlacementCheck /> : <KeywordPlan />}</div>; };
/** Pages that are more than a table. Every other address in the menu is described by the API. */
const PAGES: Record<string, () => React.ReactNode> = {
  "seo/overview": () => <SeoOverview />,
  "keywords/research": () => <div className="space-y-8"><Keywords /><Own><Research kind="keywords" /></Own></div>, "keywords/tracked": () => <Tracked />,
  "competitors/websites": () => <div className="space-y-8"><TopCompetitors /><Research kind="competitors" /></div>, "competitors/keywords": () => <Research kind="competitor-keywords" />, "competitors/serp": () => <div className="space-y-8"><CheckedResults /><Own><Research kind="serp" /></Own></div>, "competitors/gaps": () => <Gaps />, "competitors/backlinks": () => <Research kind="backlink-compare" />,
  "technical/broken-links": () => issues("broken_link", "server_error", "unreachable", "link_to_redirect"),
  "technical/metadata": () => both("technical/metadata", "missing_title", "long_title", "missing_description", "missing_h1", "duplicate_title", "duplicate_description"),
  "technical/canonical": () => both("technical/canonical", "bad_canonical", "link_to_redirect", "no_https"),
  "technical/sitemaps": () => both("technical/sitemaps", "missing_sitemap", "orphan_page"),
  "technical/robots": () => both("technical/robots", "robots_blocks_site", "noindex"),
  "technical/structured-data": () => both("technical/structured-data", "invalid_schema"),
  "content/writer": () => <Writer />,
  "content/duplicate": () => issues("duplicate_title", "duplicate_description"),
  "links/backlinks": () => <Research kind="backlinks" />, "links/opportunities": () => <Research kind="backlink-opportunities" />, "links/monitoring": () => <Research kind="backlink-changes" />,
  "agents/configuration": () => <AgentConfig />,
  "issues/investigating": () => <Changes show={(c) => c.status === "preparing" || c.status === "pending"} empty="No AI is working on an issue right now" />,
  "github/changes": () => <Changes show={() => true} empty="No code changes yet. Open Issues & Fixes and press Let AI fix it." rollback />,
  "analytics/engagement": () => <div className="space-y-8"><Analytics view="engagement" /><VisitorDetails /><Analytics view="conversions" /></div>, "analytics/indexing": () => <GoogleIndex />, "analytics/adsense": () => <Analytics view="adsense" />,
  "system/seo-tools": () => <SeoTools />, "system/users": () => <Users />, "system/ai-model": () => <AiModel />, "system/policies": () => <Policies />, "system/security": () => <Security />, "system/backup": () => <Backup />, "system/general": () => <General />, "system/activity": () => <ActivityLog />,
};
export default function ViewPage() {
  const { section, view } = useParams<{ section: string; view: string }>();
  const path = `${section}/${view}`;
  const found = findLeaf(`/${path}`);
  if (!found) notFound();
  return <><PageHeader title={found.leaf.label} text={found.leaf.text} />{PAGES[path]?.() ?? <ServerView path={path} />}</>;
}
