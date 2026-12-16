package store

import "context"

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
	titleID, err := s.fieldIDByName(ctx, "title")
	if err != nil {
		return nil, 0, err
	}
	const unfiled = `i.journal_id IS NULL`
	var total int
	if err := s.pool.QueryRow(ctx, `
    SELECT COUNT(*)::int
    FROM items i
    JOIN "itemFullText" ft ON ft."itemID" = i."itemID" AND ft.state = 'done'
    WHERE i.deleted = 0 AND i."parentItemID" IS NULL AND `+unfiled).Scan(&total); err != nil {
		return nil, 0, err
	}

	rows, err := s.pool.Query(ctx, `
    SELECT i."itemID", i.key, i."itemTypeID",
      (SELECT v.value FROM "itemData" d JOIN "itemDataValues" v ON v."valueID"=d."valueID"
       WHERE d."itemID"=i."itemID" AND d."fieldID"=$3) AS title
    FROM items i
    JOIN "itemFullText" ft ON ft."itemID" = i."itemID" AND ft.state = 'done'
    WHERE i.deleted = 0 AND i."parentItemID" IS NULL AND `+unfiled+`
    ORDER BY i."dateAdded" DESC
    LIMIT $1 OFFSET $2`, pageSize, (page-1)*pageSize, titleID)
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
