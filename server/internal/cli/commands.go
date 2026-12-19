// Package cli dispatches one-shot maintenance commands independently of the HTTP worker.
package cli

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"github.com/TJ-IS/otero-go/internal/catalog"
	"github.com/TJ-IS/otero-go/internal/config"
	"github.com/TJ-IS/otero-go/internal/database"
	"github.com/TJ-IS/otero-go/internal/fulltext"
	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
	"github.com/jackc/pgx/v5"
	"os"
	"slices"
)

const help = `Usage: otero <command> [options]

  serve [--host HOST] [--port PORT]    Start the API and full-text worker (default)
  migrate                              Upgrade the PostgreSQL schema
  seed                                 Upgrade and seed the dictionaries
  catalog validate|diff|apply|backfill [--apply]|rollback CODE VERSION
  archive warm|migrate|verify|rollback|restore|audit|prune|publish
`

func Run(ctx context.Context, args []string, serve func(context.Context, *config.Config, *store.Store) error) error {
	if len(args) == 0 {
		args = []string{"serve"}
	}
	name, rest := args[0], args[1:]
	if name == "help" || name == "--help" || name == "-h" || slices.Contains(rest, "--help") || slices.Contains(rest, "-h") {
		fmt.Print(help)
		return nil
	}
	if name == "catalog" && slices.Equal(rest, []string{"validate"}) {
		c, err := catalog.Load()
		if err != nil {
			return err
		}
		return output(c.Counts())
	}
	if err := config.LoadEnv(); err != nil {
		return err
	}
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	db, err := store.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer db.Close()
	switch name {
	case "serve":
		f := flag.NewFlagSet("serve", flag.ContinueOnError)
		f.StringVar(&cfg.Host, "host", cfg.Host, "listen address")
		f.IntVar(&cfg.Port, "port", cfg.Port, "listen port")
		if err = f.Parse(rest); err != nil {
			return err
		}
		if f.NArg() != 0 {
			return errors.New("unexpected serve arguments")
		}
		return serve(ctx, cfg, db)
	case "migrate", "seed":
		if len(rest) != 0 {
			return errors.New("unexpected database arguments")
		}
		if err = database.Migrate(ctx, db.Pool(), cfg.EditorWhitelist, name == "seed"); err != nil {
			return err
		}
		fmt.Printf("%s complete (schema v%d)\n", name, database.Version)
		return nil
	case "archive":
		objects, err := OpenStorage(cfg)
		if err != nil {
			return err
		}
		return fulltext.RunArchive(ctx, db, objects, rest)
	case "catalog":
		return manageCatalog(ctx, db, rest)
	}
	return fmt.Errorf("unknown command %q, see otero --help", name)
}
func output(result any) error {
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	return enc.Encode(result)
}
func manageCatalog(ctx context.Context, db *store.Store, args []string) error {
	if len(args) == 0 {
		return errors.New("catalog requires a subcommand")
	}
	c, err := catalog.Load()
	if err != nil {
		return err
	}
	var result any
	err = pgx.BeginFunc(ctx, db.Pool(), func(tx pgx.Tx) error {
		if err := catalog.Lock(ctx, tx); err != nil {
			return err
		}
		switch args[0] {
		case "diff", "apply":
			if len(args) != 1 {
				return errors.New("unexpected catalog arguments")
			}
			result, err = c.Diff(ctx, tx)
			if err == nil && args[0] == "apply" {
				err = c.Apply(ctx, tx)
			}
			return err
		case "backfill":
			if len(args) > 2 || len(args) == 2 && args[1] != "--apply" {
				return errors.New("usage: catalog backfill [--apply]")
			}
			result, err = catalog.Backfill(ctx, tx, len(args) == 2)
			return err
		case "rollback":
			if len(args) != 3 {
				return errors.New("usage: catalog rollback CODE VERSION|current")
			}
			result = map[string]string{"code": args[1], "version": args[2]}
			return catalog.Pin(ctx, tx, args[1], args[2])
		default:
			return fmt.Errorf("unknown catalog action %q", args[0])
		}
	})
	if err != nil {
		return err
	}
	return output(result)
}

func OpenStorage(cfg *config.Config) (storage.Store, error) {
	return storage.New(storage.Config{
		Type:      cfg.StorageType,
		Root:      cfg.StorageRoot,
		Overlay:   cfg.StorageOverlay,
		Endpoint:  cfg.S3Endpoint,
		AccessKey: cfg.S3AccessKey,
		SecretKey: cfg.S3SecretKey,
		Bucket:    cfg.S3Bucket,
		Region:    cfg.S3Region,
		UseSSL:    cfg.S3UseSSL,
	})
}
