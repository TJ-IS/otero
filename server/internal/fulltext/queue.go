package fulltext

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"time"

	"github.com/TJ-IS/otero-go/internal/mineru"
	"github.com/TJ-IS/otero-go/internal/store"
)

func (s *Service) submitWorker() {
	defer s.submitWG.Done()
	for {
		s.queueMu.Lock()
		for len(s.queue) == 0 && !s.closed {
			s.queueCond.Wait()
		}
		if s.closed {
			s.queueMu.Unlock()
			return
		}
		job := s.queue[0]
		s.queue = s.queue[1:]
		remaining := len(s.queue)
		s.queueMu.Unlock()

		s.submitOne(s.startCtx, job)
		if remaining > 0 {
			s.sleep(s.startCtx, time.Duration(s.opts.MinerU.SubmitIntervalMS)*time.Millisecond)
		}
	}
}

func (s *Service) enqueueJob(job submitJob) {
	s.queueMu.Lock()
	s.queue = append(s.queue, job)
	s.queueCond.Signal()
	s.queueMu.Unlock()
}

// EnqueueBatch records submitting rows and queues valid items for upload.
func (s *Service) EnqueueBatch(ctx context.Context, keys []string) (Summary, error) {
	summary := Summary{Total: len(keys)}
	var queued, skippedDone, skippedRunning, noPDF, notFound atomic.Int64
	var firstErr error
	var errOnce sync.Once
	fail := func(err error) {
		errOnce.Do(func() { firstErr = err })
	}

	next := atomic.Int64{}
	workers := min(8, len(keys))
	var wg sync.WaitGroup
	for range workers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				index := int(next.Add(1) - 1)
				if index >= len(keys) {
					return
				}
				if err := ctx.Err(); err != nil {
					fail(err)
					return
				}
				key := keys[index]
				item, err := s.store.GetInternalItemByKey(ctx, key)
				if errors.Is(err, store.ErrNotFound) {
					notFound.Add(1)
					continue
				}
				if err != nil {
					fail(err)
					continue
				}
				existing, err := s.store.GetFullTextRow(ctx, item.ID)
				if err != nil {
					fail(err)
					continue
				}
				if existing != nil {
					if existing.State == "done" {
						skippedDone.Add(1)
						continue
					}
					if activeState(existing.State) {
						skippedRunning.Add(1)
						continue
					}
				}
				pdfRelPath, err := s.findPDFPath(ctx, item.ID)
				if err != nil {
					fail(err)
					continue
				}
				if pdfRelPath == "" {
					noPDF.Add(1)
					continue
				}
				if err := s.store.UpsertFullTextSubmission(
					ctx, item.ID, "submitting", nil, s.opts.MinerU.ModelVersion, nowString(),
				); err != nil {
					fail(err)
					continue
				}
				s.enqueueJob(submitJob{itemID: item.ID, key: key, pdfRelPath: pdfRelPath})
				queued.Add(1)
			}
		}()
	}
	wg.Wait()
	if firstErr != nil {
		return Summary{}, firstErr
	}
	summary.Queued = int(queued.Load())
	summary.SkippedDone = int(skippedDone.Load())
	summary.SkippedRunning = int(skippedRunning.Load())
	summary.NoPDF = int(noPDF.Load())
	summary.NotFound = int(notFound.Load())
	return summary, nil
}

// RetryFailed re-enqueues every failed row.
func (s *Service) RetryFailed(ctx context.Context) (Summary, error) {
	rows, err := s.store.ListFullTextRowsByState(ctx, "failed")
	if err != nil {
		return Summary{}, err
	}
	keys := make([]string, 0, len(rows))
	for _, row := range rows {
		if row.ItemKey != nil && *row.ItemKey != "" {
			keys = append(keys, *row.ItemKey)
		}
	}
	if len(keys) == 0 {
		return Summary{}, nil
	}
	return s.EnqueueBatch(ctx, keys)
}

// ParseItem submits one item synchronously and creates its pending row.
func (s *Service) ParseItem(ctx context.Context, key string, force bool) (*ParseResult, error) {
	item, err := s.store.GetInternalItemByKey(ctx, key)
	if errors.Is(err, store.ErrNotFound) {
		return nil, errors.New("item not found")
	}
	if err != nil {
		return nil, err
	}
	existing, err := s.store.GetFullTextRow(ctx, item.ID)
	if err != nil {
		return nil, err
	}
	if existing != nil && !force {
		if activeState(existing.State) {
			existing.ItemKey = stringPointer(key)
			return &ParseResult{FullTextRow: existing, AlreadyRunning: true}, nil
		}
		if existing.State == "done" {
			existing.ItemKey = stringPointer(key)
			return &ParseResult{FullTextRow: existing, AlreadyDone: true}, nil
		}
	}
	pdfRelPath, err := s.findPDFPath(ctx, item.ID)
	if err != nil {
		return nil, err
	}
	if pdfRelPath == "" {
		return nil, errors.New("no PDF attachment available to parse")
	}
	tempPath, size, cleanup, err := s.materializePDF(ctx, pdfRelPath)
	if err != nil {
		return nil, err
	}
	defer cleanup()
	batchID, err := s.client.SubmitLocalPDF(ctx, mineru.SubmitInput{
		FilePath: tempPath, FileName: key + ".pdf", Size: size,
	})
	if err != nil {
		return nil, err
	}
	if err := s.store.UpsertFullTextSubmission(
		ctx, item.ID, "pending", &batchID, s.opts.MinerU.ModelVersion, nowString(),
	); err != nil {
		return nil, err
	}
	row, err := s.store.GetFullTextRow(ctx, item.ID)
	if err != nil {
		return nil, err
	}
	if row != nil {
		row.ItemKey = stringPointer(key)
	}
	return &ParseResult{FullTextRow: row, JustSubmitted: true}, nil
}

// Delete removes a row and its extracted assets.
func (s *Service) Delete(ctx context.Context, key string) (bool, error) {
	row, err := s.store.GetFullTextRowByKey(ctx, key)
	if err != nil || row == nil {
		return false, err
	}
	if err := s.cleanupAssets(ctx, key); err != nil {
		return false, err
	}
	if err := s.store.DeleteFullTextRow(ctx, row.ItemID); err != nil {
		return false, err
	}
	return true, nil
}
