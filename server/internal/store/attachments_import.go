package store

import (
	"context"
	"fmt"
)

// AttachmentInput is the persisted attachment metadata produced by import.
type AttachmentInput struct {
	Key         string
	LinkMode    int
	ContentType string
	Path        string
	MD5         string
	MTime       int64
}

// CreateAttachment ports new Attachment(...).save() before a parent exists.
func (s *Store) CreateAttachment(ctx context.Context, in AttachmentInput) (*AttachmentJSON, error) {
	catalog, err := s.loadSchemaCatalog(ctx)
	if err != nil {
		return nil, err
	}
	typeID := catalog.itemTypes["document"]
	if typeID == 0 {
		return nil, fmt.Errorf("unknown itemType: document")
	}
	key := in.Key
	if key == "" {
		key, err = GenerateKey()
		if err != nil {
			return nil, err
		}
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
	if _, err := tx.Exec(ctx, `
      INSERT INTO "itemAttachments"("itemID", "parentItemID", "linkMode", "contentType", charset, path, md5, mtime)
      VALUES ($1, NULL, $2, $3, NULL, $4, $5, $6)`,
		itemID, in.LinkMode, in.ContentType, in.Path, in.MD5, in.MTime); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	item, err := s.GetInternalItemByKey(ctx, key)
	if err != nil {
		return nil, err
	}
	contentType := in.ContentType
	objectPath := in.Path
	md5Value := in.MD5
	mtime := in.MTime
	return &AttachmentJSON{
		ItemJSON: *item, LinkMode: in.LinkMode, ContentType: &contentType,
		Path: &objectPath, MD5: &md5Value, MTime: &mtime,
	}, nil
}

// LinkAttachmentToParent sets the parent on both the items and subtype rows.
func (s *Store) LinkAttachmentToParent(ctx context.Context, attachmentID, parentID int) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx,
		`UPDATE items SET "parentItemID"=$1 WHERE "itemID"=$2`, parentID, attachmentID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE "itemAttachments" SET "parentItemID"=$1 WHERE "itemID"=$2`, parentID, attachmentID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
