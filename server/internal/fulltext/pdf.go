package fulltext

import (
	"context"
	"errors"
	"io"
	"os"

	"github.com/TJ-IS/otero-go/internal/storage"
)

func (s *Service) findPDFPath(ctx context.Context, itemID int) (string, error) {
	_, relPath, err := s.store.FindPDF(ctx, itemID, "")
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
