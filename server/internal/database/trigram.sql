CREATE INDEX IF NOT EXISTS "creators_name_trgm_idx" ON creators USING GIN ((COALESCE("firstName",'') || ' ' || COALESCE("lastName",'')) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "creators_lastName_trgm_idx" ON creators USING GIN ("lastName" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "itemDataValues_value_trgm_idx" ON "itemDataValues" USING GIN (value gin_trgm_ops);
DROP INDEX IF EXISTS "itemDataValues_short_trgm_idx";
