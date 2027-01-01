ALTER TABLE "Website" ADD COLUMN "servicesCheckedAt" TIMESTAMP(3);
ALTER TABLE "Article" ADD COLUMN "reason" TEXT;
CREATE TABLE "Competitor" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "searches" JSONB NOT NULL DEFAULT '[]',
    "links" JSONB NOT NULL DEFAULT '[]',
    "known" JSONB NOT NULL DEFAULT '[]',
    "sitemapRead" BOOLEAN NOT NULL DEFAULT false,
    "newPages" JSONB NOT NULL DEFAULT '[]',
    "error" TEXT,
    "foundAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedAt" TIMESTAMP(3),
    CONSTRAINT "Competitor_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Competitor_websiteId_domain_key" ON "Competitor"("websiteId", "domain");
ALTER TABLE "Competitor" ADD CONSTRAINT "Competitor_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "ServiceIdea" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "search" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "needs" TEXT NOT NULL,
    "points" JSONB NOT NULL DEFAULT '[]',
    "seenOn" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'asked',
    "articleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    CONSTRAINT "ServiceIdea_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ServiceIdea_websiteId_status_idx" ON "ServiceIdea"("websiteId", "status");
ALTER TABLE "ServiceIdea" ADD CONSTRAINT "ServiceIdea_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
