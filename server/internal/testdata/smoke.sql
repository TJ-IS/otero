-- Disposable CI database only. Keep an article and author available for SSR navigation.
BEGIN;
INSERT INTO items ("itemTypeID", key)
SELECT "itemTypeID", 'SMOKE001' FROM "itemTypes" WHERE "typeName" = 'journalArticle'
ON CONFLICT (key) DO NOTHING;

CREATE TEMP TABLE smoke_fields (name text, value text) ON COMMIT DROP;
INSERT INTO smoke_fields VALUES
  ('title', 'Reader test article'),
  ('publicationTitle', 'MIS Quarterly'),
  ('DOI', '10.9999/otero-reader'),
  ('date', '2021');

INSERT INTO "itemDataValues" (value) SELECT value FROM smoke_fields ON CONFLICT DO NOTHING;
INSERT INTO "itemData" ("itemID", "fieldID", "valueID")
SELECT i."itemID", f."fieldID", v."valueID"
FROM smoke_fields s JOIN fields f ON f."fieldName" = s.name
JOIN "itemDataValues" v USING (value)
CROSS JOIN items i WHERE i.key = 'SMOKE001'
ON CONFLICT DO NOTHING;

WITH author AS (
  INSERT INTO creators ("firstName", "lastName")
  SELECT 'Ada', 'Example' WHERE NOT EXISTS (
    SELECT FROM "itemCreators" JOIN items USING ("itemID") WHERE key = 'SMOKE001'
  )
  RETURNING "creatorID"
)
INSERT INTO "itemCreators" ("itemID", "creatorID", "creatorTypeID")
SELECT i."itemID", a."creatorID", t."creatorTypeID"
FROM author a CROSS JOIN items i CROSS JOIN "creatorTypes" t
WHERE i.key = 'SMOKE001' AND t."creatorType" = 'author';
COMMIT;
