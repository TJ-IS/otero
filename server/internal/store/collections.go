package store

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// CollectionItem is the lightweight item reference returned by
// GET /api/collections/:key.
type CollectionItem struct {
	Key      string `json:"key"`
	ItemType int    `json:"itemType"`
}

// CollectionJSON is the collection response shared by list and detail routes.
type CollectionJSON struct {
	ID                 int    `json:"id"`
	Key                string `json:"key"`
	DateAdded          string `json:"dateAdded"`
	DateModified       string `json:"dateModified"`
	Version            int    `json:"version"`
	Deleted            bool   `json:"deleted"`
	Name               string `json:"name"`
	ParentCollectionID *int   `json:"parentCollectionID"`
}

// GetCollectionByKey returns a live or deleted collection.
func (s *Store) GetCollectionByKey(ctx context.Context, key string) (*CollectionJSON, error) {
	var c CollectionJSON
	var deleted int
	err := s.pool.QueryRow(ctx, `
      SELECT "collectionID", key, "dateAdded", "dateModified", version, deleted,
             "collectionName", "parentCollectionID"
      FROM collections WHERE key=$1`, key).Scan(
		&c.ID, &c.Key, &c.DateAdded, &c.DateModified, &c.Version, &deleted,
		&c.Name, &c.ParentCollectionID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	c.Deleted = deleted != 0
	return &c, nil
}

// ListCollections ports Collections.list().
func (s *Store) ListCollections(ctx context.Context) ([]CollectionJSON, error) {
	rows, err := s.pool.Query(ctx, `
      SELECT "collectionID", key, "dateAdded", "dateModified", version, deleted,
             "collectionName", "parentCollectionID"
      FROM collections WHERE deleted=0 ORDER BY "collectionName"`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CollectionJSON{}
	for rows.Next() {
		var c CollectionJSON
		var deleted int
		if err := rows.Scan(&c.ID, &c.Key, &c.DateAdded, &c.DateModified, &c.Version, &deleted,
			&c.Name, &c.ParentCollectionID); err != nil {
			return nil, err
		}
		c.Deleted = deleted != 0
		out = append(out, c)
	}
	return out, rows.Err()
}

// CreateCollection ports new Collection({name,parentCollectionID}).save().
func (s *Store) CreateCollection(ctx context.Context, name string, parentKey string) (*CollectionJSON, error) {
	var parentID *int
	if parentKey != "" {
		parent, err := s.GetCollectionByKey(ctx, parentKey)
		if errors.Is(err, ErrNotFound) {
			return nil, fmt.Errorf("parent collection not found")
		}
		if err != nil {
			return nil, err
		}
		parentID = &parent.ID
	}
	key, err := GenerateKey()
	if err != nil {
		return nil, err
	}
	var id int
	if err := s.pool.QueryRow(ctx,
		`INSERT INTO collections("collectionName", "parentCollectionID", key)
         VALUES ($1,$2,$3) RETURNING "collectionID"`,
		name, parentID, key).Scan(&id); err != nil {
		return nil, err
	}
	return s.GetCollectionByKey(ctx, key)
}

// DeleteCollection ports Collection.delete().
func (s *Store) DeleteCollection(ctx context.Context, key string, permanent bool) error {
	c, err := s.GetCollectionByKey(ctx, key)
	if err != nil {
		return err
	}
	if permanent {
		_, err = s.pool.Exec(ctx, `DELETE FROM collections WHERE "collectionID"=$1`, c.ID)
		return err
	}
	_, err = s.pool.Exec(ctx,
		`UPDATE collections SET deleted=1, "dateModified"=$1 WHERE "collectionID"=$2`,
		nowUTC(), c.ID)
	return err
}

// AddItemToCollection ports Collection.addItem().
func (s *Store) AddItemToCollection(ctx context.Context, collectionKey, itemKey string) error {
	c, err := s.GetCollectionByKey(ctx, collectionKey)
	if errors.Is(err, ErrNotFound) {
		return fmt.Errorf("collection not found")
	}
	if err != nil {
		return err
	}
	var itemID int
	if err := s.pool.QueryRow(ctx, `SELECT "itemID" FROM items WHERE key=$1`, itemKey).Scan(&itemID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("item not found")
		}
		return err
	}
	_, err = s.pool.Exec(ctx, `
      INSERT INTO "collectionItems"("collectionID", "itemID", "orderIndex") VALUES ($1,$2,0)
      ON CONFLICT ("collectionID", "itemID") DO UPDATE SET "orderIndex"=EXCLUDED."orderIndex"`,
		c.ID, itemID)
	return err
}

// ListCollectionItems returns item keys and types in collection order.
func (s *Store) ListCollectionItems(ctx context.Context, collectionID int) ([]CollectionItem, error) {
	p := &queryParams{values: []any{collectionID}}
	rows, err := s.pool.Query(ctx, `
      SELECT i.key, i."itemTypeID"
      FROM "collectionItems" ci
      JOIN items i ON i."itemID"=ci."itemID"
      WHERE ci."collectionID"=$1 AND `+visiblePredicate(ctx, p)+` ORDER BY ci."orderIndex"`, p.values...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CollectionItem{}
	for rows.Next() {
		var it CollectionItem
		if err := rows.Scan(&it.Key, &it.ItemType); err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}
