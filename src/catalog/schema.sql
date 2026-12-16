-- The v7 and v10 deployments already have some or all of these columns.
ALTER TABLE items ADD COLUMN IF NOT EXISTS journal_id integer;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'items'::regclass AND c.confrelid = 'journals'::regclass
      AND c.contype = 'f' AND a.attname = 'journal_id'
  ) THEN
    ALTER TABLE items ADD FOREIGN KEY (journal_id) REFERENCES journals(journal_id);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS items_journal_idx ON items(journal_id);
ALTER TABLE journal_list_members ADD COLUMN IF NOT EXISTS position integer;
ALTER TABLE journal_lists ADD COLUMN IF NOT EXISTS pinned_label text;

-- Pinning a previous edition leaves the published validity dates intact.
CREATE OR REPLACE VIEW catalog_members AS
SELECT lower(l.list_code) AS scope, l.name, v.label, v.source_url, v.version_id,
       m.position, m.journal_id
FROM journal_lists l JOIN journal_list_versions v USING (list_code)
JOIN journal_list_members m USING (version_id)
WHERE CASE WHEN l.pinned_label IS NULL THEN v.valid_to IS NULL ELSE v.label=l.pinned_label END;

CREATE OR REPLACE FUNCTION catalog_name(text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT trim(regexp_replace(replace(lower($1), '&', ' and '), '[[:punct:][:space:]]+', ' ', 'g'))
$$;

-- Compute the same candidate set for the CLI and the two application writers.
-- A title and ISSN pointing to different journals require manual review.
CREATE OR REPLACE VIEW catalog_matches AS
WITH names AS (
  SELECT catalog_name(title) AS key, journal_id FROM journals
  UNION SELECT catalog_name(alias), journal_id FROM journal_aliases
), candidates AS (
  SELECT d."itemID", names.journal_id
  FROM "itemData" d JOIN fields f USING ("fieldID") JOIN "itemDataValues" v USING ("valueID")
  JOIN names ON names.key = catalog_name(v.value)
  WHERE f."fieldName"='publicationTitle'
  UNION ALL
  SELECT d."itemID", j.journal_id
  FROM "itemData" d JOIN fields f USING ("fieldID") JOIN "itemDataValues" v USING ("valueID")
  CROSS JOIN LATERAL regexp_matches(upper(v.value), '\m([0-9]{4})[- ]?([0-9]{3}[0-9X])\M', 'g') AS parts
  JOIN journal_issns j ON j.issn = parts[1] || '-' || parts[2]
  WHERE f."fieldName"='ISSN'
)
SELECT "itemID", min(journal_id) AS candidate, min(journal_id) <> max(journal_id) AS conflict
FROM candidates GROUP BY "itemID";

CREATE OR REPLACE FUNCTION catalog_sync_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_id integer := coalesce(NEW."itemID", OLD."itemID");
  matched integer;
BEGIN
  IF TG_OP='UPDATE' AND NEW."valueID"=OLD."valueID" THEN RETURN NULL; END IF;
  IF EXISTS (SELECT FROM fields WHERE "fieldID" = coalesce(NEW."fieldID", OLD."fieldID")
             AND "fieldName" IN ('publicationTitle','ISSN')) THEN
    SELECT candidate INTO matched FROM catalog_matches WHERE "itemID" = target_id AND NOT conflict;
    UPDATE items SET journal_id=matched WHERE "itemID"=target_id AND "parentItemID" IS NULL
      AND journal_id IS DISTINCT FROM matched;
  END IF;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER catalog_sync_journal AFTER INSERT OR UPDATE OF "valueID" OR DELETE
ON "itemData" FOR EACH ROW EXECUTE FUNCTION catalog_sync_journal();
