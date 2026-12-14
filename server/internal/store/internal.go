package store

import (
	"context"
	"fmt"
	"strings"
)

// IncludeDeleted and TopLevelOnly let the internal API differ from the open one.
type internalOpts struct{}

// basketScopeSQL builds the editor-vs-public scope predicate used by the
// internal stats endpoints, mirroring basketScope() in statsRepo.js.
//
// When public is true the scope is "basket journal AND (not a journalArticle OR
// has a DOI)"; editors get TRUE (no restriction).
func (s *Store) basketScopeSQL(ids *SchemaIDs, p *queryParams, itemAlias string) string {
	if ids.PublicationTitle == 0 {
		return "TRUE"
	}
	jParam := p.add(ids.PublicationTitle)
	ph := make([]string, len(BasketJournals))
	for i, j := range BasketJournals {
		ph[i] = p.add(j)
	}
	where := []string{fmt.Sprintf(`EXISTS (
      SELECT 1 FROM "itemData" scope_d
      JOIN "itemDataValues" scope_v ON scope_v."valueID" = scope_d."valueID"
      WHERE scope_d."itemID" = %s."itemID"
        AND scope_d."fieldID" = %s
        AND scope_v.value IN (%s)
    )`, itemAlias, jParam, strings.Join(ph, ","))}

	// appendDoiRequiredForArticles
	if ids.JournalArticle != 0 {
		if ids.DOI == 0 {
			where = append(where, fmt.Sprintf(`%s."itemTypeID" <> %s`, itemAlias, p.add(ids.JournalArticle)))
		} else {
			typeParam := p.add(ids.JournalArticle)
			doiParam := p.add(ids.DOI)
			where = append(where, fmt.Sprintf(`(
    %s."itemTypeID" <> %s
    OR EXISTS (
      SELECT 1 FROM "itemData" doi_d
      JOIN "itemDataValues" doi_v ON doi_v."valueID" = doi_d."valueID"
      WHERE doi_d."itemID" = %s."itemID"
        AND doi_d."fieldID" = %s
        AND BTRIM(doi_v.value) <> ''
    )
  )`, itemAlias, typeParam, itemAlias, doiParam))
		}
	}
	return strings.Join(where, " AND ")
}

// InternalOverview is the /api/stats/overview payload.
type InternalOverview struct {
	TotalItems     int `json:"totalItems"`
	TotalCreators  int `json:"totalCreators"`
	JournalCount   int `json:"journalCount"`
	WithDoi        int `json:"withDoi"`
	WithAttachment int `json:"withAttachment"`
}

// GetInternalOverviewStats ports getOverviewStats().
func (s *Store) GetInternalOverviewStats(ctx context.Context, isEditor bool) (*InternalOverview, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	p := &queryParams{}
	extra := "TRUE"
	if !isEditor {
		extra = s.basketScopeSQL(ids, p, "i")
	}

	q := fmt.Sprintf(`
    SELECT
      (SELECT COUNT(*)::int
       FROM items i
       WHERE i.deleted = 0 AND i."parentItemID" IS NULL AND %s) AS "totalItems",
      (SELECT COUNT(DISTINCT ic."creatorID")::int
       FROM "itemCreators" ic
       JOIN items i ON i."itemID" = ic."itemID"
       WHERE i.deleted = 0 AND i."parentItemID" IS NULL AND %s) AS "totalCreators",
      (SELECT COUNT(*)::int
       FROM "itemData" d
       JOIN fields f ON f."fieldID" = d."fieldID" AND f."fieldName" = 'DOI'
       JOIN items i ON i."itemID" = d."itemID"
       WHERE i.deleted = 0 AND i."parentItemID" IS NULL AND %s) AS "withDoi",
      (SELECT COUNT(DISTINCT ia."parentItemID")::int
       FROM "itemAttachments" ia
       JOIN items i ON i."itemID" = ia."parentItemID"
       WHERE i.deleted = 0 AND i."parentItemID" IS NULL AND %s) AS "withAttachment"
  `, extra, extra, extra, extra)

	o := &InternalOverview{JournalCount: len(BasketJournals)}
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
func (s *Store) GetItemTypeDistribution(ctx context.Context, publicScope bool) ([]ItemTypeCount, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	p := &queryParams{}
	extra := "TRUE"
	if publicScope {
		extra = s.basketScopeSQL(ids, p, "i")
	}

	q := fmt.Sprintf(`
    SELECT it."typeName" AS "itemType", COUNT(*)::int AS count
    FROM items i
    JOIN "itemTypes" it ON it."itemTypeID" = i."itemTypeID"
    WHERE i.deleted = 0 AND i."parentItemID" IS NULL AND %s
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
