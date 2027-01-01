import { Prisma } from "@prisma/client";
import { db } from "./db.ts";

// Parents come before children, so rows can be inserted in this order. Large data that is collected again automatically is left out.
const TABLES = ["User", "Setting", "GoogleConnection", "Website", "SyncState", "SearchDaily", "AnalyticsDaily", "AdsenseDaily", "TrackedKeyword", "CrawlRun", "Issue", "AgentRun", "Recommendation", "Report", "PageSpeed", "Research", "CodeChange", "Article", "Competitor", "ServiceIdea", "PageCheck", "AuditLog"] as const;
const delegate = (c: unknown, t: string) => (c as Record<string, { findMany(): Promise<object[]>; createMany(a: { data: object[] }): Promise<unknown>; deleteMany(): Promise<unknown> }>)[t[0].toLowerCase() + t.slice(1)];
const VERSION = 1;

export async function createBackup(): Promise<string> {
  const tables: Record<string, object[]> = {};
  for (const t of TABLES) tables[t] = await delegate(db, t).findMany();
  return JSON.stringify({ app: "rankpilot", version: VERSION, createdAt: new Date(), tables }, (_, v) => (typeof v === "bigint" ? v.toString() : v));
}

export async function restoreBackup(text: string) {
  let b: { app?: string; version?: number; tables?: Record<string, Record<string, unknown>[]> };
  try { b = JSON.parse(text); } catch { throw new Error("This is not a RankPilot backup file"); }
  if (b.app !== "rankpilot" || b.version !== VERSION || !b.tables) throw new Error("This is not a RankPilot backup file");
  const counts: Record<string, number> = {};
  await db.$transaction(async (tx) => {
    for (const t of [...TABLES].reverse()) await delegate(tx, t).deleteMany();
    for (const t of TABLES) {
      const json = Prisma.dmmf.datamodel.models.find((m) => m.name === t)!.fields.filter((f) => f.type === "Json" && !f.isRequired).map((f) => f.name);
      const rows = (b.tables![t] ?? []).map((r) => {
        const row = { ...r };
        for (const f of json) if (row[f] === null) delete row[f];
        if (t === "AuditLog") delete row.id;
        // Search details are not in the backup, so the next sync must collect the full history again.
        return row;
      }).filter((r) => t !== "SyncState" || r.source !== "gsc");
      for (let i = 0; i < rows.length; i += 1000) await delegate(tx, t).createMany({ data: rows.slice(i, i + 1000) });
      counts[t] = rows.length;
    }
  }, { timeout: 300_000 });
  return counts;
}
