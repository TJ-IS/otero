WITH articles AS (
  SELECT j.title, /*year*/ AS year, /*pdf*/ AS pdf, ft.state='done' AS parsed
  FROM items i
  LEFT JOIN journals j USING (journal_id)
  LEFT JOIN "itemData" d ON d."itemID"=i."itemID" AND d."fieldID"=(SELECT "fieldID" FROM fields WHERE "fieldName"='date')
  LEFT JOIN "itemDataValues" v ON v."valueID"=d."valueID"
  LEFT JOIN "itemFullText" ft ON ft."itemID"=i."itemID"
  WHERE /*visible*/
)
SELECT coalesce(title,'') AS title, year, count(*)::int AS count,
       count(*) FILTER (WHERE pdf)::int AS pdf,
       count(*) FILTER (WHERE parsed)::int AS parsed
FROM articles GROUP BY 1,2 ORDER BY 2
