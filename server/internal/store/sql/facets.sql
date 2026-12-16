WITH matched AS MATERIALIZED (
  SELECT i."itemID", i."itemTypeID", i.journal_id,
    btrim(dv.value)<>'' AS doi, ft.state='done' AS parsed
  FROM items i
  LEFT JOIN "itemFullText" ft ON ft."itemID"=i."itemID"
  LEFT JOIN "itemData" doi_d ON doi_d."itemID"=i."itemID" AND doi_d."fieldID"=(SELECT "fieldID" FROM fields WHERE "fieldName"='DOI')
  LEFT JOIN "itemDataValues" dv ON dv."valueID"=doi_d."valueID"
  WHERE /*filters*/
    AND (i."itemTypeID" IS DISTINCT FROM (SELECT "itemTypeID" FROM "itemTypes" WHERE "typeName"='journalArticle') OR btrim(dv.value)<>'')
),
field_rows AS (
  SELECT COALESCE(json_agg(json_build_object('field', field, 'value', value, 'count', count)), '[]'::json) AS rows
  FROM (
    SELECT 'date' AS field, (/*year*/)::text AS value, sum(d.n)::int AS count
    FROM (
      SELECT d."valueID",count(*) n FROM matched i
      LEFT JOIN "itemData" d ON d."itemID"=i."itemID" AND d."fieldID"=(SELECT "fieldID" FROM fields WHERE "fieldName"='date')
      GROUP BY d."valueID"
    ) d LEFT JOIN "itemDataValues" v USING("valueID")
    GROUP BY 2
    UNION ALL SELECT 'publicationTitle', j.title, count(*)::int FROM matched i JOIN journals j USING(journal_id) GROUP BY j.title
  ) t
),
type_rows AS (
  SELECT COALESCE(
    json_agg(json_build_object('value', value, 'count', count) ORDER BY count DESC, value ASC),
    '[]'::json
  ) AS rows
  FROM (
    SELECT it."typeName" AS value, COUNT(*)::int AS count
    FROM matched i
    JOIN "itemTypes" it ON it."itemTypeID" = i."itemTypeID"
    GROUP BY it."typeName"
  ) t
),
availability AS (
  SELECT json_build_object(
    'withDoi', COUNT(*) FILTER (WHERE i.doi),
    'withPdf', COUNT(*) FILTER (WHERE /*pdf*/),
    'withMarkdown', COUNT(*) FILTER (WHERE i.parsed)
  ) AS obj
  FROM matched i
)
SELECT field_rows.rows AS "fieldRows",
       type_rows.rows AS "typeRows",
       availability.obj AS availability
FROM field_rows, type_rows, availability
