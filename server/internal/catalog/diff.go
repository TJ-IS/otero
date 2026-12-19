package catalog

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"
)

// Diff compares the published subset. Local aliases and ISSNs are additive.
func (c *Catalog) Diff(ctx context.Context, tx pgx.Tx) (json.RawMessage, error) {
	var report json.RawMessage
	err := tx.QueryRow(ctx, `
 WITH desired AS (
   SELECT j.*,ord FROM jsonb_array_elements($1) WITH ORDINALITY x(val,ord)
   CROSS JOIN LATERAL jsonb_to_record(val) j(title text,abbr text,publisher text,
     homepage text,status text,serial boolean,aliases jsonb,issns jsonb)
 ), editions AS (
   SELECT v.*,ord FROM jsonb_array_elements($2) WITH ORDINALITY x(val,ord)
   CROSS JOIN LATERAL jsonb_to_record(val) v(code text, version text,
     "from" date, "to" date, source text, members text[])
 ), changes AS (
   SELECT e.*,old.members old_members FROM editions e
   LEFT JOIN journal_list_versions v ON v.list_code=e.code AND v.label=e.version
   CROSS JOIN LATERAL (
     SELECT ARRAY(SELECT j.title FROM journal_list_members m JOIN journals j USING(journal_id)
        WHERE m.version_id=v.version_id ORDER BY m.position NULLS LAST,j.journal_id) members
   ) old
   WHERE (e."from",e."to",e.source,e.members) IS DISTINCT FROM
         (v.valid_from,v.valid_to,v.source_url,old.members)
 )
 SELECT json_build_object(
  'newJournals', ARRAY(SELECT d.title FROM desired d LEFT JOIN journals j USING(title)
                      WHERE j.journal_id IS NULL ORDER BY d.ord),
  'updatedJournals',ARRAY(SELECT d.title FROM desired d JOIN journals j USING(title)
    WHERE (d.abbr,d.publisher,d.status,d.serial) IS DISTINCT FROM
          (j.title_short,j.publisher,j.status,j.is_serial)
       OR d.homepage IS NOT NULL AND d.homepage IS DISTINCT FROM j.homepage_url
       OR EXISTS(SELECT jsonb_array_elements_text(d.aliases)
                 EXCEPT SELECT alias FROM journal_aliases WHERE journal_id=j.journal_id)
       OR EXISTS(SELECT issn,kind FROM jsonb_to_recordset(d.issns) n(issn text,kind text)
                 EXCEPT SELECT issn,kind FROM journal_issns WHERE journal_id=j.journal_id)
    ORDER BY d.ord),
  'pins', ARRAY(SELECT json_build_object('list_code',list_code,'pinned_label',pinned_label)
                FROM journal_lists WHERE pinned_label IS NOT NULL ORDER BY list_code),
  'versions',ARRAY(SELECT json_build_object('code',code,'version',version,'from',"from",'to',"to",
     'add',ARRAY(SELECT m FROM unnest(members) m WHERE NOT m=ANY(old_members)),
     'remove',ARRAY(SELECT m FROM unnest(old_members) m WHERE NOT m=ANY(members)))
    FROM changes ORDER BY ord))`, c.Journals, c.Versions).Scan(&report)
	return report, err
}
