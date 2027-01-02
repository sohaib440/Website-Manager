import { Activity, ChartNoAxesCombined, BarChart3, CalendarCheck, Bot, Bug, ClipboardCheck, Code2, FileText, Gauge, Globe, KeyRound, LayoutDashboard, Link2, ListChecks, PenLine, Rocket, Search, Settings, Stethoscope, Swords, TrendingUp, Lightbulb, Network } from "lucide-react";

export interface Leaf { href: string; label: string; admin?: boolean; text?: string }
/** One menu item is one page. Its `items` are the tabs on that page. Only the settings are listed in the menu itself. */
export interface Section { id: string; label: string; icon: typeof Bot; items: Leaf[]; listed?: boolean }
/** `slug` becomes /section/slug. A slug that starts with "/" is an address of its own. */
const s = (id: string, label: string, icon: typeof Bot, items: [slug: string, label: string][]): Section => ({ id, label, icon, items: items.map(([slug, l]) => ({ href: slug.startsWith("/") ? slug : `/${id}/${slug}`, label: l })) });

/** Set up first, then control, then records and safety. `text` is the line under the page title. */
const SETTINGS: Leaf[] = ([
  ["general", "General Settings", "When the daily check starts, and whether RankPilot is running."],
  ["users", "Users & Permissions", "Who can open RankPilot, and what they can change."],
  ["seo-tools", "SEO Tools", "The services RankPilot gets its data from. Each one adds more to your reports."],
  ["ai-model", "AI Model Settings", "The AIs that study your websites and prepare fixes. Several can work at the same time."],
  ["policies", "Autonomy & Approval Policies", "What the AIs may do by themselves, and what waits for you."],
  ["notifications", "Notifications", "What needs your attention from the last 7 days."],
  ["security", "Security & Audit", "How RankPilot is protected, and which keys it holds."],
  ["activity", "Activity Logs", "What you, the agents and RankPilot did, newest first."],
  ["backup", "Backup & Recovery", "Keep a copy of your RankPilot data, or bring one back."],
] as const).map(([slug, label, text]) => ({ href: `/system/${slug}`, label, text }));

export const NAV: { label: string; sections: Section[] }[] = [
  { label: "Main", sections: [
    s("dashboard", "Dashboard", LayoutDashboard, [["/", "Dashboard"]]),
    s("today", "Today's Work", CalendarCheck, [["/today", "Today's Work"]]),
    s("structure", "Website Structure", Network, [["/structure", "Website Structure"]]),
    s("websites", "Websites", Globe, [["/websites", "Websites"]]),
  ] },
  { label: "SEO Intelligence", sections: [
    s("seo", "SEO Overview", BarChart3, [["overview", "SEO Overview"]]),
    s("keywords", "Keyword Intelligence", KeyRound, [["research", "Research"], ["tracked", "Tracked"], ["opportunities", "Opportunities"]]),
    s("rankings", "Rankings", TrendingUp, [["/rankings", "Rankings"]]),
    s("competitors", "Competitors", Swords, [["websites", "Websites"], ["keywords", "Keywords"], ["serp", "Google results"], ["gaps", "Content Gaps"], ["backlinks", "Backlinks"]]),
  ] },
  { label: "Website Optimization", sections: [
    s("technical", "Technical SEO", Stethoscope, [["crawling", "Crawling"], ["indexing", "Indexing"], ["broken-links", "Broken Links"], ["metadata", "Metadata"], ["canonical", "Canonical & Redirects"], ["sitemaps", "XML Sitemaps"], ["robots", "Robots.txt"], ["structured-data", "Structured Data"]]),
    s("content", "Content Intelligence", PenLine, [["writer", "Article Writer"], ["optimization", "Optimization"], ["opportunities", "Opportunities"], ["duplicate", "Duplicates"], ["missing", "Missing"], ["performance", "Performance"]]),
    s("links", "Link Intelligence", Link2, [["backlinks", "Backlinks"], ["opportunities", "Opportunities"], ["monitoring", "New and lost"]]),
    s("performance", "Performance", Gauge, [["/performance", "Performance"]]),
  ] },
  { label: "Autonomous AI", sections: [
    s("agents", "AI Agent Center", Bot, [["/agents", "All Agents"], ["active", "Working now"], ["configuration", "Configuration"], ["logs", "Activity"]]),
    s("tasks", "Task Management", ListChecks, [["all", "All"], ["running", "Running"], ["completed", "Completed"], ["failed", "Failed"], ["history", "History"]]),
    s("issues", "Issues & Fixes", Bug, [["/audits", "Open"], ["auto-fixed", "Fixed"], ["investigating", "Being fixed"], ["unresolved", "Unresolved"]]),
    s("growth", "Growth Intelligence", Lightbulb, [["opportunities", "Opportunities"], ["/recommendations", "Recommendations"]]),
  ] },
  { label: "Development & Deployment", sections: [
    s("github", "GitHub & Code Changes", Code2, [["repositories", "Repositories"], ["changes", "Code Changes"], ["branches", "Branches"], ["pulls", "Pull Requests"], ["builds", "Builds and tests"]]),
    s("deployments", "Deployments", Rocket, [["/deployments", "Deployments"]]),
  ] },
  { label: "Control Center", sections: [
    s("approvals", "Approvals", ClipboardCheck, [["/approvals", "Approvals"]]),
    s("results", "Results", ChartNoAxesCombined, [["/results", "Results"]]),
    s("analytics", "Analytics & Revenue", Activity, [["/analytics", "Google search"], ["indexing", "Pages in Google"], ["engagement", "Visitors"], ["adsense", "AdSense income"]]),
    s("reports", "Reports", FileText, [["/reports", "Reports"]]),
  ] },
  { label: "System", sections: [
    { id: "system", label: "Settings", icon: Settings, items: SETTINGS, listed: true },
  ] },
];
export const SearchIcon = Search;
export const findLeaf = (path: string) => { for (const g of NAV) for (const sec of g.sections) for (const l of sec.items) if (l.href === path) return { section: sec, leaf: l }; return null; };
