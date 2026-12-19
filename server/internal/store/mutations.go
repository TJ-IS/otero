package store

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// CreatorInput is the mutable creator shape accepted by POST/PATCH /items.
type CreatorInput struct {
	FirstName   *string `json:"firstName"`
	LastName    *string `json:"lastName"`
	FieldMode   int     `json:"fieldMode"`
	CreatorType string  `json:"creatorType"`
	OrderIndex  int     `json:"orderIndex"`
}

// ItemMutation is the body shared by create and update.
type ItemMutation struct {
	ItemType string
	Fields   *OrderedObject
	Creators []CreatorInput
}

// GenerateKey mirrors generateKey(): eight characters from the Zotero
// unambiguous base32 alphabet.
func GenerateKey() (string, error) {
	const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
	buf := make([]byte, 8)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	out := make([]byte, len(buf))
	for i, b := range buf {
		out[i] = alphabet[int(b)%len(alphabet)]
	}
	return string(out), nil
}

func validCreatorType(c *schemaCatalog, name string) int {
	if id := c.creatorTypes[name]; id != 0 {
		return id
	}
	return c.creatorTypes["author"]
}

func (s *Store) getOrCreateValueID(ctx context.Context, tx pgx.Tx, value string) (int, error) {
	var id int
	err := tx.QueryRow(ctx,
		`SELECT "valueID" FROM "itemDataValues" WHERE md5(value) = md5($1)`, value).Scan(&id)
	if err == nil {
		return id, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return 0, err
	}
	err = tx.QueryRow(ctx, `
      INSERT INTO "itemDataValues"(value) VALUES ($1)
      ON CONFLICT ((md5(value))) DO UPDATE SET value = "itemDataValues".value
      RETURNING "valueID"`, value).Scan(&id)
	return id, err
}

func (s *Store) setItemField(ctx context.Context, tx pgx.Tx, itemID, fieldID int, value string) error {
	valueID, err := s.getOrCreateValueID(ctx, tx, value)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
      INSERT INTO "itemData"("itemID", "fieldID", "valueID") VALUES ($1, $2, $3)
      ON CONFLICT ("itemID", "fieldID") DO UPDATE SET "valueID" = EXCLUDED."valueID"`,
		itemID, fieldID, valueID)
	return err
}

func (s *Store) setItemCreators(ctx context.Context, tx pgx.Tx, catalog *schemaCatalog, itemID int, creators []CreatorInput) error {
	if _, err := tx.Exec(ctx, `DELETE FROM "itemCreators" WHERE "itemID"=$1`, itemID); err != nil {
		return err
	}
	seen := map[string]bool{}
	for i, c := range creators {
		var creatorID int
		err := tx.QueryRow(ctx, `SELECT "creatorID" FROM creators
          WHERE "firstName" IS NOT DISTINCT FROM $1
            AND "lastName" IS NOT DISTINCT FROM $2
            AND "fieldMode"=$3`, c.FirstName, c.LastName, c.FieldMode).Scan(&creatorID)
		if errors.Is(err, pgx.ErrNoRows) {
			err = tx.QueryRow(ctx,
				`INSERT INTO creators("firstName", "lastName", "fieldMode") VALUES ($1, $2, $3)
                 RETURNING "creatorID"`,
				c.FirstName, c.LastName, c.FieldMode).Scan(&creatorID)
		}
		if err != nil {
			return err
		}
		typeID := validCreatorType(catalog, c.CreatorType)
		key := fmt.Sprintf("%d:%d", creatorID, typeID)
		if seen[key] {
			continue
		}
		seen[key] = true
		order := c.OrderIndex
		if order == 0 {
			order = i
		}
		if _, err := tx.Exec(ctx, `
          INSERT INTO "itemCreators"("itemID", "creatorID", "creatorTypeID", "orderIndex")
          VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
			itemID, creatorID, typeID, order); err != nil {
			return err
		}
	}
	return nil
}

// CreateItem saves fields and creators in one transaction.
func (s *Store) CreateItem(ctx context.Context, in ItemMutation) (*ItemJSON, error) {
	catalog, err := s.loadSchemaCatalog(ctx)
	if err != nil {
		return nil, err
	}
	typeID := catalog.itemTypes[in.ItemType]
	if typeID == 0 {
		return nil, fmt.Errorf("unknown itemType: %s", in.ItemType)
	}
	key, err := GenerateKey()
	if err != nil {
		return nil, err
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	now := nowUTC()
	var itemID int
	if err := tx.QueryRow(ctx, `
      INSERT INTO items("itemTypeID", key, "dateAdded", "dateModified")
      VALUES ($1, $2, $3, $4) RETURNING "itemID"`,
		typeID, key, now, now).Scan(&itemID); err != nil {
		return nil, err
	}

	if in.Fields != nil {
		for _, name := range in.Fields.Keys() {
			fieldID := catalog.fields[name]
			if fieldID == 0 {
				return nil, fmt.Errorf("unknown field: %s", name)
			}
			if !catalog.allowed[typeID][fieldID] {
				continue
			}
			value, _ := in.Fields.Get(name)
			if err := s.setItemField(ctx, tx, itemID, fieldID, value); err != nil {
				return nil, err
			}
		}
	}

	if len(in.Creators) > 0 {
		if err := s.setItemCreators(ctx, tx, catalog, itemID, in.Creators); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return s.GetInternalItemByKey(ctx, key)
}

// UpdateItem preserves omitted fields and clears fields with an empty value.
func (s *Store) UpdateItem(ctx context.Context, key string, in ItemMutation) (*ItemJSON, error) {
	catalog, err := s.loadSchemaCatalog(ctx)
	if err != nil {
		return nil, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var itemID, typeID int
	if err := tx.QueryRow(ctx, `SELECT "itemID", "itemTypeID" FROM items WHERE key=$1`, key).Scan(&itemID, &typeID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if in.ItemType != "" {
		typeID = catalog.itemTypes[in.ItemType]
		if typeID == 0 {
			return nil, fmt.Errorf("unknown itemType: %s", in.ItemType)
		}
	}

	if _, err := tx.Exec(ctx,
		`UPDATE items SET "itemTypeID"=$1, "dateModified"=$2 WHERE "itemID"=$3`,
		typeID, nowUTC(), itemID); err != nil {
		return nil, err
	}

	if in.Fields != nil {
		effectiveType := typeID
		allowed := catalog.allowed[effectiveType]
		for _, name := range in.Fields.Keys() {
			fieldID := catalog.fields[name]
			if fieldID == 0 || !allowed[fieldID] {
				continue
			}
			value, _ := in.Fields.Get(name)
			if value == "" {
				if _, err := tx.Exec(ctx,
					`DELETE FROM "itemData" WHERE "itemID"=$1 AND "fieldID"=$2`,
					itemID, fieldID); err != nil {
					return nil, err
				}
			} else if err := s.setItemField(ctx, tx, itemID, fieldID, value); err != nil {
				return nil, err
			}
		}
	}

	if in.Creators != nil {
		if err := s.setItemCreators(ctx, tx, catalog, itemID, in.Creators); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return s.GetInternalItemByKey(ctx, key)
}

// DeleteItem soft-deletes or permanently removes an item and its children.
func (s *Store) DeleteItem(ctx context.Context, key string, permanent bool) error {
	var itemID int
	if err := s.pool.QueryRow(ctx, `SELECT "itemID" FROM items WHERE key=$1`, key).Scan(&itemID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	if !permanent {
		_, err := s.pool.Exec(ctx,
			`UPDATE items SET deleted=1, "dateModified"=$1 WHERE "itemID"=$2`, nowUTC(), itemID)
		return err
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `DELETE FROM items WHERE "parentItemID"=$1`, itemID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM items WHERE "itemID"=$1`, itemID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
