package cli

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"strings"

	"github.com/TJ-IS/otero-go/internal/ingest"
	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

func library(ctx context.Context, db *store.Store, name string, args []string) error {
	if name == "collections" {
		if len(args) > 0 {
			return errors.New("usage: otero collections")
		}
		rows, err := db.ListCollections(ctx)
		if err != nil {
			return err
		}
		for _, r := range rows {
			fmt.Printf("%s\t%s\n", r.Key, r.Name)
		}
		return nil
	}
	f := flag.NewFlagSet("list", flag.ContinueOnError)
	opts := store.ListItemsOptions{TopLevelOnly: true, Filters: store.Filters{Page: 1, PageSize: 200}}
	f.StringVar(&opts.Filters.Type, "type", "", "item type")
	f.StringVar(&opts.Collection, "collection", "", "collection key")
	f.BoolVar(&opts.IncludeDeleted, "include-deleted", false, "include soft-deleted items")
	if err := f.Parse(args); err != nil {
		return err
	}
	if f.NArg() != 0 {
		return errors.New("unexpected list arguments")
	}
	ctx = store.WithScope(ctx, &store.Scope{Editor: true, Code: "maintenance"})
	for {
		page, err := db.ListInternalItems(ctx, opts)
		if err != nil {
			return err
		}
		for _, item := range page.Items {
			title, _ := item.Fields.Get("title")
			if title == "" {
				title = "(untitled)"
			}
			authors := []string{}
			for _, a := range item.Creators {
				label := a.LastName
				if label == "" {
					label = a.FirstName
				}
				authors = append(authors, label)
			}
			fmt.Printf("%s\t%s\t%s\t%s\n", item.Key, item.ItemType, title, strings.Join(authors, ", "))
		}
		if opts.Filters.Page >= page.TotalPages {
			fmt.Printf("Total: %d\n", page.Total)
			return nil
		}
		opts.Filters.Page++
	}
}

func importFiles(ctx context.Context, db *store.Store, objects storage.Store, args []string) error {
	f := flag.NewFlagSet("import", flag.ContinueOnError)
	skip := f.Bool("no-recognize", false, "only store attachments")
	if err := f.Parse(args); err != nil {
		return err
	}
	if f.NArg() == 0 {
		return errors.New("usage: otero import [--no-recognize] FILE...")
	}
	var failures []error
	for _, path := range f.Args() {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		attachment, item, source, err := ingest.ImportPDF(ctx, db, objects, path, *skip)
		if err != nil {
			failures = append(failures, fmt.Errorf("%s: %w", path, err))
			continue
		}
		key := attachment.Key
		if item != nil {
			key = item.Key
		}
		fmt.Printf("%s\t%s\t%s\n", path, key, source)
	}
	return errors.Join(failures...)
}
