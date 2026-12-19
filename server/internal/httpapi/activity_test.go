package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/TJ-IS/otero-go/internal/store"
)

func TestActivityLogCapturesMetadataAndKeepsStreaming(t *testing.T) {
	records := make(chan store.ActivityInput, 1)
	handler := activityLogMiddleware(
		slog.New(slog.DiscardHandler),
		func(_ context.Context, in store.ActivityInput) error {
			records <- in
			return nil
		},
	)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		flusher, ok := w.(http.Flusher)
		if !ok {
			t.Fatal("wrapped response writer does not support flushing")
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte("data: first\n\n"))
		flusher.Flush()
	}))

	request := httptest.NewRequest(http.MethodGet, "/api/items/KEY/export?token=secret&source=reader", nil)
	request.Header.Set("User-Agent", "activity-test")
	request.Header.Set("X-Forwarded-For", "203.0.113.9, 10.0.0.2")
	request = request.WithContext(withAuth(request.Context(), &authInfo{AccountID: 7, Address: "0xabc"}))
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)

	if response.Code != http.StatusCreated {
		t.Fatalf("status = %d, want %d", response.Code, http.StatusCreated)
	}
	if response.Header().Get("Content-Type") != "text/event-stream" {
		t.Fatalf("content type = %q", response.Header().Get("Content-Type"))
	}
	if response.Body.String() != "data: first\n\n" {
		t.Fatalf("body = %q", response.Body.String())
	}

	select {
	case got := <-records:
		if got.AccountID != 7 || got.Address != "0xabc" {
			t.Fatalf("auth metadata = %+v", got)
		}
		if got.IP != "203.0.113.9" || got.UserAgent != "activity-test" {
			t.Fatalf("request metadata = %+v", got)
		}
		if got.Method != http.MethodGet || got.Path != "/api/items/KEY/export" {
			t.Fatalf("request identity = %+v", got)
		}
		if got.Query != "token=secret&source=reader" {
			t.Fatalf("query = %q", got.Query)
		}
		if got.StatusCode != http.StatusCreated || got.Action != "api.request" {
			t.Fatalf("response metadata = %+v", got)
		}
	case <-time.After(time.Second):
		t.Fatal("activity was not recorded")
	}
}

func TestActivityLogSkipAndActionRules(t *testing.T) {
	for _, test := range []struct {
		method string
		path   string
		skip   bool
	}{
		{http.MethodGet, "/health", true},
		{http.MethodGet, "/api/open/v1/articles", true},
		{http.MethodGet, "/api/auth/nonce", true},
		{http.MethodGet, "/api/activity/client", true},
		{http.MethodGet, "/api/items/KEY/fulltext", true},
		{http.MethodGet, "/api/items/KEY/fulltext/structure", true},
		{http.MethodGet, "/api/attachments/KEY/fulltext/image.png", true},
		{http.MethodGet, "/library", true},
		{http.MethodPost, "/api/items/KEY/fulltext", false},
		{http.MethodPost, "/api/items", false},
	} {
		request := httptest.NewRequest(test.method, test.path, nil)
		if got := skipActivityLog(request); got != test.skip {
			t.Errorf("%s %s: skip = %v, want %v", test.method, test.path, got, test.skip)
		}
	}

	for _, test := range []struct {
		method string
		path   string
		query  string
		action string
	}{
		{http.MethodPost, "/api/auth/verify", "", "auth.verify"},
		{http.MethodGet, "/api/items/KEY/pdf-url", "", "pdf.mint"},
		{http.MethodGet, "/api/attachments/KEY/file", "", "pdf.view"},
		{http.MethodPatch, "/api/admin/accounts/1", "", "admin.role"},
		{http.MethodGet, "/api/admin/accounts", "", "admin.request"},
		{http.MethodGet, "/api/items/KEY", "", "item.view"},
		{http.MethodGet, "/api/items", "search=graph", "item.search"},
		{http.MethodGet, "/api/items", "", "api.request"},
	} {
		request := httptest.NewRequest(test.method, test.path+"?"+test.query, nil)
		if got := deriveActivityAction(request); got != test.action {
			t.Errorf("%s %s?%s: action = %q, want %q", test.method, test.path, test.query, got, test.action)
		}
	}
}

func TestStatusRecorderDoesNotDoubleWriteOrHideInterfaces(t *testing.T) {
	underlying := httptest.NewRecorder()
	recorder := &statusRecorder{ResponseWriter: underlying, status: http.StatusOK}

	recorder.WriteHeader(http.StatusCreated)
	recorder.WriteHeader(http.StatusTeapot)
	_, _ = recorder.Write([]byte("ok"))

	if recorder.status != http.StatusCreated || underlying.Code != http.StatusCreated {
		t.Fatalf("status = %d/%d, want %d", recorder.status, underlying.Code, http.StatusCreated)
	}
	if recorder.Unwrap() != underlying {
		t.Fatal("Unwrap did not return the underlying writer")
	}
	if _, ok := any(recorder).(http.Flusher); !ok {
		t.Fatal("statusRecorder lost http.Flusher")
	}
}
