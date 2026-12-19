-- Disposable CI database only. Keep two articles and an author available for SSR navigation.
BEGIN;
INSERT INTO items ("itemTypeID", key)
SELECT "itemTypeID", sample.key
FROM "itemTypes" CROSS JOIN (VALUES ('SMOKE001'), ('SMOKE002')) sample(key)
WHERE "typeName" = 'journalArticle'
ON CONFLICT (key) DO NOTHING;

CREATE TEMP TABLE smoke_fields (key text, name text, value text) ON COMMIT DROP;
INSERT INTO smoke_fields VALUES
  ('SMOKE002', 'title', 'Second reader test'),
  ('SMOKE002', 'publicationTitle', 'Information Systems Research'),
  ('SMOKE002', 'DOI', '10.9999/otero-second'),
  ('SMOKE002', 'date', '2022'),
  ('SMOKE001', 'title', 'Reader test article'),
  ('SMOKE001', 'publicationTitle', 'MIS Quarterly'),
  ('SMOKE001', 'DOI', '10.9999/otero-reader'),
  ('SMOKE001', 'date', '2021');

INSERT INTO "itemDataValues" (value) SELECT value FROM smoke_fields ON CONFLICT DO NOTHING;
INSERT INTO "itemData" ("itemID", "fieldID", "valueID")
SELECT i."itemID", f."fieldID", v."valueID"
FROM smoke_fields s JOIN fields f ON f."fieldName" = s.name
JOIN "itemDataValues" v USING (value)
JOIN items i ON i.key = s.key
ON CONFLICT DO NOTHING;

WITH author AS (
  INSERT INTO creators ("firstName", "lastName")
  SELECT 'Ada', 'Example' WHERE NOT EXISTS (
    SELECT FROM creators WHERE "firstName"='Ada' AND "lastName"='Example'
  )
  RETURNING "creatorID"
), person AS (
  SELECT "creatorID" FROM author
  UNION ALL
  SELECT "creatorID" FROM creators WHERE "firstName"='Ada' AND "lastName"='Example'
  LIMIT 1
)
INSERT INTO "itemCreators" ("itemID", "creatorID", "creatorTypeID")
SELECT i."itemID", a."creatorID", t."creatorTypeID"
FROM person a CROSS JOIN items i CROSS JOIN "creatorTypes" t
WHERE i.key IN ('SMOKE001','SMOKE002') AND t."creatorType" = 'author'
ON CONFLICT DO NOTHING;
COMMIT;
