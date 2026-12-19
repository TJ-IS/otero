package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/TJ-IS/otero-go/internal/llm"
	"github.com/TJ-IS/otero-go/internal/store"
	"github.com/go-chi/chi/v5"
)

func requestWithKey(method, target, key string) *http.Request {
	request := httptest.NewRequest(method, target, nil)
	routeContext := chi.NewRouteContext()
	routeContext.URLParams.Add("key", key)
	return request.WithContext(context.WithValue(request.Context(), chi.RouteCtxKey, routeContext))
}

func TestLLMRoutesRejectMissingKey(t *testing.T) {
	server := &Server{llm: llm.New("", "", "", 0)}
	tests := []struct {
		name    string
		handler http.HandlerFunc
		path    string
	}{
		{"extract", server.postItemExtract, "/api/items/KEY/extract"},
		{"calibrate", server.postItemCalibrate, "/api/items/KEY/calibrate"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			response := httptest.NewRecorder()
			test.handler(response, requestWithKey(http.MethodPost, test.path, "KEY"))
			if response.Code != http.StatusBadRequest {
				t.Fatalf("status = %d, want %d", response.Code, http.StatusBadRequest)
			}
			if response.Body.String() != `{"error":"未配置 OPENAI_API_KEY"}` {
				t.Fatalf("body = %s", response.Body.String())
			}
		})
	}
}

func TestWriteLLMErrorUsesNodeNotFoundMessage(t *testing.T) {
	server := &Server{}
	response := httptest.NewRecorder()
	server.writeLLMError(response, store.ErrNotFound)
	if response.Code != http.StatusNotFound ||
		response.Body.String() != `{"error":"条目未找到"}` {
		t.Fatalf("response = %d %s", response.Code, response.Body)
	}
}
