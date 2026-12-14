// Package fulltext runs the MinerU submission queue, polling worker, asset
// extraction, and PostgreSQL full-text indexing.
package fulltext

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/rand/v2"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/TJ-IS/otero-go/internal/config"
	"github.com/TJ-IS/otero-go/internal/mineru"
	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

const staleSubmissionAge = 45 * time.Minute

// Options configures storage and MinerU behavior.
type Options struct {
	StorageRoot string
	UseS3       bool
	MinerU      config.MinerUConfig
}

// Summary is returned by batch enqueue and retry operations.
type Summary struct {
	Queued         int `json:"queued"`
	SkippedDone    int `json:"skippedDone"`
	SkippedRunning int `json:"skippedRunning"`
	NoPDF          int `json:"noPdf"`
	NotFound       int `json:"notFound"`
	Total          int `json:"total"`
}

// ParseResult adds the state flags returned by POST /fulltext/parse.
type ParseResult struct {
	*store.FullTextRow
	AlreadyRunning bool `json:"alreadyRunning,omitempty"`
	AlreadyDone    bool `json:"alreadyDone,omitempty"`
	JustSubmitted  bool `json:"justSubmitted,omitempty"`
}

// Service owns the in-process submission queue and polling worker.
type Service struct {
	store   *store.Store
	objects storage.Store
	log     *slog.Logger
	client  *mineru.Client
	opts    Options

	root     string
	useS3    bool
	startCtx context.Context

	startOnce sync.Once
	queueMu   sync.Mutex
	queueCond *sync.Cond
	queue     []submitJob
	closed    bool
	submitWG  sync.WaitGroup
	pollWG    sync.WaitGroup
}

type submitJob struct {
	itemID     int
	key        string
	pdfRelPath string
}

// New builds a full-text service.
func New(st *store.Store, objects storage.Store, log *slog.Logger, opts Options) (*Service, error) {
	root := opts.StorageRoot
	if !opts.UseS3 {
		absolute, err := filepath.Abs(root)
		if err != nil {
			return nil, err
		}
		if err := os.MkdirAll(absolute, 0o755); err != nil {
			return nil, err
		}
		root = absolute
	}
	service := &Service{
		store: st, objects: objects, log: log, opts: opts, root: root, useS3: opts.UseS3,
		client: mineru.New(mineru.Config{
			Endpoint:      opts.MinerU.Endpoint,
			Tokens:        opts.MinerU.Tokens,
			ModelVersion:  opts.MinerU.ModelVersion,
			Language:      opts.MinerU.Language,
			EnableFormula: opts.MinerU.EnableFormula,
			EnableTable:   opts.MinerU.EnableTable,
		}),
	}
	service.queueCond = sync.NewCond(&service.queueMu)
	return service, nil
}

// Start launches submit workers and, when tokens exist, recovery and polling.
func (s *Service) Start(ctx context.Context) {
	s.startOnce.Do(func() {
		s.startCtx = ctx
		submitConcurrency := clamp(s.opts.MinerU.SubmitConcurrency, 1, 4)
		for range submitConcurrency {
			s.submitWG.Add(1)
			go s.submitWorker()
		}
		go func() {
			<-ctx.Done()
			s.queueMu.Lock()
			s.closed = true
			s.queueCond.Broadcast()
			s.queueMu.Unlock()
		}()

		if len(s.opts.MinerU.Tokens) == 0 {
			s.log.Warn("OTERO_MINERU_TOKEN not set; fulltext worker disabled")
			return
		}
		if err := s.recoverSubmitting(ctx); err != nil {
			s.log.Error("recover submitting fulltext rows", "err", err)
		}
		s.pollWG.Add(1)
		go s.pollLoop(ctx)
		s.log.Info(
			"fulltext worker started",
			"pollInterval", max(2*time.Second, time.Duration(s.opts.MinerU.PollIntervalMS)*time.Millisecond),
			"tokens", len(s.opts.MinerU.Tokens),
		)
	})
}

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
				if err := s.cleanupAssets(ctx, key); err != nil {
					fail(err)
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
	if err := s.cleanupAssets(ctx, key); err != nil {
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
	if updateErr := s.store.MarkFullTextFailed(ctx, itemID, &code, &message); updateErr != nil {
		s.log.Error("mark fulltext failed", "key", key, "err", updateErr)
	}
	s.log.Error("fulltext submit failed", "key", key, "err", err)
}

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
			if err := s.store.MarkFullTextFailed(ctx, row.ItemID, nil, &message); err != nil {
				s.log.Error("mark fulltext parse failed", "key", *row.ItemKey, "err", err)
			}
			failed.Add(1)
		default:
			var extracted, total *int
			if item.ExtractProgress != nil {
				extracted = item.ExtractProgress.ExtractedPages
				total = item.ExtractProgress.TotalPages
			}
			if err := s.store.MarkFullTextProgress(
				ctx, row.ItemID, mapMinerUState(item.State), extracted, total,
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
		if updateErr := s.store.MarkFullTextFailed(ctx, row.ItemID, &code, &message); updateErr != nil {
			s.log.Error("mark unreachable batch failed", "batch", batchID, "err", updateErr)
			continue
		}
		failed.Add(1)
	}
}

func (s *Service) finalizeDone(ctx context.Context, row store.FullTextRow, zipURL string) error {
	var localDir string
	if s.useS3 {
		dir, err := os.MkdirTemp("", "otero-fulltext-"+*row.ItemKey+"-")
		if err != nil {
			return err
		}
		localDir = dir
		defer os.RemoveAll(localDir)
	} else {
		localDir = filepath.Join(s.root, filepath.FromSlash(storage.AssetDirForKey(*row.ItemKey)))
	}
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
	pruneUnusedMineruFiles(localDir)

	var markdownPath, assetDir string
	if s.useS3 {
		prefix := storage.AssetDirForKey(*row.ItemKey)
		if err := s.objects.DeletePrefix(ctx, prefix); err != nil {
			return err
		}
		if err := s.uploadDirectory(ctx, localDir, prefix); err != nil {
			return err
		}
		relative, err := filepath.Rel(localDir, fullMarkdownPath)
		if err != nil {
			return err
		}
		markdownPath = prefix + "/" + filepath.ToSlash(relative)
		assetDir = prefix
	} else {
		relativeMarkdown, err := filepath.Rel(s.root, fullMarkdownPath)
		if err != nil {
			return err
		}
		relativeDir, err := filepath.Rel(s.root, localDir)
		if err != nil {
			return err
		}
		markdownPath = filepath.ToSlash(relativeMarkdown)
		assetDir = filepath.ToSlash(relativeDir)
	}
	if err := s.store.MarkFullTextDone(ctx, row.ItemID, markdownPath, assetDir, nowString()); err != nil {
		return err
	}
	if err := s.indexFullText(ctx, row.ItemID, &rewritten, &markdownPath); err != nil {
		s.log.Error("fulltext index failed", "itemID", row.ItemID, "err", err)
	}
	return nil
}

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
			if err := s.store.MarkFullTextFailed(ctx, row.ItemID, nil, &message); err != nil {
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

func (s *Service) findPDFPath(ctx context.Context, itemID int) (string, error) {
	relPath, err := s.store.FindPDFPathByParent(ctx, itemID)
	if err != nil || relPath == "" {
		return "", err
	}
	reader, _, err := s.objects.Open(ctx, relPath)
	if errors.Is(err, storage.ErrNotFound) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return relPath, reader.Close()
}

func (s *Service) materializePDF(ctx context.Context, relPath string) (string, int64, func(), error) {
	reader, size, err := s.objects.Open(ctx, relPath)
	if err != nil {
		return "", 0, nil, err
	}
	temp, err := os.CreateTemp("", "otero-pdf-*.pdf")
	if err != nil {
		_ = reader.Close()
		return "", 0, nil, err
	}
	path := temp.Name()
	cleanup := func() { _ = os.Remove(path) }
	if _, err := io.Copy(temp, reader); err != nil {
		_ = temp.Close()
		_ = reader.Close()
		cleanup()
		return "", 0, nil, err
	}
	if err := temp.Close(); err != nil {
		_ = reader.Close()
		cleanup()
		return "", 0, nil, err
	}
	if err := reader.Close(); err != nil {
		cleanup()
		return "", 0, nil, err
	}
	return path, size, cleanup, nil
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

func activeState(state string) bool {
	switch state {
	case "submitting", "pending", "running", "converting":
		return true
	default:
		return false
	}
}

func mapMinerUState(state string) string {
	switch state {
	case "", "waiting-file", "uploading":
		return "pending"
	default:
		return state
	}
}

func nowString() string {
	return time.Now().UTC().Format("2006-01-02 15:04:05")
}

func parseSubmittedAt(value *string) time.Time {
	if value == nil || strings.TrimSpace(*value) == "" {
		return time.Time{}
	}
	raw := strings.TrimSpace(*value)
	if !strings.Contains(raw, "T") {
		raw = strings.Replace(raw, " ", "T", 1)
	}
	zonePart := ""
	if len(raw) > 10 {
		zonePart = raw[10:]
	}
	if !strings.HasSuffix(raw, "Z") && !strings.Contains(zonePart, "+") && !strings.Contains(zonePart, "-") {
		raw += "Z"
	}
	parsed, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		return time.Time{}
	}
	return parsed
}

func stringPointer(value string) *string { return &value }

func clamp(value, low, high int) int {
	if value < low {
		return low
	}
	if value > high {
		return high
	}
	return value
}
