WITH dates AS (
  SELECT d."valueID", count(*) AS n
  FROM items i
  LEFT JOIN "itemData" d ON d."itemID" = i."itemID" AND d."fieldID" = (SELECT "fieldID" FROM fields WHERE "fieldName"='date')
  WHERE /*visible*/
  GROUP BY d."valueID"
)
SELECT /*year*/ AS year, sum(n)::int AS count
FROM dates LEFT JOIN "itemDataValues" v USING("valueID")
GROUP BY 1 ORDER BY 1
