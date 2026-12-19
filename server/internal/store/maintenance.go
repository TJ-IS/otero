package store

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// JobKeys materializes a stable work list before any writes can change membership.
func (s *Store) JobKeys(ctx context.Context, action, kind string, keys []string, limit int, force bool) ([]string, error) {
	const base = `SELECT i.key FROM items i JOIN "itemTypes" t USING("itemTypeID")
 LEFT JOIN "itemFullText" ft USING("itemID")
 LEFT JOIN LATERAL (SELECT v.value doi FROM "itemData" d JOIN fields f USING("fieldID")
  JOIN "itemDataValues" v USING("valueID") WHERE d."itemID"=i."itemID" AND f."fieldName"='DOI') ref ON true
 WHERE i.deleted=0 AND i."parentItemID" IS NULL AND ($1='' OR t."typeName"=$1)
 AND ($2::text[] IS NULL OR i.key=ANY($2)) AND `
	const basket = `i.journal_id IN (SELECT journal_id FROM catalog_members WHERE scope='ais')`
	var filter string
	switch action {
	case "parse-all":
		filter = "true"
	case "index":
		filter = `ft.state='done' AND ft."markdownPath" IS NOT NULL`
		if !force {
			filter += " AND ft.tsv IS NULL"
		}
	case "enrich":
		filter = "trim(ref.doi)<>''"
	case "extract":
		filter = "ft.state='done' AND i.journal_id IS NULL"
	case "repair-doi":
		filter = "ft.state='done' AND (i.journal_id IS NULL OR coalesce(trim(ref.doi),'')='' OR ref.doi ~ '/[12][0-9]{2}$')"
	case "abstracts":
		filter = basket + " AND ft.state='done'"
	case "repair":
		filter = basket
	default:
		return nil, fmt.Errorf("unknown operation %q", action)
	}
	rows, err := s.pool.Query(ctx, base+filter+` ORDER BY i."itemID" LIMIT NULLIF($3::int,0)`, kind, keys, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

func (s *Store) IndexText(ctx context.Context, key, path, text string, force bool) error {
	tag, err := s.pool.Exec(ctx, `UPDATE "itemFullText" f SET "plainText"=$1,tsv=to_tsvector('simple',$1),"indexedAt"=$2
 FROM items i WHERE i."itemID"=f."itemID" AND i.key=$3 AND f.state='done' AND f."markdownPath"=$4
 AND ($5 OR f.tsv IS NULL)`, text, nowUTC(), key, path, force)
	if err == nil && tag.RowsAffected() == 0 {
		return fmt.Errorf("document changed during indexing: %s", key)
	}
	return err
}

func (s *Store) QueueStatus(ctx context.Context) ([]FullTextRow, error) {
	rows, err := s.pool.Query(ctx, `SELECT i.key,f.state,coalesce(f."modelVersion",''),coalesce(f."errMsg",'')
 FROM "itemFullText" f JOIN items i USING("itemID") ORDER BY f."dateModified" DESC`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (FullTextRow, error) {
		var r FullTextRow
		err := row.Scan(&r.ItemKey, &r.State, &r.ModelVersion, &r.ErrMsg)
		return r, err
	})
}
