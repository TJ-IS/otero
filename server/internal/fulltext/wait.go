package fulltext

import (
	"context"
	"errors"
	"fmt"
	"sync/atomic"
	"time"

	"github.com/TJ-IS/otero-go/internal/store"
)

// Wait advances only the job submitted by this command.
func (s *Service) Wait(ctx context.Context, key string, interval time.Duration) error {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		row, err := s.store.FullTextForReader(ctx, key, true)
		if err != nil {
			return err
		}
		if row == nil {
			return errors.New("full-text task disappeared")
		}
		switch row.State {
		case "done":
			return nil
		case "failed":
			if row.ErrMsg != nil {
				return errors.New(*row.ErrMsg)
			}
			return fmt.Errorf("parse failed for %s", key)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
		}
		if row.MineruBatchID != nil {
			var done, failed atomic.Int64
			s.pollBatch(ctx, *row.MineruBatchID, []store.FullTextRow{*row}, &done, &failed)
		}
	}
}
