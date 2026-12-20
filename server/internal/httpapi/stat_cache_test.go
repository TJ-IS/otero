package httpapi

import (
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/TJ-IS/otero-go/internal/store"
)

func TestStatisticsIsolation(t *testing.T) {
	s := &Server{store: &store.Store{}}
	calls := 0
	status := http.StatusOK
	handler := s.serveStatistics(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		writeJSON(w, status, calls)
	}))
	scope := &store.Scope{Code: "ais", Version: "1"}
	get := func(path, want string) {
		t.Helper()
		req := httptest.NewRequestWithContext(store.WithScope(t.Context(), scope), "GET", path, nil)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != status || w.Body.String() != want {
			t.Fatalf("%s: got %d %q, want %d %q", path, w.Code, w.Body.String(), status, want)
		}
	}
	const path = "/api/stats/overview"
	get(path, "1")
	get(path, "1")
	scope.Editor = true
	get(path, "2")
	scope.Editor = false
	scope.Code = "all"
	get(path, "3")
	scope.Version = "2"
	get(path, "4")
	get(path+"?refresh=1", "5")
	get(path, "5")
	s.store.InvalidateStatistics()
	status = http.StatusInternalServerError
	get(path, "6")
	status = http.StatusOK
	get(path, "7")
	get(path+"?q=abc", "8")
	get(path+"?q=abc", "9")
	get("/api/open/v1/articles", "10")
	get("/api/open/v1/articles", "11")
}

func TestStatisticsConcurrentExpiry(t *testing.T) {
	var cache statsCache[string, int32]
	var calls atomic.Int32
	load := func(time.Time) (int32, bool) { return calls.Add(1), true }
	first := cache.get(t.Context(), "all", 2, false, load)
	first.generated = time.Now().Add(-statsTTL)
	var group sync.WaitGroup
	for range 20 {
		group.Go(func() {
			entry := cache.get(t.Context(), "all", 2, false, load)
			if entry == nil || entry.value != 2 {
				t.Errorf("unexpected snapshot: %v", entry)
			}
		})
	}
	group.Wait()
	if calls.Load() != 2 {
		t.Fatalf("computed %d snapshots", calls.Load())
	}
}

func TestResourceInvalidationKeepsAuthorStatistics(t *testing.T) {
	s := &Server{store: &store.Store{}}
	calls := 0
	handler := s.serveStatistics(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		writeJSON(w, http.StatusOK, calls)
	}))
	scope := &store.Scope{Code: "ais", Version: "1"}
	get := func(path, want string) {
		t.Helper()
		req := httptest.NewRequestWithContext(store.WithScope(t.Context(), scope), "GET", path, nil)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Body.String() != want {
			t.Fatalf("%s: got %q, want %q", path, w.Body.String(), want)
		}
	}

	get("/api/authors/analytics", "1")
	get("/api/stats/overview", "2")
	s.store.InvalidateResourceStatistics()
	get("/api/authors/analytics", "1")
	get("/api/stats/overview", "3")
}
