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
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"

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
	// ListInfo returns object names and sizes below a directory prefix.
	ListInfo(ctx context.Context, prefix string) ([]ObjectInfo, error)
	// Put writes one object, creating parent directories as needed.
	Put(ctx context.Context, objectName string, src io.Reader, size int64) error
	// Delete removes one object; a missing object is not an error.
	Delete(ctx context.Context, objectName string) error
	// DeletePrefix removes every object below prefix.
	DeletePrefix(ctx context.Context, prefix string) error
	// Kind identifies the backend for diagnostics ("filesystem" or "s3").
	Kind() string
	// BucketExists checks remote storage (always true for filesystem).
	BucketExists(ctx context.Context) (bool, error)
}

// ObjectInfo is one stored object with the size reconciliation needs.
type ObjectInfo struct {
	Name string
	Size int64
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

	Endpoint     string
	AccessKey    string
	SecretKey    string
	Bucket       string
	Region       string
	UseSSL       bool
	CreateBucket bool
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
	if prefix == "" {
		prefix = "."
	}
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

func (f *filesystem) ListInfo(ctx context.Context, prefix string) ([]ObjectInfo, error) {
	root, err := os.OpenRoot(f.root)
	if errors.Is(err, fs.ErrNotExist) {
		return []ObjectInfo{}, nil
	}
	if err != nil {
		return nil, err
	}
	defer root.Close()
	if prefix == "" {
		prefix = "."
	}
	out := []ObjectInfo{}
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
		if !entry.Type().IsRegular() {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		out = append(out, ObjectInfo{Name: name, Size: info.Size()})
		return nil
	})
	return out, err
}

func (f *filesystem) BucketExists(context.Context) (bool, error) { return true, nil }

func (f *filesystem) Put(_ context.Context, objectName string, src io.Reader, size int64) error {
	if !validObjectName(objectName) {
		return fmt.Errorf("invalid object name")
	}
	root, err := openRootForWrite(f.root)
	if err != nil {
		return err
	}
	defer root.Close()
	dir := path.Dir(objectName)
	if dir != "." {
		if err := root.MkdirAll(dir, 0o755); err != nil {
			return err
		}
	}
	// Retried uploads of the same content-addressed archive must be atomic
	// for readers already serving its version.
	temp := path.Join(dir, ".otero-upload-"+rand.Text())
	file, err := root.OpenFile(temp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	defer root.Remove(temp)
	written, copyErr := io.Copy(file, src)
	if err := file.Close(); err != nil {
		return err
	}
	if copyErr != nil {
		return copyErr
	}
	if size >= 0 && written != size {
		return io.ErrUnexpectedEOF
	}
	return root.Rename(temp, objectName)
}

func (f *filesystem) Delete(_ context.Context, objectName string) error {
	if !validObjectName(objectName) {
		return nil
	}
	root, err := os.OpenRoot(f.root)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer root.Close()
	err = root.Remove(objectName)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

func (f *filesystem) DeletePrefix(ctx context.Context, prefix string) error {
	names, err := f.List(ctx, prefix)
	if err != nil {
		return err
	}
	for _, name := range names {
		if err := f.Delete(ctx, name); err != nil {
			return err
		}
	}
	return nil
}

type s3Store struct {
	client       *minio.Client
	bucket       string
	bootstrap    sync.Mutex
	createBucket bool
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
	return &s3Store{client: client, bucket: cfg.Bucket, createBucket: cfg.CreateBucket}, nil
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
	objectPrefix := strings.TrimSuffix(prefix, "/")
	if objectPrefix != "" {
		objectPrefix += "/"
	}
	for obj := range s.client.ListObjects(ctx, s.bucket, minio.ListObjectsOptions{Prefix: objectPrefix, Recursive: true}) {
		if obj.Err != nil {
			return nil, obj.Err
		}
		names = append(names, obj.Key)
	}
	return names, ctx.Err()
}

func (s *s3Store) ListInfo(ctx context.Context, prefix string) ([]ObjectInfo, error) {
	out := []ObjectInfo{}
	objectPrefix := strings.TrimSuffix(prefix, "/")
	if objectPrefix != "" {
		objectPrefix += "/"
	}
	for obj := range s.client.ListObjects(ctx, s.bucket, minio.ListObjectsOptions{
		Prefix: objectPrefix, Recursive: true,
	}) {
		if obj.Err != nil {
			return nil, obj.Err
		}
		out = append(out, ObjectInfo{Name: obj.Key, Size: obj.Size})
	}
	return out, ctx.Err()
}

func (s *s3Store) BucketExists(ctx context.Context) (bool, error) {
	return s.client.BucketExists(ctx, s.bucket)
}

// Ensure the optional local bucket exists on the first write. Failed attempts can retry.
func (s *s3Store) ensureBucket(ctx context.Context) error {
	s.bootstrap.Lock()
	defer s.bootstrap.Unlock()
	if !s.createBucket {
		return nil
	}
	exists, err := s.BucketExists(ctx)
	if err != nil {
		return err
	}
	if !exists {
		if err = s.client.MakeBucket(ctx, s.bucket, minio.MakeBucketOptions{}); err != nil {
			if ok, _ := s.BucketExists(ctx); !ok {
				return err
			}
		}
	}
	s.createBucket = false
	return nil
}

func (s *s3Store) Put(ctx context.Context, objectName string, src io.Reader, size int64) error {
	if !validObjectName(objectName) {
		return fmt.Errorf("invalid object name")
	}
	if err := s.ensureBucket(ctx); err != nil {
		return err
	}
	_, err := s.client.PutObject(ctx, s.bucket, objectName, src, size, minio.PutObjectOptions{})
	return err
}

func (s *s3Store) Delete(ctx context.Context, objectName string) error {
	if !validObjectName(objectName) {
		return nil
	}
	return s.client.RemoveObject(ctx, s.bucket, objectName, minio.RemoveObjectOptions{})
}

func (s *s3Store) DeletePrefix(ctx context.Context, prefix string) error {
	names, err := s.List(ctx, prefix)
	if err != nil {
		return err
	}
	for _, name := range names {
		if err := s.Delete(ctx, name); err != nil {
			return err
		}
	}
	return nil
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

func validObjectName(name string) bool {
	return name != "" && !strings.HasPrefix(name, "/") && !strings.Contains(name, `\`) &&
		path.Clean(name) == name && name != "." && name != ".." &&
		!strings.HasPrefix(name, "../") && !strings.Contains(name, "/../")
}

func openRootForWrite(rootPath string) (*os.Root, error) {
	if err := os.MkdirAll(rootPath, 0o755); err != nil {
		return nil, err
	}
	return os.OpenRoot(rootPath)
}
