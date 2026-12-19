SELECT ft."itemID", 1 AS priority, true AS body, ARRAY['fullText'] AS sources
FROM "itemFullText" ft
WHERE ft.state='done' AND ft.tsv @@ (SELECT /*query*/)
