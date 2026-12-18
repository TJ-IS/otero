, p.body AS "fulltextHit",
  CASE WHEN p.priority=1 THEN (
    SELECT regexp_replace(ts_headline('simple', ft."plainText", plainto_tsquery('simple', /*q*/),
      'MaxFragments=2, MaxWords=25, MinWords=5, FragmentDelimiter= … '), '</?b>', '', 'g')
    FROM "itemFullText" ft WHERE ft."itemID"=p."itemID" AND ft.state='done'
  ) END AS "fulltextSnippet"
