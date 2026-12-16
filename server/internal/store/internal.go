package store

import (
	"context"
	"fmt"
)

// InternalOverview is the /api/stats/overview payload.
type InternalOverview struct {
	Overview
	TotalCreators  int `json:"totalCreators"`
	WithAttachment int `json:"withAttachment"`
}

func (s *Store) GetInternalOverviewStats(ctx context.Context) (*InternalOverview, error) {
	p := &queryParams{}
	return s.overview(ctx, journalPredicate(ctx, p, Filters{}), p)
}

// ItemTypeCount is one row of the item-type distribution.
type ItemTypeCount struct {
	ItemType string `json:"itemType"`
	Count    int    `json:"count"`
}

// GetItemTypeDistribution ports getItemTypeDistribution().
func (s *Store) GetItemTypeDistribution(ctx context.Context) ([]ItemTypeCount, error) {
	p := &queryParams{}
	extra := visiblePredicate(ctx, p)
	q := fmt.Sprintf(`
    SELECT it."typeName" AS "itemType", COUNT(*)::int AS count
    FROM items i
    JOIN "itemTypes" it ON it."itemTypeID" = i."itemTypeID"
    WHERE %s
    GROUP BY it."typeName"
    ORDER BY count DESC
  `, extra)

	rows, err := s.pool.Query(ctx, q, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]ItemTypeCount, 0, 8)
	for rows.Next() {
		var r ItemTypeCount
		if err := rows.Scan(&r.ItemType, &r.Count); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
