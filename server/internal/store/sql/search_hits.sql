-- One row per paper. Keep the body hit independent of the best metadata match.
SELECT hit."itemID", max(hit.priority) AS priority, bool_or(hit.priority=1) AS body,
  array_remove(ARRAY[
    CASE WHEN bool_or(hit.priority IN (6,7)) THEN 'title' END,
    CASE WHEN bool_or(hit.priority=4) THEN 'abstractNote' END,
    CASE WHEN bool_or(hit.priority=5) THEN 'creators' END,
    CASE WHEN bool_or(hit.priority=3) THEN 'publicationTitle' END,
    CASE WHEN bool_or(hit.priority IN (2,8)) THEN 'DOI' END,
    CASE WHEN bool_or(hit.priority=1) THEN 'fullText' END
  ], NULL) AS sources
FROM (
  SELECT ft."itemID", 1 AS priority
  FROM "itemFullText" ft
  -- Compute the query once as an InitPlan. For common terms this helps
  -- PostgreSQL choose GIN instead of decompressing every stored tsvector.
  WHERE ft.state='done' AND ft.tsv @@ (SELECT plainto_tsquery('simple', /*q*/))
  UNION ALL
  SELECT d."itemID", CASE d."fieldID"
    WHEN /*title*/ THEN CASE WHEN lower(btrim(v.value))=lower(/*q*/) THEN 7 ELSE 6 END
    WHEN /*abstract*/ THEN 4
    WHEN /*journal*/ THEN 3
    WHEN /*doi*/ THEN CASE WHEN lower(regexp_replace(btrim(v.value), '^https?://(dx[.])?doi[.]org/', '', 'i'))=lower(/*normalizedDOI*/) THEN 8 ELSE 2 END
  END
  FROM "itemData" d JOIN "itemDataValues" v USING ("valueID")
  WHERE d."fieldID" IN (/*title*/, /*abstract*/, /*journal*/, /*doi*/)
    AND v.value ILIKE /*like*/
  UNION ALL
  SELECT ic."itemID", 5
  FROM "itemCreators" ic JOIN creators c USING ("creatorID")
  WHERE (COALESCE(c."firstName", '') || ' ' || COALESCE(c."lastName", '')) ILIKE /*like*/
  UNION ALL
  -- A trigram prefilter keeps normalization off the full EAV table.
  SELECT d."itemID", 7
  FROM "itemData" d JOIN "itemDataValues" v USING ("valueID")
  WHERE d."fieldID"=/*title*/ AND v.value ILIKE /*titleLike*/ ESCAPE ''
    AND lower(btrim(regexp_replace(v.value, '[[:space:]]+', ' ', 'g')))=lower(/*normalizedTitle*/)
  UNION ALL
  SELECT d."itemID", 8
  FROM "itemData" d JOIN "itemDataValues" v USING ("valueID")
  WHERE d."fieldID"=/*doi*/ AND v.value ILIKE /*doiLike*/ ESCAPE ''
    AND lower(regexp_replace(btrim(v.value), '^https?://(dx[.])?doi[.]org/', '', 'i'))=lower(/*normalizedDOI*/)
) hit GROUP BY hit."itemID"
