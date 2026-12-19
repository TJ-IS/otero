package store

import (
	"context"
	"errors"
	"slices"

	"github.com/jackc/pgx/v5"
)

var ErrDuplicateDOI = errors.New("DOI already present")

func (s *Store) ExistingDOI(ctx context.Context, dois []string) (string, error) {
	patterns := make([]string, len(dois))
	for i, doi := range dois {
		patterns[i] = "%" + doi + "%"
	}
	var key string
	err := s.pool.QueryRow(ctx, `SELECT i.key FROM items i JOIN "itemData" d USING("itemID")
  JOIN fields f USING("fieldID") JOIN "itemDataValues" v USING("valueID")
  WHERE i.deleted=0 AND i."parentItemID" IS NULL AND f."fieldName"='DOI'
  AND v.value ILIKE ANY($2::text[])
  AND regexp_replace(lower(trim(v.value)), '^(https?://(dx[.])?doi[.]org/|doi:[[:space:]]*)', '')=ANY($1::text[])
  LIMIT 1`, dois, patterns).Scan(&key)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return key, err
}

// SaveImport commits the attachment, optional parent and both links together.
// Batch workers lock the filename and canonical DOI in the same order.
func (s *Store) SaveImport(ctx context.Context, in AttachmentInput, paper *ItemMutation, dois []string) (*AttachmentJSON, *ItemJSON, error) {
	var attachment *AttachmentJSON
	var parent *ItemJSON
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		db := &Store{pool: tx, legacySearch: s.legacySearch}
		if len(dois) > 0 {
			slices.Sort(dois)
			for _, doi := range slices.Compact(dois) {
				if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", doi); err != nil {
					return err
				}
			}
			key, err := db.ExistingDOI(ctx, dois)
			if err != nil {
				return err
			}
			if key != "" {
				return ErrDuplicateDOI
			}
		}
		var err error
		attachment, err = db.CreateAttachment(ctx, in)
		if err != nil || paper == nil {
			return err
		}
		parent, err = db.CreateItem(ctx, *paper)
		if err != nil {
			return err
		}
		return db.LinkAttachmentToParent(ctx, attachment.ID, parent.ID)
	})
	return attachment, parent, err
}

func (s *Store) HasObject(ctx context.Context, path string) (bool, error) {
	var exists bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT FROM "itemAttachments" WHERE path=$1)`, path).Scan(&exists)
	return exists, err
}
