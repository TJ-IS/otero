FROM "itemAttachments" a
JOIN items attachment ON attachment."itemID" = a."itemID" AND attachment.deleted = 0
WHERE a."parentItemID" IS NOT NULL AND btrim(a.path) <> ''
  AND (lower(a."contentType") LIKE '%pdf%' OR lower(a.path) LIKE '%.pdf')
