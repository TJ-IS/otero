CASE
  WHEN nullif(btrim(v.value), '') IS NULL THEN 0
  WHEN substring(v.value FROM '(1[5-9][0-9]{2}|20[0-9]{2})')::int <= extract(year FROM current_date)::int + 1
    THEN substring(v.value FROM '(1[5-9][0-9]{2}|20[0-9]{2})')::int
  ELSE -1
END
