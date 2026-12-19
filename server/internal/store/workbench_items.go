package store

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
)

// GetInternalItemByKey loads an item regardless of visibility. The handler is
// responsible for hideFromPublic.
func (s *Store) GetInternalItemByKey(ctx context.Context, key string) (*ItemJSON, error) {
	return s.loadItemDetail(ctx, "i.key = $1", key)
}

// InternalItemVisible applies hideFromPublic().
func InternalItemVisible(ctx context.Context, item *ItemJSON, isEditor bool) bool {
	if item == nil {
		return false
	}
	scope := CurrentScope(ctx)
	if isEditor && scope.Maintenance() {
		return true
	}
	if item.Deleted || item.ParentItemID != nil || !slices.ContainsFunc(scope.Journals, func(j Journal) bool { return j.ID == item.JournalID }) {
		return false
	}
	if isEditor && scope.Editor {
		return true
	}
	if item.ItemType == "journalArticle" {
		doi, _ := item.Fields.Get("DOI")
		return strings.TrimSpace(doi) != ""
	}
	return true
}

// ListInternalItemKeys returns every matching key, oldest dateAdded first.
func (s *Store) ListInternalItemKeys(ctx context.Context, opts ListItemsOptions) ([]string, error) {
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	p := &queryParams{}
	where := []string{`i."parentItemID" IS NULL`}
	joins := []string{}
	if !opts.IncludeDeleted {
		where = append(where, "i.deleted = 0")
	}
	f := opts.Filters
	if f.Type != "" {
		var typeID int
		if err := s.pool.QueryRow(ctx, `SELECT "itemTypeID" FROM "itemTypes" WHERE "typeName"=$1`, f.Type).Scan(&typeID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return []string{}, nil
			}
			return nil, err
		}
		where = append(where, fmt.Sprintf(`i."itemTypeID" = %s`, p.add(typeID)))
	}

	where = append(where, journalPredicate(ctx, p, f), resourceFilters(f))
	if (f.YearFrom != nil || f.YearTo != nil) && ids.Date != 0 {
		dp := p.add(ids.Date)
		conds := []string{}
		if f.YearFrom != nil {
			conds = append(conds, fmt.Sprintf(`SUBSTRING(scope_yv.value FROM '(1[5-9][0-9]{2}|20[0-9]{2})')::int >= %s`, p.add(*f.YearFrom)))
		}
		if f.YearTo != nil {
			conds = append(conds, fmt.Sprintf(`SUBSTRING(scope_yv.value FROM '(1[5-9][0-9]{2}|20[0-9]{2})')::int <= %s`, p.add(*f.YearTo)))
		}
		joins = append(joins,
			fmt.Sprintf(`JOIN "itemData" scope_yd ON scope_yd."itemID"=i."itemID" AND scope_yd."fieldID"=%s`, dp),
			fmt.Sprintf(`JOIN "itemDataValues" scope_yv ON scope_yv."valueID"=scope_yd."valueID" AND %s`, strings.Join(conds, " AND ")))
	}
	if opts.RequireDOIForArticles && ids.JournalArticle != 0 && ids.DOI != 0 {
		tp, dp := p.add(ids.JournalArticle), p.add(ids.DOI)
		joins = append(joins,
			fmt.Sprintf(`LEFT JOIN "itemData" scope_doi ON scope_doi."itemID"=i."itemID" AND scope_doi."fieldID"=%s`, dp),
			`LEFT JOIN "itemDataValues" scope_doiv ON scope_doiv."valueID"=scope_doi."valueID"`)
		where = append(where, fmt.Sprintf(`(i."itemTypeID" <> %s OR (scope_doiv.value IS NOT NULL AND BTRIM(scope_doiv.value) <> ''))`, tp))
	}
	if opts.Collection != "" {
		where = append(where, fmt.Sprintf(`EXISTS (
          SELECT 1 FROM "collectionItems" ci
          JOIN collections c ON c."collectionID"=ci."collectionID"
          WHERE ci."itemID"=i."itemID" AND c.key=%s
        )`, p.add(opts.Collection)))
	}
	search := strings.TrimSpace(opts.Search)
	cte := ""
	if search != "" {
		var join string
		cte, join, _ = s.searchJoin(search, ids, p, Filters{})
		joins = append(joins, join)
	}
	prefix := ""
	if cte != "" {
		prefix = "WITH " + cte
	}
	sql := fmt.Sprintf(`%s SELECT i.key FROM items i %s WHERE TRUE %s ORDER BY i."dateAdded" DESC`,
		prefix, strings.Join(joins, "\n"), conjunction(where))
	rows, err := s.pool.Query(ctx, sql, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	keys := make([]string, 0, 256)
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			return nil, err
		}
		keys = append(keys, key)
	}
	return keys, rows.Err()
}
