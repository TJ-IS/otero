package fulltext

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"time"

	"github.com/TJ-IS/otero-go/internal/mineru"
)

func (s *Service) submitOne(ctx context.Context, job submitJob) {
	tempPath, size, cleanup, err := s.materializePDF(ctx, job.pdfRelPath)
	if err != nil {
		s.failSubmission(ctx, job.itemID, job.key, err)
		return
	}
	defer cleanup()

	attempt := 0
	maxRetries := max(0, s.opts.MinerU.SubmitMaxRetries)
	for {
		batchID, err := s.client.SubmitLocalPDF(ctx, mineru.SubmitInput{
			FilePath: tempPath, FileName: job.key + ".pdf", Size: size,
		})
		if err == nil {
			if updateErr := s.store.MarkFullTextPending(ctx, job.itemID, batchID); updateErr != nil {
				s.log.Error("mark fulltext pending", "key", job.key, "err", updateErr)
			}
			return
		}
		var apiErr *mineru.Error
		status := 0
		if errors.As(err, &apiErr) {
			status = apiErr.Status
		}
		transient := status == 429 || status == 503 || status == 502
		if transient && attempt < maxRetries {
			delay := s.backoff(attempt)
			attempt++
			s.log.Warn(
				"fulltext submit throttled",
				"key", job.key, "status", status, "retry", attempt,
				"maxRetries", maxRetries, "delay", delay,
			)
			message := fmt.Sprintf("rate-limited, retry %d/%d", attempt, maxRetries)
			if updateErr := s.store.MarkFullTextRetry(ctx, job.itemID, message); updateErr != nil {
				s.log.Error("mark fulltext retry", "key", job.key, "err", updateErr)
			}
			s.sleep(ctx, delay)
			continue
		}
		s.failSubmission(ctx, job.itemID, job.key, err)
		return
	}
}

func (s *Service) failSubmission(ctx context.Context, itemID int, key string, err error) {
	var apiErr *mineru.Error
	code := ""
	if errors.As(err, &apiErr) {
		if apiErr.Status != 0 {
			code = fmt.Sprint(apiErr.Status)
		} else {
			code = apiErr.Code
		}
	}
	message := err.Error()
	if updateErr := s.store.MarkFullTextFailed(ctx, itemID, nil, &code, &message); updateErr != nil {
		s.log.Error("mark fulltext failed", "key", key, "err", updateErr)
	}
	s.log.Error("fulltext submit failed", "key", key, "err", err)
}

func (s *Service) backoff(attempt int) time.Duration {
	base := max(100, s.opts.MinerU.SubmitRetryBaseMS)
	capValue := max(base, s.opts.MinerU.SubmitRetryMaxMS)
	exp := min(capValue, base*(1<<attempt))
	if exp <= 0 {
		return 0
	}
	return time.Duration(rand.Int64N(int64(exp))) * time.Millisecond
}

func (s *Service) sleep(ctx context.Context, duration time.Duration) {
	if duration <= 0 {
		return
	}
	timer := time.NewTimer(duration)
	defer timer.Stop()
	select {
	case <-ctx.Done():
	case <-timer.C:
	}
}
