// Command otero runs the Go implementation of the Otero read-only API.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/TJ-IS/otero-go/internal/config"
	"github.com/TJ-IS/otero-go/internal/fulltext"
	"github.com/TJ-IS/otero-go/internal/httpapi"
	"github.com/TJ-IS/otero-go/internal/metadata"
	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

func main() {
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))

	if err := run(log); err != nil {
		log.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	metadata.CrossrefBaseURL = cfg.Recognizers.CrossrefURL
	metadata.ArxivURL = cfg.Recognizers.ArxivURL
	metadata.OpenLibraryURL = cfg.Recognizers.OpenLibraryURL
	metadata.UserAgent = cfg.Recognizers.UserAgent
	metadata.RecognizerTimeout = cfg.Recognizers.Timeout

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	st, err := store.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return fmt.Errorf("connect store: %w", err)
	}
	defer st.Close()

	objects, err := storage.New(storage.Config{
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
	if err != nil {
		return fmt.Errorf("init storage: %w", err)
	}
	log.Info("storage ready", "kind", objects.Kind())

	if len(os.Args) > 1 && os.Args[1] == "archive" {
		return fulltext.RunArchive(ctx, st, objects, os.Args[2:])
	}
	cache := func(kind string) *storage.Cache {
		if objects.Kind() != "s3" {
			return nil
		}
		cache, err := storage.NewCache(filepath.Join(cfg.CacheDir, kind), cfg.CacheBytes/2, cfg.CacheReserve)
		if err != nil {
			log.Warn("cache disabled", "kind", kind, "err", err)
		}
		return cache
	}
	fullTextService, err := fulltext.New(st, objects, log, fulltext.Options{
		MinerU: cfg.MinerU,
	})
	if err != nil {
		return fmt.Errorf("init fulltext service: %w", err)
	}
	fullTextService.Start(ctx)

	srv := &http.Server{
		Addr: fmt.Sprintf("%s:%d", cfg.Host, cfg.Port),
		Handler: httpapi.New(st, log, httpapi.Options{
			AuthSecret:       cfg.AuthSecret,
			AuthTTLSec:       cfg.AuthTTLSec,
			NonceTTLSec:      cfg.NonceTTLSec,
			PDFSigningSecret: cfg.PDFSigningSecret,
			PDFURLTTLSec:     cfg.PDFURLTTLSec,
			EditorWhitelist:  cfg.EditorWhitelist,
			Objects:          objects,
			Images:           cache("images"), PDFs: cache("pdfs"),
			FullText:    fullTextService,
			LLM:         cfg.LLM,
			Chat:        cfg.Chat,
			DatabaseURL: cfg.DatabaseURL,
			StorageAdmin: httpapi.AdminStorageConfig{
				Type: cfg.StorageType, Root: cfg.StorageRoot, Endpoint: cfg.S3Endpoint,
				Port: cfg.S3Port, UseSSL: cfg.S3UseSSL, Region: cfg.S3Region,
				Bucket: cfg.S3Bucket, AccessKey: cfg.S3AccessKey, SecretKey: cfg.S3SecretKey,
			},
		}),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Info("listening", "addr", srv.Addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
		log.Info("shutting down")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		return srv.Shutdown(shutdownCtx)
	}
}
