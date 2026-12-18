WITH matched AS MATERIALIZED (
  SELECT i."itemID", i."dateModified", sh.priority, sh.body
  FROM items i /*joins*/ WHERE /*filters*/
), counts AS (
  SELECT count(*)::int AS _total, count(*) FILTER (WHERE priority > 1) AS metadata,
    -- For a known title, repeated stop words dominate ts_rank's pairwise
    -- distances. Keep the original tokens, ignoring stops only for scoring.
    -- Matching and excerpts always use the entire query.
    CASE WHEN bool_or(priority=7) THEN (
      SELECT plainto_tsquery('simple', coalesce(string_agg(token, ' ')
               FILTER (WHERE cardinality(lexemes)>0), /*q*/))
      FROM ts_debug('english', /*q*/)
    ) ELSE plainto_tsquery('simple', /*q*/) END AS rank_query
  FROM matched
), page_ids AS MATERIALIZED (
  SELECT m.*, counts._total,
    CASE WHEN m.priority=1 AND counts.metadata < /*offset*/::bigint + coalesce(/*limit*/::bigint, counts._total)
              AND counts._total > /*offset*/
         THEN (SELECT ts_rank(ft.tsv, counts.rank_query)
               FROM "itemFullText" ft WHERE ft."itemID"=m."itemID")
         ELSE 0::real END AS search_rank
  FROM matched m CROSS JOIN counts
  ORDER BY m.priority DESC, search_rank DESC, m."dateModified" /*dir*/, m."itemID" /*dir*/
  LIMIT /*limit*/ OFFSET /*offset*/
)
SELECT i.*, p._total, it."typeName" AS "itemTypeName",
       COALESCE(fields_agg.fields, '{}'::json) AS fields,
       COALESCE(creators_agg.creators, '[]'::json) AS creators
       /*snippet*/
FROM page_ids p JOIN items i USING ("itemID") /*hydrate*/
ORDER BY p.priority DESC, p.search_rank DESC, p."dateModified" /*dir*/, p."itemID" /*dir*/
