WITH matched AS MATERIALIZED (
  SELECT i."itemID", it."typeName" AS kind, coalesce(ft.state, 'idle') AS state,
    /*pdf*/ AS pdf,
    btrim(v.value)<>'' AS doi
  FROM items i JOIN "itemTypes" it USING("itemTypeID")
  LEFT JOIN "itemFullText" ft ON ft."itemID"=i."itemID"
  LEFT JOIN "itemData" d ON d."itemID"=i."itemID" AND d."fieldID"=(SELECT "fieldID" FROM fields WHERE "fieldName"='DOI')
  LEFT JOIN "itemDataValues" v ON v."valueID"=d."valueID"
  WHERE i.deleted=0 AND i."parentItemID" IS NULL AND /*journals*/
    AND (/*editor*/ OR it."typeName"<>'journalArticle' OR btrim(v.value)<>'')
), people AS (
  SELECT count(DISTINCT ic."creatorID") AS creators,
    count(DISTINCT ic."creatorID") FILTER (WHERE ct."creatorType"='author') AS authors
  FROM matched m JOIN "itemCreators" ic USING("itemID") JOIN "creatorTypes" ct USING("creatorTypeID")
)
SELECT count(*)::int AS "totalItems", (SELECT authors::int FROM people) AS "totalAuthors",
  count(*) FILTER (WHERE doi)::int AS "withDoi",
  count(*) FILTER (WHERE pdf)::int AS "withPdf",
  count(*) FILTER (WHERE state='done')::int AS "withMarkdown",
  json_build_object(
    'both', count(*) FILTER (WHERE pdf AND state='done'),
    'pdfOnly', count(*) FILTER (WHERE pdf AND state<>'done'),
    'fullTextOnly', count(*) FILTER (WHERE NOT pdf AND state='done'),
    'neither', count(*) FILTER (WHERE NOT pdf AND state<>'done')
  ) AS "resourceCounts",
  (SELECT creators::int FROM people) AS "totalCreators",
  (SELECT count(DISTINCT m."itemID")::int FROM matched m JOIN "itemAttachments" a ON a."parentItemID"=m."itemID") AS "withAttachment",
  coalesce((SELECT json_object_agg(state,n ORDER BY state COLLATE "C") FROM (SELECT state,count(*) n FROM matched GROUP BY state) states),'{}') AS "fulltext",
  coalesce((SELECT json_agg(types ORDER BY count DESC, "itemType") FROM (
    SELECT kind AS "itemType",count(*) AS count FROM matched GROUP BY kind
  ) types),'[]') AS "itemTypes"
FROM matched
