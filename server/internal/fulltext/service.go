// Package fulltext runs the MinerU queue, extracts assets and indexes article text.
package fulltext

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/TJ-IS/otero-go/internal/config"
	"github.com/TJ-IS/otero-go/internal/mineru"
	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

const staleSubmissionAge = 45 * time.Minute

// Options configures storage and MinerU behavior.
type Options struct {
	MinerU config.MinerUConfig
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
	service := &Service{
		store: st, objects: objects, log: log, opts: opts,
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
