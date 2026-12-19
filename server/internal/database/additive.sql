ALTER TABLE "itemFullText" ADD COLUMN IF NOT EXISTS "plainText" TEXT;
ALTER TABLE "itemFullText" ADD COLUMN IF NOT EXISTS tsv tsvector;
ALTER TABLE "itemFullText" ADD COLUMN IF NOT EXISTS "indexedAt" TEXT;
CREATE INDEX IF NOT EXISTS "itemFullText_tsv_gin" ON "itemFullText" USING GIN (tsv);
CREATE INDEX IF NOT EXISTS "itemCreators_creator_idx" ON "itemCreators"("creatorID");
