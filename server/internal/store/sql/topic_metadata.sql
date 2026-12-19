-- One indexed substring probe narrows the candidates before tokenization.
-- Recheck both fields using the same dictionary as the body index.
WITH terms AS (
  SELECT /*query*/ AS query, tsvector_to_array(to_tsvector('simple', /*q*/)) AS words
), candidates AS (
  SELECT DISTINCT d."itemID"
  FROM "itemDataValues" v JOIN "itemData" d USING ("valueID")
  WHERE d."fieldID" IN (/*title*/, /*abstract*/)
    AND v.value ILIKE (SELECT '%' || word || '%' FROM terms, unnest(words) word
                       ORDER BY length(word) DESC LIMIT 1) ESCAPE ''
), vectors AS MATERIALIZED (
  SELECT c."itemID",
    to_tsvector('simple', coalesce(max(v.value) FILTER (WHERE d."fieldID"=/*title*/), '')) AS title,
    to_tsvector('simple', coalesce(max(v.value) FILTER (WHERE d."fieldID"=/*abstract*/), '')) AS abstract
  FROM candidates c JOIN "itemData" d USING ("itemID") JOIN "itemDataValues" v USING ("valueID")
  WHERE d."fieldID" IN (/*title*/, /*abstract*/)
  GROUP BY c."itemID"
), hits AS (
  SELECT "itemID",
    CASE WHEN /*phrase*/ THEN title @@ query ELSE tsvector_to_array(title) && words END AS in_title,
    CASE WHEN /*phrase*/ THEN abstract @@ query ELSE tsvector_to_array(abstract) && words END AS in_abstract
  FROM vectors CROSS JOIN terms
  WHERE CASE WHEN /*phrase*/ THEN title @@ query OR abstract @@ query
             ELSE (title || abstract) @@ query END
)
SELECT "itemID", CASE WHEN in_title THEN 6 ELSE 4 END AS priority, false AS body,
  array_remove(ARRAY[CASE WHEN in_title THEN 'title' END, CASE WHEN in_abstract THEN 'abstractNote' END], NULL) AS sources
FROM hits
