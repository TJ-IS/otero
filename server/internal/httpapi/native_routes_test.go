package httpapi

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAPIHasNoOperationsFallback(t *testing.T) {
	handler := New(nil, slog.New(slog.DiscardHandler), Options{})

	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/admin/status", nil))
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("admin route status = %d, want %d", response.Code, http.StatusUnauthorized)
	}

	response = httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/legacy-unmigrated", nil))
	if response.Code != http.StatusNotFound {
		t.Fatalf("unknown API status = %d, want %d", response.Code, http.StatusNotFound)
	}
	if strings.Contains(response.Body.String(), "operations service unavailable") {
		t.Fatal("unknown API route was proxied to a removed operations service")
	}
}
