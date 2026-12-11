package httpapi

import (
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestOperationsGatewayPreservesPathAndRequestBody(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
			return
		}
		w.WriteHeader(http.StatusCreated)
		fmt.Fprintf(w, "%s %s %s %s", r.Method, r.URL.RequestURI(), r.Header.Get("X-Forwarded-Host"), body)
	}))
	defer upstream.Close()
	origin, err := url.Parse(upstream.URL)
	if err != nil {
		t.Fatal(err)
	}
	handler := New(nil, slog.New(slog.DiscardHandler), Options{OperationsOrigin: origin})
	req := httptest.NewRequest(http.MethodPost, "/api/items/OTERO123/chat?source=reader", strings.NewReader("message"))
	req.Header.Set("X-Forwarded-Host", "otero.example")
	out := httptest.NewRecorder()
	handler.ServeHTTP(out, req)
	if out.Code != http.StatusCreated || out.Body.String() != "POST /api/items/OTERO123/chat?source=reader otero.example message" {
		t.Fatalf("unexpected proxied response: %d: %s", out.Code, out.Body.String())
	}

	out = httptest.NewRecorder()
	handler.ServeHTTP(out, httptest.NewRequest(http.MethodGet, "/health", nil))
	if out.Code != http.StatusOK || !strings.Contains(out.Body.String(), `"ok":true`) {
		t.Fatalf("health did not stay on Go: %s", out.Body.String())
	}
}
