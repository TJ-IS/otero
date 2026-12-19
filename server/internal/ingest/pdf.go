// Package ingest stores PDFs and links them to bibliographic records.
package ingest

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/TJ-IS/otero-go/internal/metadata"
	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

func ImportPDF(ctx context.Context, db *store.Store, objects storage.Store, path string, skip bool) (*store.AttachmentJSON, *store.ItemJSON, string, error) {
	var paper *store.ItemMutation
	var source string
	if !skip {
		pdf, err := metadata.ExtractPDF(path, 3)
		if err != nil {
			return nil, nil, "", err
		}
		var mapped metadata.Mapped
		source, mapped = metadata.Recognize(ctx, pdf)
		mutation := Mutation(source, mapped)
		paper = &mutation
	}
	attachment, parent, err := Save(ctx, db, objects, path, paper, nil)
	return attachment, parent, source, err
}

func Save(ctx context.Context, db *store.Store, objects storage.Store, path string, paper *store.ItemMutation, dois []string) (*store.AttachmentJSON, *store.ItemJSON, error) {
	key, err := store.GenerateKey()
	if err != nil {
		return nil, nil, err
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, nil, err
	}
	defer file.Close()
	stat, err := file.Stat()
	if err != nil {
		return nil, nil, err
	}
	object := storage.ObjectPathForKey(key, "pdf")
	hash := md5.New()
	if err = objects.Put(ctx, object, io.TeeReader(file, hash), stat.Size()); err != nil {
		return nil, nil, err
	}
	attachment, parent, err := db.SaveImport(ctx, store.AttachmentInput{Key: key, ContentType: "application/pdf", Path: object, MD5: hex.EncodeToString(hash.Sum(nil)), MTime: stat.ModTime().UnixMilli()}, paper, dois)
	if err == nil {
		return attachment, parent, nil
	}
	// A failed connection during COMMIT can leave the result uncertain.
	cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
	defer cancel()
	linked, checkErr := db.HasObject(cleanup, object)
	if checkErr != nil {
		return nil, nil, errors.Join(err, fmt.Errorf("check uploaded object %s: %w", object, checkErr))
	}
	if !linked {
		if deleteErr := objects.Delete(cleanup, object); deleteErr != nil {
			return nil, nil, errors.Join(err, fmt.Errorf("cleanup %s: %w", object, deleteErr))
		}
	}
	return nil, nil, err
}
