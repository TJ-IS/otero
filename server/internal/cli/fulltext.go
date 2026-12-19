package cli

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"time"

	"github.com/TJ-IS/otero-go/internal/config"
	"github.com/TJ-IS/otero-go/internal/fulltext"
	"github.com/TJ-IS/otero-go/internal/store"
)

func runFulltext(ctx context.Context, db *store.Store, cfg *config.Config, args []string) error {
	if len(args) == 0 {
		return errors.New("fulltext requires parse, parse-all, status or index")
	}
	action := args[0]
	f := flag.NewFlagSet(action, flag.ContinueOnError)
	var wait, force bool
	var kind string
	limit, concurrency := 0, 1
	switch action {
	case "status":
		if len(args) > 1 {
			return errors.New("unexpected status arguments")
		}
		rows, err := db.QueueStatus(ctx)
		if err != nil {
			return err
		}
		for _, row := range rows {
			fmt.Printf("%s\t%s\t%s\t%s\n", *row.ItemKey, row.State, *row.ModelVersion, *row.ErrMsg)
		}
		fmt.Printf("Total: %d\n", len(rows))
		return nil
	case "parse":
		f.BoolVar(&wait, "wait", false, "poll until done or failed")
	case "parse-all":
		f.StringVar(&kind, "type", "", "item type")
	case "index":
		f.IntVar(&limit, "limit", 0, "maximum items")
		f.IntVar(&concurrency, "concurrency", 4, "index workers")
	default:
		return fmt.Errorf("unknown fulltext action %q", action)
	}
	f.BoolVar(&force, "force", false, "redo completed work")
	rest := args[1:]
	if action == "parse" && len(rest) > 1 && len(rest[0]) > 0 && rest[0][0] != '-' {
		rest = append(rest[1:], rest[0])
	}
	if err := f.Parse(rest); err != nil {
		return err
	}
	if limit < 0 || concurrency < 1 || action == "parse" && f.NArg() != 1 || action != "parse" && f.NArg() != 0 {
		return errors.New("invalid fulltext arguments")
	}
	objects, err := OpenStorage(cfg)
	if err != nil {
		return err
	}
	keys := f.Args()
	if action != "parse" {
		keys, err = db.JobKeys(ctx, action, kind, nil, limit, force)
		if err != nil {
			return err
		}
	}
	if action == "index" {
		reader := fulltext.Reader{DB: db, Objects: objects}
		return runJobs(ctx, keys, concurrency, 0, func(key string) error {
			row, err := db.FullTextStatus(ctx, key)
			if err != nil {
				return err
			}
			if row == nil || row.MarkdownPath == nil {
				return errors.New("missing Markdown path")
			}
			data, err := reader.Markdown(ctx, key, *row.MarkdownPath)
			if err != nil {
				return err
			}
			plain := fulltext.MarkdownToPlain(string(data))
			if plain == "" {
				return errors.New("empty Markdown")
			}
			return db.IndexText(ctx, key, *row.MarkdownPath, plain, force)
		})
	}
	service, err := fulltext.New(db, objects, slog.Default(), fulltext.Options{MinerU: cfg.MinerU})
	if err != nil {
		return err
	}
	// Synchronous submission persists the remote batch before the command exits.
	return runJobs(ctx, keys, 1, 0, func(key string) error {
		result, err := service.ParseItem(ctx, key, force)
		if err != nil {
			return err
		}
		if result.FullTextRow == nil {
			return errors.New("missing submission")
		}
		fmt.Printf("%s\t%s\n", key, result.State)
		if wait && !result.AlreadyDone {
			return service.Wait(ctx, key, 3*time.Second)
		}
		return nil
	})
}
