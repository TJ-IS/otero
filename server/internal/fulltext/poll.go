package fulltext

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"

	"github.com/TJ-IS/otero-go/internal/mineru"
	"github.com/TJ-IS/otero-go/internal/store"
)

// PollOnce advances every pending batch once.
func (s *Service) PollOnce(ctx context.Context) (Summary, error) {
	pending, err := s.store.ListFullTextRowsByState(ctx, "pending", "running", "converting")
	if err != nil {
		return Summary{}, err
	}
	if len(pending) == 0 {
		return Summary{}, nil
	}
	byBatch := make(map[string][]store.FullTextRow)
	for _, row := range pending {
		if row.MineruBatchID == nil || *row.MineruBatchID == "" {
			continue
		}
		byBatch[*row.MineruBatchID] = append(byBatch[*row.MineruBatchID], row)
	}
	if len(byBatch) == 0 {
		return Summary{}, nil
	}

	type batch struct {
		id   string
		rows []store.FullTextRow
	}
	queue := make([]batch, 0, len(byBatch))
	for id, rows := range byBatch {
		queue = append(queue, batch{id: id, rows: rows})
	}

	var checked, finalized, failed atomic.Int64
	var next atomic.Int64
	workers := min(max(1, s.opts.MinerU.MaxConcurrent), len(queue))
	var wg sync.WaitGroup
	for range workers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				index := int(next.Add(1) - 1)
				if index >= len(queue) {
					return
				}
				item := queue[index]
				checked.Add(1)
				s.pollBatch(ctx, item.id, item.rows, &finalized, &failed)
			}
		}()
	}
	wg.Wait()
	return Summary{
		Queued: int(checked.Load()), SkippedDone: int(finalized.Load()),
		SkippedRunning: int(failed.Load()),
	}, nil
}

func (s *Service) pollBatch(ctx context.Context, batchID string, rows []store.FullTextRow, finalized, failed *atomic.Int64) {
	result, err := s.client.GetBatchResult(ctx, batchID)
	if err != nil {
		s.handlePollError(ctx, batchID, rows, err, failed)
		return
	}
	byName := make(map[string]mineru.ExtractResult, len(result.ExtractResult))
	for _, item := range result.ExtractResult {
		byName[item.FileName] = item
	}
	for _, row := range rows {
		if row.ItemKey == nil {
			continue
		}
		expectedName := *row.ItemKey + ".pdf"
		item, ok := byName[expectedName]
		if !ok {
			continue
		}
		switch {
		case item.State == "done" && item.FullZipURL != "":
			if err := s.finalizeDone(ctx, row, item.FullZipURL); err != nil {
				s.log.Error("finalize fulltext", "key", *row.ItemKey, "err", err)
				continue
			}
			finalized.Add(1)
		case item.State == "failed":
			message := item.ErrMsg
			if message == "" {
				message = "parse failed"
			}
			if err := s.store.MarkFullTextFailed(ctx, row.ItemID, row.MineruBatchID, nil, &message); err != nil {
				s.log.Error("mark fulltext parse failed", "key", *row.ItemKey, "err", err)
			}
			failed.Add(1)
		case item.State == "done":
			// Wait for MinerU to expose the result URL before committing.
			continue
		default:
			var extracted, total *int
			if item.ExtractProgress != nil {
				extracted = item.ExtractProgress.ExtractedPages
				total = item.ExtractProgress.TotalPages
			}
			if err := s.store.MarkFullTextProgress(
				ctx, row.ItemID, batchID, mapMinerUState(item.State), extracted, total,
			); err != nil {
				s.log.Error("mark fulltext progress", "key", *row.ItemKey, "err", err)
			}
		}
	}
}

func (s *Service) handlePollError(
	ctx context.Context,
	batchID string,
	rows []store.FullTextRow,
	err error,
	failed *atomic.Int64,
) {
	var apiErr *mineru.Error
	if !errors.As(err, &apiErr) {
		s.log.Error("poll fulltext batch", "batch", batchID, "items", len(rows), "err", err)
		return
	}
	if !(apiErr.CodeIs("-60012") || apiErr.CodeIs("A0202") || apiErr.CodeIs("A0211")) {
		s.log.Error("poll fulltext batch", "batch", batchID, "items", len(rows), "err", err)
		return
	}
	now := time.Now()
	for _, row := range rows {
		if apiErr.CodeIs("-60012") {
			submitted := parseSubmittedAt(row.SubmittedAt)
			age := time.Duration(0)
			if !submitted.IsZero() {
				age = now.Sub(submitted)
			}
			if age < staleSubmissionAge {
				continue
			}
		}
		message := err.Error()
		code := apiErr.Code
		if updateErr := s.store.MarkFullTextFailed(ctx, row.ItemID, row.MineruBatchID, &code, &message); updateErr != nil {
			s.log.Error("mark unreachable batch failed", "batch", batchID, "err", updateErr)
			continue
		}
		failed.Add(1)
	}
}

func (s *Service) finalizeDone(ctx context.Context, row store.FullTextRow, zipURL string) error {
	localDir, err := os.MkdirTemp("", "otero-fulltext-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(localDir)
	zipFile, err := os.CreateTemp("", "otero-mineru-*.zip")
	if err != nil {
		return err
	}
	zipPath := zipFile.Name()
	if err := zipFile.Close(); err != nil {
		return err
	}
	defer os.Remove(zipPath)
	if err := s.client.DownloadZip(ctx, zipURL, zipPath); err != nil {
		return err
	}
	fullMarkdownPath, err := extractZip(zipPath, localDir)
	if err != nil {
		return err
	}
	markdown, err := os.ReadFile(fullMarkdownPath)
	if err != nil {
		return err
	}
	markdownDir, err := filepath.Rel(localDir, filepath.Dir(fullMarkdownPath))
	if err != nil {
		return err
	}
	rewritten := rewriteAssetPaths(string(markdown), *row.ItemKey, markdownDir)
	if err := os.WriteFile(fullMarkdownPath, []byte(rewritten), 0o644); err != nil {
		return err
	}
	rel, err := filepath.Rel(localDir, fullMarkdownPath)
	if err != nil {
		return err
	}
	if row.MineruBatchID == nil {
		return errors.New("missing MinerU batch")
	}
	return PublishDirectory(ctx, s.store, s.objects, *row.ItemKey, *row.MineruBatchID, localDir, filepath.ToSlash(rel))
}
