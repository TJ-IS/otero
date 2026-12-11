// Package storage abstracts the object store behind PDFs and full-text assets.
//
// Two backends exist, matching the Node implementation: a local filesystem
// rooted at data/storage, and any S3-compatible API (Cloudflare R2, MinIO).
// Object names are identical in both, so a database row is portable between
// them: "<key[:2]>/<key>.<ext>" for files, "<key[:2]>/<key>/fulltext/…" for
// MinerU output.
package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

// ErrNotFound reports a missing object in either backend.
var ErrNotFound = errors.New("object not found")

// Store is the minimal surface the HTTP layer needs.
type Store interface {
	// Open returns a reader plus the object size, or ErrNotFound.
	Open(ctx context.Context, objectName string) (io.ReadCloser, int64, error)
	// List returns the object names below a directory prefix.
	List(ctx context.Context, prefix string) ([]string, error)
	// Kind identifies the backend for diagnostics ("filesystem" or "s3").
	Kind() string
}

// ObjectPathForKey mirrors storagePathForKey(): "<key[:2]>/<key>.<ext>".
func ObjectPathForKey(key, ext string) string {
	if len(key) < 2 {
		return key + "." + ext
	}
	return path.Join(key[:2], key+"."+ext)
}

// FullTextMarkdownPath mirrors the MinerU layout used by the Node service.
func FullTextMarkdownPath(key string) string {
	return path.Join(AssetDirForKey(key), "full.md")
}

// AssetDirForKey is the directory holding MinerU output for one item.
func AssetDirForKey(key string) string {
	if len(key) < 2 {
		return path.Join(key, "fulltext")
	}
	return path.Join(key[:2], key, "fulltext")
}

// Config selects and configures a backend.
type Config struct {
	// Type is "filesystem" or "s3". An empty value means filesystem.
	Type string
	// Root is the local storage directory (filesystem backend only).
	Root string
	// Overlay holds a writable local copy of selected S3 objects.
	Overlay string

	Endpoint  string
	AccessKey string
	SecretKey string
	Bucket    string
	Region    string
	UseSSL    bool
}

// New builds the configured backend.
func New(cfg Config) (Store, error) {
	if strings.EqualFold(cfg.Type, "s3") || strings.EqualFold(cfg.Type, "minio") {
		remote, err := newS3(cfg)
		if err != nil {
			return nil, err
		}
		if cfg.Overlay != "" {
			return &overlay{remote: remote, local: &filesystem{root: filepath.Join(cfg.Overlay, "objects")}, deleted: filepath.Join(cfg.Overlay, "deleted")}, nil
		}
		return remote, nil
	}
	return &filesystem{root: cfg.Root}, nil
}

type filesystem struct {
	root string
}

func (f *filesystem) Kind() string { return "filesystem" }

func (f *filesystem) Open(_ context.Context, objectName string) (io.ReadCloser, int64, error) {
	root, err := os.OpenRoot(f.root)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, 0, ErrNotFound
	}
	if err != nil {
		return nil, 0, err
	}
	defer root.Close()
	if filepath.IsAbs(objectName) {
		base, err := filepath.Abs(f.root)
		if err != nil {
			return nil, 0, err
		}
		objectName, err = filepath.Rel(base, objectName)
		if err != nil {
			return nil, 0, err
		}
	}
	if !filepath.IsLocal(objectName) {
		return nil, 0, ErrNotFound
	}
	return openFile(root, objectName)
}

func (f *filesystem) List(ctx context.Context, prefix string) ([]string, error) {
	root, err := os.OpenRoot(f.root)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer root.Close()
	var names []string
	err = fs.WalkDir(root.FS(), prefix, func(name string, entry fs.DirEntry, err error) error {
		if name == prefix && errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		if entry.Type().IsRegular() {
			names = append(names, name)
		}
		return nil
	})
	return names, err
}

type s3Store struct {
	client *minio.Client
	bucket string
}

func newS3(cfg Config) (*s3Store, error) {
	client, err := minio.New(cfg.Endpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.AccessKey, cfg.SecretKey, ""),
		Secure: cfg.UseSSL,
		Region: cfg.Region,
	})
	if err != nil {
		return nil, fmt.Errorf("create s3 client: %w", err)
	}
	return &s3Store{client: client, bucket: cfg.Bucket}, nil
}

func (s *s3Store) Kind() string { return "s3" }

func (s *s3Store) Open(ctx context.Context, objectName string) (io.ReadCloser, int64, error) {
	obj, err := s.client.GetObject(ctx, s.bucket, objectName, minio.GetObjectOptions{})
	if err != nil {
		return nil, 0, mapS3Error(err)
	}
	info, err := obj.Stat()
	if err != nil {
		_ = obj.Close()
		return nil, 0, mapS3Error(err)
	}
	return obj, info.Size, nil
}

func (s *s3Store) List(ctx context.Context, prefix string) ([]string, error) {
	var names []string
	for obj := range s.client.ListObjects(ctx, s.bucket, minio.ListObjectsOptions{Prefix: strings.TrimSuffix(prefix, "/") + "/", Recursive: true}) {
		if obj.Err != nil {
			return nil, obj.Err
		}
		names = append(names, obj.Key)
	}
	return names, ctx.Err()
}

// mapS3Error translates minio's "no such key" into ErrNotFound.
func mapS3Error(err error) error {
	if err == nil {
		return nil
	}
	resp := minio.ToErrorResponse(err)
	switch resp.Code {
	case "NoSuchKey", "NoSuchObject", "NotFound":
		return ErrNotFound
	}
	return err
}
