import path from "node:path";
import type { NextConfig } from "next";

// The API port is fixed at build time, so read it from the shared .env file.
try { process.loadEnvFile(path.resolve(process.cwd(), "../../.env")); } catch { /* defaults apply */ }

const config: NextConfig = {
  turbopack: { root: path.resolve(process.cwd(), "../..") },
  allowedDevOrigins: ["127.0.0.1"],
  poweredByHeader: false,
  devIndicators: false,
  // Some AIs need more than the default 30 seconds to answer a connection test.
  experimental: { proxyTimeout: 120_000 },
  rewrites: async () => [{ source: "/api/:path*", destination: `http://127.0.0.1:${process.env.API_PORT ?? 4100}/api/:path*` }],
  // These used to be separate pages. Each group is on one page now.
  redirects: async () => [
    ...["groups", "health"].map((x) => ({ source: `/websites/${x}`, destination: "/websites", permanent: false })),
    { source: "/approvals/pending", destination: "/approvals", permanent: false },
    { source: "/approvals/history", destination: "/approvals?show=all", permanent: false },
    { source: "/approvals/:show(approved|rejected)", destination: "/approvals?show=:show", permanent: false },
    ...[["content/audit", "pages"], ["keywords/mapping", "pages"], ["links/internal", "pages"], ["keywords/cannibalization", "clashes"]].map(([x, tab]) => ({ source: `/${x}`, destination: `/structure?tab=${tab}`, permanent: false })),
    { source: "/analytics/:view(organic|search)", destination: "/analytics", permanent: false },
    { source: "/analytics/conversions", destination: "/analytics/engagement", permanent: false },
    // An address of a menu item without a tab opens the first tab.
    ...[["seo", "overview"], ["keywords", "research"], ["competitors", "websites"], ["technical", "crawling"], ["content", "writer"], ["links", "backlinks"], ["tasks", "all"], ["growth", "opportunities"], ["github", "repositories"]].map(([x, tab]) => ({ source: `/${x}`, destination: `/${x}/${tab}`, permanent: false })),
    { source: "/issues", destination: "/audits", permanent: false },
    { source: "/rankings/:x(overview|history)", destination: "/rankings", permanent: false },
    { source: "/rankings/:show(drops|opportunities)", destination: "/rankings?show=:show", permanent: false },
    { source: "/performance/:x(vitals|speed|images|mobile)", destination: "/performance", permanent: false },
    { source: "/deployments/:x(overview|history|failed|rollbacks)", destination: "/deployments", permanent: false },
    { source: "/reports/daily", destination: "/reports", permanent: false },
    { source: "/reports/:show(weekly|monthly|custom)", destination: "/reports?show=:show", permanent: false },
    { source: "/system", destination: "/system/general", permanent: false },
    { source: "/integrations/:tool", destination: "/system/seo-tools?tool=:tool", permanent: false },
  ],
  headers: async () => [{ source: "/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "same-origin" }] }],
};
export default config;
