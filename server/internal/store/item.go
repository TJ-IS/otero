package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
)

// ErrNotFound is returned when an item does not exist or is not public.
var ErrNotFound = errors.New("not found")

// itemSelect loads one item in the same shape ListOpenArticles produces.
const itemSelect = `
SELECT i.*, it."typeName" AS "itemTypeName",
 COALESCE(fields_agg.fields, '{}'::json) AS fields,
 COALESCE(creators_agg.creators, '[]'::json) AS creators,
 0::int AS _total
FROM items i
` + hydrateJoins

// itemBaseSelect mirrors the Node detail loader: Item.loadByKey()/loadById()
// read the items row first, then item fields and creators in separate queries.
// Fields and creators carry explicit ORDER BY clauses so the wire order does
// not depend on PostgreSQL's join plan.
const itemBaseSelect = `
SELECT i.*, it."typeName" AS "itemTypeName"
FROM items i
JOIN "itemTypes" it ON it."itemTypeID" = i."itemTypeID"`

// loadNodeCompatibleItem ports Item.loadByKey()/loadById() column for column.
func (s *Store) loadNodeCompatibleItem(ctx context.Context, where string, arg any) (*ItemJSON, error) {
	rows, err := s.pool.Query(ctx, itemBaseSelect+` WHERE `+where, arg)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return nil, err
		}
		return nil, ErrNotFound
	}
	item, _, err := scanItemRow(rows)
	if err != nil {
		return nil, err
	}
	rows.Close()

	fieldRows, err := s.pool.Query(ctx, `
    SELECT f."fieldName" AS name, v.value AS value
    FROM "itemData" d
    JOIN fields f ON f."fieldID" = d."fieldID"
    JOIN "itemDataValues" v ON v."valueID" = d."valueID"
    WHERE d."itemID" = $1
    ORDER BY d."fieldID"
  `, item.ID)
	if err != nil {
		return nil, err
	}
	defer fieldRows.Close()
	fields := NewOrderedObject()
	for fieldRows.Next() {
		var name, value string
		if err := fieldRows.Scan(&name, &value); err != nil {
			return nil, err
		}
		fields.Set(name, value)
	}
	if err := fieldRows.Err(); err != nil {
		return nil, err
	}
	item.Fields = fields

	creatorRows, err := s.pool.Query(ctx, `
    SELECT c."creatorID" AS id, c."firstName", c."lastName", c."fieldMode",
           ct."creatorType", ic."orderIndex"
    FROM "itemCreators" ic
    JOIN creators c ON c."creatorID" = ic."creatorID"
    JOIN "creatorTypes" ct ON ct."creatorTypeID" = ic."creatorTypeID"
    WHERE ic."itemID" = $1
    ORDER BY ic."orderIndex"
  `, item.ID)
	if err != nil {
		return nil, err
	}
	defer creatorRows.Close()
	creators := []Creator{}
	for creatorRows.Next() {
		var creator Creator
		if err := creatorRows.Scan(
			&creator.ID, &creator.FirstName, &creator.LastName,
			&creator.FieldMode, &creator.CreatorType, &creator.OrderIndex,
		); err != nil {
			return nil, err
		}
		creators = append(creators, creator)
	}
	if err := creatorRows.Err(); err != nil {
		return nil, err
	}
	item.Creators = creators
	return &item, nil
}

// GetItemByKey ports Item.loadByKey() + isBasketVisibleItem().
//
// An item is public when it is not deleted, is top-level, its publicationTitle
// is one of the 11 basket journals, and (if it is a journalArticle) it carries
// a non-empty DOI.
func (s *Store) GetItemByKey(ctx context.Context, key string) (*ItemJSON, error) {
	key = strings.TrimSpace(key)
	if key == "" {
		return nil, fmt.Errorf("item key is required")
	}

	item, err := s.loadNodeCompatibleItem(ctx, "i.key = $1", key)
	if err != nil {
		return nil, err
	}

	// deleted column: scanItemRow sets it from the raw value.
	deleted := false
	if v := itemDeletedFlag(*item); v {
		deleted = true
	}
	if deleted || item.ParentItemID != nil {
		return nil, ErrNotFound
	}

	// Basket visibility: publicationTitle must be in the whitelist.
	title, _ := item.Fields.Get("publicationTitle")
	if _, ok := whitelistSet[title]; !ok {
		return nil, ErrNotFound
	}

	// journalArticle rows must carry a DOI.
	if item.ItemType == "journalArticle" {
		doi, _ := item.Fields.Get("DOI")
		if strings.TrimSpace(doi) == "" {
			return nil, ErrNotFound
		}
	}

	return item, nil
}

// itemDeletedFlag is a helper kept small because ItemJSON already stores the
// boolean; this exists so the intent reads clearly at the call site.
func itemDeletedFlag(it ItemJSON) bool { return it.Deleted }

var doiPrefix = regexp.MustCompile(`(?i)^https?://(dx\.)?doi\.org/`)

// NormalizeDOI accepts either a bare identifier or a doi.org URL.
func NormalizeDOI(value string) string {
	return strings.TrimRight(doiPrefix.ReplaceAllString(strings.TrimSpace(value), ""), `.;,)]`)
}

// GetItemByDoi ports findItemByDoi() + revocation checks.
func (s *Store) GetItemByDoi(ctx context.Context, doi string) (*ItemJSON, error) {
	doi = NormalizeDOI(doi)
	if doi == "" {
		return nil, fmt.Errorf("doi is required")
	}
	ids, err := s.LoadSchemaIDs(ctx)
	if err != nil {
		return nil, err
	}
	if ids.DOI == 0 || ids.PublicationTitle == 0 {
		return nil, ErrNotFound
	}

	p := &queryParams{}
	doiParam := p.add(ids.DOI)
	keyParam := p.add(strings.ToLower(doi))
	jParam := p.add(ids.PublicationTitle)
	wl := make([]string, len(BasketJournals))
	for i, j := range BasketJournals {
		wl[i] = p.add(j)
	}

	findSQL := fmt.Sprintf(`
    SELECT i."itemID"
    FROM items i
    JOIN "itemData" d ON d."itemID" = i."itemID" AND d."fieldID" = %s
    JOIN "itemDataValues" v ON v."valueID" = d."valueID"
    WHERE i.deleted = 0
      AND i."parentItemID" IS NULL
      AND lower(regexp_replace(
            trim(both FROM v.value),
            '^https?://(dx[.])?doi[.]org/',
            '',
            'i'
          )) = %s
      AND EXISTS (
        SELECT 1 FROM "itemData" dj
        JOIN "itemDataValues" vj ON vj."valueID" = dj."valueID"
        WHERE dj."itemID" = i."itemID" AND dj."fieldID" = %s
          AND vj.value IN (%s)
      )
    ORDER BY i."dateModified" DESC
    LIMIT 1`, doiParam, keyParam, jParam, strings.Join(wl, ","))

	var itemID int
	if err := s.pool.QueryRow(ctx, findSQL, p.values...).Scan(&itemID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	sql := itemSelect + ` WHERE i."itemID" = $1`
	rows, err := s.pool.Query(ctx, sql, itemID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		return nil, ErrNotFound
	}
	item, _, err := scanItemRow(rows)
	if err != nil {
		return nil, err
	}
	return &item, nil
}

// jsonRaw is kept for callers that need the untouched bytes.
func jsonRaw(b []byte) json.RawMessage { return json.RawMessage(b) }
