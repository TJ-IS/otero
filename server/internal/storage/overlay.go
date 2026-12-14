package storage

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// overlay reads the same local copy and deletion markers as the Node storage
// service this backend replaced.
type overlay struct {
	remote  Store
	local   *filesystem
	deleted string
}

func (o *overlay) Kind() string { return "s3-overlay" }

func objectDigest(name string) string {
	digest := sha256.Sum256([]byte(name))
	return hex.EncodeToString(digest[:])
}

func (o *overlay) Open(ctx context.Context, name string) (io.ReadCloser, int64, error) {
	reader, size, err := o.local.Open(ctx, name)
	if !errors.Is(err, ErrNotFound) {
		return reader, size, err
	}
	_, err = os.Stat(filepath.Join(o.deleted, objectDigest(name)))
	if err == nil {
		return nil, 0, ErrNotFound
	}
	if !errors.Is(err, fs.ErrNotExist) {
		return nil, 0, err
	}
	return o.remote.Open(ctx, name)
}

func (o *overlay) List(ctx context.Context, prefix string) ([]string, error) {
	local, err := o.local.List(ctx, prefix)
	if err != nil {
		return nil, err
	}
	remote, err := o.remote.List(ctx, prefix)
	if err != nil && len(local) == 0 {
		return nil, err
	}
	entries, err := os.ReadDir(o.deleted)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	deleted := make(map[string]bool, len(entries))
	for _, entry := range entries {
		deleted[entry.Name()] = true
	}
	seen := make(map[string]bool, len(local))
	names := make([]string, 0, len(local)+len(remote))
	for _, name := range local {
		if strings.HasPrefix(filepath.Base(name), ".otero-upload-") {
			continue
		}
		seen[name] = true
		names = append(names, name)
	}
	for _, name := range remote {
		if !seen[name] && !deleted[objectDigest(name)] {
			names = append(names, name)
		}
	}
	return names, nil
}

func (o *overlay) ListInfo(ctx context.Context, prefix string) ([]ObjectInfo, error) {
	names, err := o.List(ctx, prefix)
	if err != nil {
		return nil, err
	}
	out := make([]ObjectInfo, 0, len(names))
	for _, name := range names {
		reader, size, err := o.Open(ctx, name)
		if err != nil {
			continue
		}
		_ = reader.Close()
		out = append(out, ObjectInfo{Name: name, Size: size})
	}
	return out, nil
}

func (o *overlay) BucketExists(ctx context.Context) (bool, error) {
	return o.remote.BucketExists(ctx)
}

func (o *overlay) Put(ctx context.Context, name string, src io.Reader, size int64) error {
	return o.local.Put(ctx, name, src, size)
}

func (o *overlay) Delete(_ context.Context, name string) error {
	if !validObjectName(name) {
		return nil
	}
	if err := o.local.Delete(context.Background(), name); err != nil {
		return err
	}
	if err := os.MkdirAll(o.deleted, 0o755); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(o.deleted, objectDigest(name)), nil, 0o644)
}

func (o *overlay) DeletePrefix(ctx context.Context, prefix string) error {
	names, err := o.List(ctx, prefix)
	if err != nil {
		return err
	}
	for _, name := range names {
		if err := o.Delete(ctx, name); err != nil {
			return err
		}
	}
	return nil
}
