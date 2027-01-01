CREATE TABLE "Article" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'article',
    "topic" TEXT NOT NULL,
    "keyword" TEXT,
    "page" TEXT,
    "points" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'writing',
    "stage" TEXT,
    "url" TEXT,
    "plan" JSONB,
    "draft" JSONB,
    "checks" JSONB NOT NULL DEFAULT '[]',
    "ai" TEXT,
    "error" TEXT,
    "changeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    CONSTRAINT "Article_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Article_websiteId_status_idx" ON "Article"("websiteId", "status");
ALTER TABLE "Article" ADD CONSTRAINT "Article_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
