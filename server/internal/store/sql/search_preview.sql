, array_to_json(p.sources) AS "matchedFields",
  CASE WHEN 'abstractNote'=ANY(p.sources) THEN (
    -- The default search matches substrings (e.g. algorithm in algorithms).
    -- A token-only headline would silently return the start of the abstract.
    SELECT CASE WHEN /*literal*/ IS NOT NULL THEN
        btrim(substr(note, greatest(1, strpos(lower(note), lower(/*literal*/)) - 90), 240))
      ELSE
        -- For a split match, show the tokens present in the abstract. The
        -- phrase operator stays intact. Only the excerpt uses this query.
        left(regexp_replace(ts_headline('simple', note,
          CASE WHEN 'title'=ANY(p.sources) THEN replace((/*query*/)::text, ' & ', ' | ')::tsquery
               ELSE /*query*/ END,
          'MaxFragments=1, MaxWords=24, MinWords=5'), '</?b>', '', 'g'), 240)
      END
    FROM (SELECT regexp_replace(fields_agg.fields->>'abstractNote', '</?[[:alpha:]][^>]*>', ' ', 'g') AS note) n
  ) WHEN p.body THEN (
    SELECT left(regexp_replace(ts_headline('simple', ft."plainText", /*query*/,
      'MaxFragments=1, MaxWords=24, MinWords=5'), '</?b>', '', 'g'), 240)
    FROM "itemFullText" ft WHERE ft."itemID"=p."itemID" AND ft.state='done'
  ) END AS preview
