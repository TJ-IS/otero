-- Keep the legacy ranking and identify the matching fields only after pagination.
CROSS JOIN LATERAL (
  SELECT i."itemID", coalesce(ft_hit."fulltextHit",false) AS body,
    array_remove(ARRAY[
      CASE WHEN fields_agg.fields->>'title' ILIKE /*like*/ THEN 'title' END,
      CASE WHEN fields_agg.fields->>'abstractNote' ILIKE /*like*/ THEN 'abstractNote' END,
      CASE WHEN EXISTS (
        SELECT FROM json_array_elements(creators_agg.creators) creator
        WHERE coalesce(creator->>'firstName','') || ' ' || coalesce(creator->>'lastName','') ILIKE /*like*/
      ) THEN 'creators' END,
      CASE WHEN fields_agg.fields->>'publicationTitle' ILIKE /*like*/ THEN 'publicationTitle' END,
      CASE WHEN fields_agg.fields->>'DOI' ILIKE /*like*/ THEN 'DOI' END,
      CASE WHEN ft_hit."fulltextHit" THEN 'fullText' END
    ], NULL) AS sources
) p
