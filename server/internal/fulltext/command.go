package fulltext

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"
	"sync"

	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
	"golang.org/x/sync/errgroup"
)

type batchResult struct {
	Action       string `json:"action"`
	Applied      bool   `json:"applied"`
	Count        int    `json:"count"`
	V2           int    `json:"v2"`
	V1           int    `json:"v1"`
	ArchiveBytes int64  `json:"archiveBytes"`
	GzipBytes    int64  `json:"gzipBytes"`
	LastID       int    `json:"lastID"`
}

// RunArchive runs independently of the API, including its background workers.
func RunArchive(ctx context.Context, db *store.Store, objects storage.Store, args []string) error {
	if len(args) == 0 {
		return errors.New("archive requires warm, migrate, verify, rollback, restore, audit, prune or publish")
	}
	action := args[0]
	flags := flag.NewFlagSet("archive "+action, flag.ContinueOnError)
	key := flags.String("key", "", "only this public item")
	version := flags.String("version", "", "SHA-256 of the ZIP to restore")
	apply := flags.Bool("apply", false, "persist changes (default is read-only)")
	limit := flags.Int("limit", 100, "batch size (1-500)")
	after := flags.Int("after", 0, "resume after this item ID")
	all := flags.Bool("all", false, "repeat batches until finished")
	workers := flags.Int("workers", 2, "parallel items (1-8)")
	dir := flags.String("dir", "", "local extraction directory for publish")
	md := flags.String("markdown", "full.md", "relative Markdown path for publish")
	batch := flags.String("batch", "", "expected MinerU batch for publish")
	if err := flags.Parse(args[1:]); err != nil {
		return err
	}
	if flags.NArg() != 0 || *limit < 1 || *limit > 500 || *workers < 1 || *workers > 8 || *after < 0 {
		return errors.New("invalid archive arguments")
	}
	if action == "publish" {
		if !*apply || *dir == "" || *key == "" || *batch == "" {
			return errors.New("publish requires --apply --key --dir --batch")
		}
		return PublishDirectory(ctx, db, objects, *key, *batch, *dir, *md)
	}
	if action == "restore" && (*key == "" || *version == "") {
		return errors.New("restore requires --key and --version")
	}
	m := migration{db, objects, *apply}
	if action == "audit" {
		return m.audit(ctx)
	}
	for {
		items, err := db.ArchiveItems(ctx, action, *key, *after, *limit)
		if err != nil {
			return err
		}
		if len(items) == 0 && *key != "" {
			return errors.New("no eligible public full text for this operation")
		}
		result := batchResult{Action: action, Applied: *apply}
		var mu sync.Mutex
		group, work := errgroup.WithContext(ctx)
		group.SetLimit(*workers)
		for _, item := range items {
			if work.Err() != nil {
				break
			}
			group.Go(func() error {
				var b *Bundle
				var size int64
				var err error
				switch action {
				case "warm", "migrate":
					b, size, err = m.migrate(work, item, action == "warm")
				case "verify":
					b, err = m.verify(work, item)
				case "rollback":
					err = m.rollback(work, item)
				case "restore":
					b, err = m.recover(work, item, *version)
					if err == nil && *apply {
						err = b.publish(work, db, item, "", true)
					}
				case "prune":
					err = m.prune(work, item)
				}
				if err != nil {
					return fmt.Errorf("%s %s: %w", action, item.Key, err)
				}
				mu.Lock()
				defer mu.Unlock()
				result.Count++
				if b != nil {
					result.ArchiveBytes += size
					result.GzipBytes += int64(len(b.MarkdownGzip) + len(b.V2Gzip) + len(b.V1Gzip))
					if strings.HasSuffix(b.Manifest.Structure, "_v2.json") {
						result.V2++
					} else if b.Manifest.Structure != "" {
						result.V1++
					}
				}
				return nil
			})
		}
		if err := group.Wait(); err != nil {
			return err
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		if len(items) > 0 {
			result.LastID = items[len(items)-1].ID
		}
		if err := json.NewEncoder(os.Stdout).Encode(result); err != nil {
			return err
		}
		if !*all || len(items) < *limit || *key != "" {
			return nil
		}
		*after = result.LastID
	}
}

// Audit uses names and sizes only. It never reads or removes unmatched files.
func (m migration) audit(ctx context.Context) error {
	prefixes := map[string]bool{}
	pdfs := map[string]bool{}
	after := 0
	for {
		items, err := m.db.ArchiveItems(ctx, "audit", "", after, 500)
		if err != nil {
			return err
		}
		for _, item := range items {
			prefixes[item.Dir] = true
			for _, pdf := range item.PDFs {
				pdfs[pdf.Path] = true
			}
			after = item.ID
		}
		if len(items) < 500 {
			break
		}
	}
	entries, err := m.objects.ListInfo(ctx, "")
	if err != nil {
		return err
	}
	type stats struct {
		Count int   `json:"count"`
		Bytes int64 `json:"bytes"`
	}
	report := map[string]stats{}
	for _, entry := range entries {
		group := "unmatched"
		root, _, ok := strings.Cut(entry.Name, "/fulltext/")
		switch {
		case pdfs[entry.Name]:
			group = "pdf"
		case ok && prefixes[root+"/fulltext"]:
			group = "loose"
			if strings.HasPrefix(entry.Name, root+"/fulltext/"+archiveDir+"/") {
				group = "archives"
			}
		}
		s := report[group]
		s.Count++
		s.Bytes += entry.Size
		report[group] = s
	}
	return json.NewEncoder(os.Stdout).Encode(report)
}
