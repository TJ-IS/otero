WITH records AS (
  SELECT regexp_replace(btrim(dv.value, E' \t\r\n'), '^(https?://(dx[.])?doi[.]org/|doi:\s*)', '', 'i') AS doi,
         /*year*/ AS year, /*pdf*/ AS pdf
  FROM items i
  JOIN "itemData" dd ON dd."itemID"=i."itemID" AND dd."fieldID"=(SELECT "fieldID" FROM fields WHERE "fieldName"='DOI')
  JOIN "itemDataValues" dv ON dv."valueID"=dd."valueID"
  LEFT JOIN "itemData" d ON d."itemID"=i."itemID" AND d."fieldID"=(SELECT "fieldID" FROM fields WHERE "fieldName"='date')
  LEFT JOIN "itemDataValues" v ON v."valueID"=d."valueID"
  WHERE i.deleted=0 AND i."parentItemID" IS NULL AND /*journals*/
), missing AS (
  -- A PDF on any copy in the journal covers the DOI. Keep the latest usable
  -- year for duplicates and retain undated records under year zero.
  SELECT min(doi COLLATE "C") AS doi, greatest(0, max(year)) AS year
  FROM records WHERE doi <> ''
  GROUP BY lower(doi) HAVING NOT bool_or(pdf)
)
SELECT year, array_agg(doi ORDER BY doi) AS dois
FROM missing GROUP BY year ORDER BY year DESC
