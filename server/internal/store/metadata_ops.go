package store

import (
	"context"
	"errors"
	"strconv"

	"github.com/jackc/pgx/v5"
)

// AllowedFieldsForType ports extractService.allowedFieldsForType().
func (s *Store) AllowedFieldsForType(ctx context.Context, typeName string) ([]string, error) {
	rows, err := s.pool.Query(ctx, `
    SELECT f."fieldName" FROM "itemTypeFields" itf
    JOIN fields f ON f."fieldID" = itf."fieldID"
    JOIN "itemTypes" it ON it."itemTypeID" = itf."itemTypeID"
    WHERE it."typeName" = $1
    ORDER BY itf."orderIndex"`, typeName)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		out = append(out, name)
	}
	return out, rows.Err()
}

// ItemTypeExists reports whether an itemTypes row has the given name.
func (s *Store) ItemTypeExists(ctx context.Context, typeName string) (bool, error) {
	var exists bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS(SELECT 1 FROM "itemTypes" WHERE "typeName"=$1)`, typeName).Scan(&exists)
	return exists, err
}

// UnfiledFullTextItem is one row from listUnfiledWithFulltextDone().
type UnfiledFullTextItem struct {
	ItemID     int
	Key        string
	ItemTypeID int
	Title      *string
}

// ListUnfiledWithFulltextDone ports listUnfiledWithFulltextDone().
func (s *Store) ListUnfiledWithFulltextDone(ctx context.Context, page, pageSize int) ([]UnfiledFullTextItem, int, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 100
	}
	var publicationTitleID, titleID int
	err := s.pool.QueryRow(ctx, `SELECT
      (SELECT "fieldID" FROM fields WHERE "fieldName"='publicationTitle'),
      (SELECT "fieldID" FROM fields WHERE "fieldName"='title')`).Scan(&publicationTitleID, &titleID)
	if errors.Is(err, pgx.ErrNoRows) || publicationTitleID == 0 {
		return []UnfiledFullTextItem{}, 0, nil
	}
	if err != nil {
		return nil, 0, err
	}

	params := []any{publicationTitleID}
	placeholders := ""
	for i, journal := range BasketJournals {
		params = append(params, journal)
		if i > 0 {
			placeholders += ","
		}
		placeholders += "$" + strconv.Itoa(i+2)
	}
	unfiled := `NOT EXISTS (
    SELECT 1 FROM "itemData" d
    JOIN "itemDataValues" v ON v."valueID" = d."valueID"
    WHERE d."itemID" = i."itemID" AND d."fieldID" = $1 AND v.value IN (` + placeholders + `)
  )`

	var total int
	if err := s.pool.QueryRow(ctx, `
    SELECT COUNT(*)::int
    FROM items i
    JOIN "itemFullText" ft ON ft."itemID" = i."itemID" AND ft.state = 'done'
    WHERE i.deleted = 0 AND i."parentItemID" IS NULL AND `+unfiled,
		params...).Scan(&total); err != nil {
		return nil, 0, err
	}

	limitPos := len(params) + 1
	offsetPos := len(params) + 2
	titlePos := len(params) + 3
	queryParams := append(append([]any{}, params...), pageSize, (page-1)*pageSize, titleID)
	rows, err := s.pool.Query(ctx, `
    SELECT i."itemID", i.key, i."itemTypeID",
      (SELECT v.value FROM "itemData" d JOIN "itemDataValues" v ON v."valueID"=d."valueID"
       WHERE d."itemID"=i."itemID" AND d."fieldID"=$`+strconv.Itoa(titlePos)+`) AS title
    FROM items i
    JOIN "itemFullText" ft ON ft."itemID" = i."itemID" AND ft.state = 'done'
    WHERE i.deleted = 0 AND i."parentItemID" IS NULL AND `+unfiled+`
    ORDER BY i."dateAdded" DESC
    LIMIT $`+strconv.Itoa(limitPos)+` OFFSET $`+strconv.Itoa(offsetPos),
		queryParams...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := []UnfiledFullTextItem{}
	for rows.Next() {
		var item UnfiledFullTextItem
		if err := rows.Scan(&item.ItemID, &item.Key, &item.ItemTypeID, &item.Title); err != nil {
			return nil, 0, err
		}
		out = append(out, item)
	}
	return out, total, rows.Err()
}
