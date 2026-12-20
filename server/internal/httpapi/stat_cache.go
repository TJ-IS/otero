package httpapi

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/TJ-IS/otero-go/internal/store"
)

const statsTTL = 5 * time.Minute

type statsKey struct {
	path, query, edition string
	editor               bool
	revision             uint64
}

type statsEntry[T any] struct {
	ready     chan struct{}
	generated time.Time
	value     T
}

type statsCache[K comparable, T any] struct {
	mu      sync.Mutex
	entries map[K]*statsEntry[T]
}

// Only the first request computes a snapshot. Canceled requests and failed or
// oversized responses release followers without caching a partial result.
func (c *statsCache[K, T]) get(ctx context.Context, key K, limit int, force bool, load func(time.Time) (T, bool)) *statsEntry[T] {
	for {
		c.mu.Lock()
		if c.entries == nil {
			c.entries = make(map[K]*statsEntry[T])
		}
		entry := c.entries[key]
		if entry != nil && entry.ready != nil {
			ready := entry.ready
			c.mu.Unlock()
			select {
			case <-ctx.Done():
				return nil
			case <-ready:
				force = false
				continue
			}
		}
		if entry != nil && !force && time.Since(entry.generated) < statsTTL {
			c.mu.Unlock()
			return entry
		}
		if entry == nil && len(c.entries) >= limit {
			var oldest *statsEntry[T]
			var victim K
			for k, e := range c.entries {
				if e.ready == nil && (oldest == nil || e.generated.Before(oldest.generated)) {
					victim, oldest = k, e
				}
			}
			if oldest == nil {
				c.mu.Unlock()
				stamp := time.Now().UTC()
				value, _ := load(stamp)
				return &statsEntry[T]{value: value, generated: stamp}
			}
			delete(c.entries, victim)
		}
		entry = &statsEntry[T]{ready: make(chan struct{}), generated: time.Now().UTC()}
		c.entries[key] = entry
		c.mu.Unlock()
		var keep bool
		defer func() {
			c.mu.Lock()
			defer c.mu.Unlock()
			close(entry.ready)
			entry.ready = nil
			if !keep {
				delete(c.entries, key)
			}
		}()
		entry.value, keep = load(entry.generated)
		return entry
	}
}

func cacheStatistics(path string) bool {
	switch path {
	case "/api/open/v1/stats/overview", "/api/open/v1/stats/timeline", "/api/open/v1/facets", "/api/open/v1/journals", "/api/journals", "/api/authors/analytics", "/api/authors/graph":
		return true
	}
	return strings.HasPrefix(path, "/api/stats/") && path != "/api/stats/ingestion"
}

func resourceStatistics(path string) bool {
	switch path {
	case "/api/open/v1/stats/overview", "/api/open/v1/facets", "/api/stats/overview", "/api/stats/journals", "/api/stats/fulltext":
		return true
	default:
		return false
	}
}

// The handlers here use writeJSON, which writes one complete response. Bound
// both the number of retained entries and the size of each payload.
type statsWriter struct {
	http.ResponseWriter
	status int
	body   []byte
}

func (w *statsWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}
func (w *statsWriter) Write(body []byte) (int, error) {
	if w.status == http.StatusOK && len(body) <= 2<<20 {
		w.body = append([]byte(nil), body...)
	}
	return w.ResponseWriter.Write(body)
}

func (s *Server) serveStatistics(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := r.URL.Path
		if r.Method != http.MethodGet {
			if strings.HasPrefix(path, "/api/items") || strings.HasPrefix(path, "/api/import/") || strings.HasPrefix(path, "/api/admin/trash") {
				defer s.store.InvalidateStatistics()
				defer s.trees.Clear()
			}
			next.ServeHTTP(w, r)
			return
		}
		if !cacheStatistics(path) || r.URL.Query().Get("q") != "" || len(r.URL.RawQuery) > 2048 {
			next.ServeHTTP(w, r)
			return
		}
		scope := store.CurrentScope(r.Context())
		query := r.URL.Query()
		force := query.Get("refresh") == "1"
		query.Del("refresh")
		revision := s.store.StatsRevision()
		if resourceStatistics(path) {
			revision = s.store.ResourceStatsRevision()
		}
		key := statsKey{path, query.Encode(), scope.Code + ":" + scope.Version, scope.Editor, revision}
		sent := false
		entry := s.stats.get(r.Context(), key, 96, force, func(generated time.Time) ([]byte, bool) {
			w.Header().Set("X-Stats-Generated-At", generated.Format(time.RFC3339Nano))
			out := &statsWriter{ResponseWriter: w}
			next.ServeHTTP(out, r)
			sent = true
			return out.body, out.body != nil
		})
		if entry == nil || sent {
			return
		}
		w.Header().Set("X-Stats-Generated-At", entry.generated.Format(time.RFC3339Nano))
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_, _ = w.Write(entry.value)
	})
}
