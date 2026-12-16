package storage

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
)

func TestCoalescedCacheAndEviction(t *testing.T) {
	dir := t.TempDir()
	cache, err := NewCache(dir, 6, 0)
	if err != nil {
		t.Fatal(err)
	}
	var calls atomic.Int32
	load := func(context.Context) (io.ReadCloser, int64, error) {
		calls.Add(1)
		return io.NopCloser(strings.NewReader("abc")), 3, nil
	}
	read := func(key string) {
		r, n, err := cache.Open(t.Context(), key, load)
		if err != nil {
			t.Error(err)
			return
		}
		defer r.Close()
		raw, err := io.ReadAll(r)
		if err != nil || n != 3 || string(raw) != "abc" {
			t.Errorf("bad cache entry %q: %v", raw, err)
		}
		if _, ok := r.(io.ReadSeeker); !ok {
			t.Error("cached PDF is not seekable")
		}
	}
	var wg sync.WaitGroup
	for range 24 {
		wg.Go(func() { read("pdf:v1") })
	}
	wg.Wait()
	if calls.Load() != 1 {
		t.Fatalf("got %d fills", calls.Load())
	}
	read("other")
	read("pdf:v1")
	read("pdf:v2")
	read("pdf:v1")
	if calls.Load() != 3 || cache.used != 6 || cache.entries[objectDigest("other")] != nil {
		t.Fatal("cache eviction or version invalidation failed")
	}
	cache, err = NewCache(dir, 6, 0)
	if err != nil {
		t.Fatal(err)
	}
	read("pdf:v2")
	if calls.Load() != 3 {
		t.Fatal("failed to reuse cache after restart")
	}
}

func TestCacheDiscardsFailedFill(t *testing.T) {
	cache, err := NewCache(t.TempDir(), 1024, 0)
	if err != nil {
		t.Fatal(err)
	}
	loader := func(context.Context) (io.ReadCloser, int64, error) {
		return io.NopCloser(strings.NewReader("oops")), 32, nil
	}
	r, _, err := cache.Open(t.Context(), "a", loader)
	if err != nil {
		t.Fatal(err)
	}
	r.Close()
	if cache.used != 0 || cache.order.Len() != 0 {
		t.Fatal("partial cache entry published")
	}
}

func TestS3MemberRangeUsesOneGET(t *testing.T) {
	var count atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		count.Add(1)
		if r.Method != "GET" || r.Header.Get("Range") != "bytes=5-7" {
			t.Errorf("unexpected %s %s", r.Method, r.Header.Get("Range"))
		}
		w.Header().Set("Content-Range", "bytes 5-7/20")
		w.Header().Set("Content-Length", "3")
		w.Header().Set("Last-Modified", "Mon, 01 Jan 2024 00:00:00 GMT")
		w.WriteHeader(http.StatusPartialContent)
		fmt.Fprint(w, "jpg")
	}))
	defer server.Close()
	objects, err := New(Config{Type: "s3", Endpoint: strings.TrimPrefix(server.URL, "http://"), Bucket: "test-otero", Region: "us-east-1"})
	if err != nil {
		t.Fatal(err)
	}
	raw, err := ReadBytes(t.Context(), objects, "a.zip", 5, 3, 100)
	if err != nil || !bytes.Equal(raw, []byte("jpg")) || count.Load() != 1 {
		t.Fatalf("read %q, calls %d, error %v", raw, count.Load(), err)
	}
	local, err := New(Config{Root: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if err := local.Put(t.Context(), "b.zip", bytes.NewReader(raw), 3); err != nil {
		t.Fatal(err)
	}
	if _, err = ReadBytes(t.Context(), local, "b.zip", 2, 2, 100); !errors.Is(err, io.ErrUnexpectedEOF) {
		t.Fatalf("truncated range: %v", err)
	}
}
