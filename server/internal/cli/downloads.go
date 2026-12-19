package cli

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/TJ-IS/otero-go/internal/config"
	"github.com/TJ-IS/otero-go/internal/ingest"
	"github.com/TJ-IS/otero-go/internal/metadata"
	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

func filenameDOI(path string) string {
	name := filepath.Base(path)
	stem := strings.TrimSuffix(name, filepath.Ext(name))
	if strings.HasPrefix(stem, "10.25300_") {
		return strings.ReplaceAll(stem, "_", "/")
	}
	return strings.Replace(stem, "_", "/", 1)
}

func downloads(ctx context.Context, db *store.Store, cfg *config.Config, args []string) error {
	f := flag.NewFlagSet("import-downloads", flag.ContinueOnError)
	var opts batchOptions
	opts.flags(f, 2)
	dir := f.String("dir", "", "PDF directory")
	if err := opts.parse(f, args); err != nil {
		return err
	}
	dirs := []string{"data/downloads/unpaywall", "data/downloads/scihub"}
	if *dir != "" {
		dirs = []string{*dir}
	}
	var paths []string
	seen := map[string]bool{}
	for _, root := range dirs {
		entries, err := os.ReadDir(root)
		if *dir == "" && errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return err
		}
		for _, entry := range entries {
			doi := strings.ToLower(filenameDOI(entry.Name()))
			if entry.Type().IsRegular() && strings.EqualFold(filepath.Ext(entry.Name()), ".pdf") && !seen[doi] {
				seen[doi] = true
				paths = append(paths, filepath.Join(root, entry.Name()))
			}
		}
	}
	if opts.limit > 0 && len(paths) > opts.limit {
		paths = paths[:opts.limit]
	}
	var objects storage.Store
	if opts.apply {
		var err error
		objects, err = OpenStorage(cfg)
		if err != nil {
			return err
		}
	}
	return opts.run(ctx, "import-downloads", paths, func(path string) (any, error) {
		doi := filenameDOI(path)
		if !strings.HasPrefix(doi, "10.") || !strings.Contains(doi, "/") {
			return nil, fmt.Errorf("invalid filename DOI %q", doi)
		}
		aliases := []string{strings.ToLower(doi)}
		if existing, err := db.ExistingDOI(ctx, aliases); err != nil || existing != "" {
			return map[string]string{"existing": existing}, err
		}
		if !opts.apply {
			return map[string]string{"doi": doi}, nil
		}
		var message *metadata.CrossrefMessage
		var err error
		for attempt := 1; attempt <= 4; attempt++ {
			message, err = metadata.FetchCrossref(ctx, doi)
			if err == nil {
				break
			}
			var network net.Error
			var status metadata.CrossrefStatus
			retry := errors.As(err, &network) || errors.As(err, &status) && (status == 429 || status >= 500)
			if attempt == 4 || !retry {
				return nil, err
			}
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(time.Duration(attempt) * 2 * time.Second):
			}
		}
		mapped := metadata.MapCrossref(message)
		if mapped.Fields["DOI"] == "" {
			mapped.Fields["DOI"] = doi
		}
		aliases = append(aliases, strings.ToLower(strings.TrimSpace(mapped.Fields["DOI"])))
		if aliases[1] != aliases[0] {
			if existing, err := db.ExistingDOI(ctx, aliases); err != nil || existing != "" {
				return map[string]string{"existing": existing}, err
			}
		}
		paper := ingest.Mutation("crossref", mapped)
		_, parent, err := ingest.Save(ctx, db, objects, path, &paper, aliases)
		if errors.Is(err, store.ErrDuplicateDOI) {
			return "duplicate", nil
		}
		if err != nil {
			return nil, err
		}
		return map[string]string{"key": parent.Key, "doi": mapped.Fields["DOI"]}, nil
	})
}
