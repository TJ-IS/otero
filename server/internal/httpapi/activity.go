package httpapi

import (
	"bufio"
	"context"
	"io"
	"log/slog"
	"net"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/TJ-IS/otero-go/internal/store"
)

var (
	itemFullTextPath = regexp.MustCompile(`^/api/items/[^/]+/fulltext(?:/structure)?$`)
	itemDetailPath   = regexp.MustCompile(`^/api/items/[^/]+$`)
	attachmentFile   = regexp.MustCompile(`^/api/attachments/[^/]+/file$`)
)

func (s *Server) activityLog(next http.Handler) http.Handler {
	if s.store == nil {
		return next
	}
	return activityLogMiddleware(s.log, s.store.RecordActivity)(next)
}

type activityRecorder func(context.Context, store.ActivityInput) error

func activityLogMiddleware(log *slog.Logger, record activityRecorder) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if skipActivityLog(r) {
				next.ServeHTTP(w, r)
				return
			}
			started := time.Now()
			recorder := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
			next.ServeHTTP(recorder, r)
			info := authFrom(r.Context())
			in := store.ActivityInput{
				IP:         clientIP(r),
				UserAgent:  r.UserAgent(),
				Method:     r.Method,
				Path:       requestPath(r),
				Query:      r.URL.RawQuery,
				StatusCode: recorder.status,
				DurationMS: int(time.Since(started).Milliseconds()),
				Action:     deriveActivityAction(r),
			}
			if info != nil {
				in.AccountID = info.AccountID
				in.Address = info.Address
			}
			go func() {
				ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
				defer cancel()
				if err := record(ctx, in); err != nil {
					log.Warn("record activity", "err", err)
				}
			}()
		})
	}
}

type statusRecorder struct {
	http.ResponseWriter
	status      int
	wroteHeader bool
}

func (r *statusRecorder) WriteHeader(status int) {
	if r.wroteHeader {
		return
	}
	r.wroteHeader = true
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

func (r *statusRecorder) Write(p []byte) (int, error) {
	if !r.wroteHeader {
		r.WriteHeader(http.StatusOK)
	}
	return r.ResponseWriter.Write(p)
}

func (r *statusRecorder) Flush() {
	if flusher, ok := r.ResponseWriter.(http.Flusher); ok {
		flusher.Flush()
	}
}

func (r *statusRecorder) Unwrap() http.ResponseWriter {
	return r.ResponseWriter
}

func (r *statusRecorder) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	hijacker, ok := r.ResponseWriter.(http.Hijacker)
	if !ok {
		return nil, nil, http.ErrNotSupported
	}
	return hijacker.Hijack()
}

func (r *statusRecorder) Push(target string, opts *http.PushOptions) error {
	pusher, ok := r.ResponseWriter.(http.Pusher)
	if !ok {
		return http.ErrNotSupported
	}
	return pusher.Push(target, opts)
}

func (r *statusRecorder) ReadFrom(src io.Reader) (int64, error) {
	if !r.wroteHeader {
		r.WriteHeader(http.StatusOK)
	}
	if readerFrom, ok := r.ResponseWriter.(io.ReaderFrom); ok {
		return readerFrom.ReadFrom(src)
	}
	return io.Copy(r.ResponseWriter, src)
}

func requestPath(r *http.Request) string {
	path := r.URL.EscapedPath()
	if path == "" {
		path = r.URL.Path
	}
	return path
}

func clientIP(r *http.Request) string {
	if forwarded := r.Header.Get("X-Forwarded-For"); strings.TrimSpace(forwarded) != "" {
		return strings.TrimSpace(strings.Split(forwarded, ",")[0])
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil {
		return host
	}
	return r.RemoteAddr
}

func skipActivityLog(r *http.Request) bool {
	path := r.URL.Path
	switch {
	case path == "/health" || strings.HasPrefix(path, "/health/"):
		return true
	case strings.HasPrefix(path, "/api/open/v1"):
		return true
	case strings.HasPrefix(path, "/api/auth/nonce"):
		return true
	case strings.HasPrefix(path, "/api/activity"):
		return true
	}
	if r.Method == http.MethodGet || r.Method == http.MethodHead {
		if itemFullTextPath.MatchString(path) {
			return true
		}
		if strings.HasPrefix(path, "/api/attachments/") && strings.Contains(path, "/fulltext/") {
			return true
		}
	}
	return !strings.HasPrefix(path, "/api/")
}

func deriveActivityAction(r *http.Request) string {
	path := r.URL.Path
	switch {
	case strings.HasPrefix(path, "/api/auth/verify"):
		return "auth.verify"
	case strings.HasSuffix(path, "/pdf-url"):
		return "pdf.mint"
	case attachmentFile.MatchString(path):
		return "pdf.view"
	case strings.HasPrefix(path, "/api/admin/accounts") && r.Method != http.MethodGet:
		return "admin.role"
	case strings.HasPrefix(path, "/api/admin"):
		return "admin.request"
	case r.Method == http.MethodGet && itemDetailPath.MatchString(path):
		return "item.view"
	case strings.HasPrefix(path, "/api/items") && r.URL.Query().Get("search") != "":
		return "item.search"
	default:
		return "api.request"
	}
}
