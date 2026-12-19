package fulltext

import (
	"context"
	"time"
)

func (s *Service) pollLoop(ctx context.Context) {
	defer s.pollWG.Done()
	interval := max(2*time.Second, time.Duration(s.opts.MinerU.PollIntervalMS)*time.Millisecond)
	first := time.NewTimer(time.Second)
	defer first.Stop()
	select {
	case <-ctx.Done():
		return
	case <-first.C:
		s.tick(ctx)
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.tick(ctx)
		}
	}
}

func (s *Service) tick(ctx context.Context) {
	result, err := s.PollOnce(ctx)
	if err != nil {
		s.log.Error("fulltext worker tick failed", "err", err)
		return
	}
	if result.Queued > 0 {
		s.log.Info(
			"fulltext tick",
			"batches", result.Queued,
			"finalized", result.SkippedDone,
			"failed", result.SkippedRunning,
		)
	}
}

func (s *Service) recoverSubmitting(ctx context.Context) error {
	rows, err := s.store.ListFullTextRowsByState(ctx, "submitting")
	if err != nil {
		return err
	}
	if len(rows) == 0 {
		return nil
	}
	s.log.Info("recovering interrupted fulltext submissions", "count", len(rows))
	for _, row := range rows {
		if row.ItemKey == nil {
			continue
		}
		pdfRelPath, err := s.findPDFPath(ctx, row.ItemID)
		if err != nil {
			return err
		}
		if pdfRelPath == "" {
			message := "no PDF attachment"
			if err := s.store.MarkFullTextFailed(ctx, row.ItemID, row.MineruBatchID, nil, &message); err != nil {
				return err
			}
			continue
		}
		if err := s.store.TouchFullTextSubmittedAt(ctx, row.ItemID, nowString()); err != nil {
			return err
		}
		s.enqueueJob(submitJob{itemID: row.ItemID, key: *row.ItemKey, pdfRelPath: pdfRelPath})
	}
	return nil
}
