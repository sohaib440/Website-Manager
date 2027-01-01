CREATE TABLE "PageCheck" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT,
    "words" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    "parts" JSONB NOT NULL,
    "keyword" TEXT NOT NULL,
    "verdict" TEXT NOT NULL,
    "problems" JSONB NOT NULL DEFAULT '[]',
    "missing" JSONB NOT NULL DEFAULT '[]',
    "ai" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PageCheck_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PageCheck_websiteId_path_key" ON "PageCheck"("websiteId", "path");
ALTER TABLE "PageCheck" ADD CONSTRAINT "PageCheck_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
