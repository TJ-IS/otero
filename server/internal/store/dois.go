package store

import (
	"context"
)

// AllItemDois returns every DOI from non-deleted top-level items. The Merkle
// tree normalizes and de-duplicates them.
func (s *Store) AllItemDois(ctx context.Context) ([]string, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	if ids.DOI == 0 {
		return []string{}, nil
	}
	p := &queryParams{values: []any{ids.DOI}}
	rows, err := s.pool.Query(ctx, `
      SELECT v.value
      FROM "itemData" d
      JOIN "itemDataValues" v ON v."valueID"=d."valueID"
      JOIN items i ON i."itemID"=d."itemID"
      WHERE d."fieldID"=$1 AND `+visiblePredicate(ctx, p), p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var doi string
		if err := rows.Scan(&doi); err != nil {
			return nil, err
		}
		out = append(out, doi)
	}
	return out, rows.Err()
}
