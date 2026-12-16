package store

import (
	"context"
	"fmt"
)

// InternalOverview is the /api/stats/overview payload.
type InternalOverview struct {
	TotalItems     int `json:"totalItems"`
	TotalCreators  int `json:"totalCreators"`
	JournalCount   int `json:"journalCount"`
	WithDoi        int `json:"withDoi"`
	WithAttachment int `json:"withAttachment"`
}

// GetInternalOverviewStats ports getOverviewStats().
func (s *Store) GetInternalOverviewStats(ctx context.Context) (*InternalOverview, error) {
	p := &queryParams{}
	extra := visiblePredicate(ctx, p)
	q := fmt.Sprintf(`
    SELECT
      (SELECT COUNT(*)::int
       FROM items i
       WHERE %s) AS "totalItems",
      (SELECT COUNT(DISTINCT ic."creatorID")::int
       FROM "itemCreators" ic
       JOIN items i ON i."itemID" = ic."itemID"
       WHERE %s) AS "totalCreators",
      (SELECT COUNT(*)::int
       FROM "itemData" d
       JOIN fields f ON f."fieldID" = d."fieldID" AND f."fieldName" = 'DOI'
       JOIN items i ON i."itemID" = d."itemID"
       WHERE %s) AS "withDoi",
      (SELECT COUNT(DISTINCT ia."parentItemID")::int
       FROM "itemAttachments" ia
       JOIN items i ON i."itemID" = ia."parentItemID"
       WHERE %s) AS "withAttachment"
  `, extra, extra, extra, extra)

	o := &InternalOverview{JournalCount: CurrentScope(ctx).JournalCount}
	if err := s.pool.QueryRow(ctx, q, p.values...).Scan(
		&o.TotalItems, &o.TotalCreators, &o.WithDoi, &o.WithAttachment); err != nil {
		return nil, err
	}
	return o, nil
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
