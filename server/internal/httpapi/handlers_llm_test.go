package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/TJ-IS/otero-go/internal/llm"
	"github.com/TJ-IS/otero-go/internal/store"
)

func requestWithKey(method, target, key string) *http.Request {
	request := httptest.NewRequest(method, target, nil)
	routeContext := chi.NewRouteContext()
	routeContext.URLParams.Add("key", key)
	return request.WithContext(context.WithValue(request.Context(), chi.RouteCtxKey, routeContext))
}

func TestConstrainCalibrationFieldsEnforcesDOIAndWhitelistRules(t *testing.T) {
	allowed := map[string]bool{
		"publicationTitle": true,
		"title":            true,
	}
	allowedTitles := map[string]bool{
		store.Unfiled:              true,
		"Information & Management": true,
	}
	raw := []any{
		map[string]any{
			"field": "publicationTitle", "current": "", "suggested": "Information & Management",
			"status": "missing", "reason": "页眉可见期刊名。",
		},
		map[string]any{
			"field": "title", "current": "Old", "suggested": "New",
			"status": "incorrect",
		},
		map[string]any{
			"field": "notAllowed", "current": "", "suggested": "x", "status": "missing",
		},
	}

	fields := constrainCalibrationFields(raw, allowed, allowedTitles, true)
	if len(fields) != 2 {
		t.Fatalf("field count = %d, want 2", len(fields))
	}
	publicationTitle := fields[0]
	if publicationTitle["suggested"] != store.Unfiled || publicationTitle["status"] != "incorrect" {
		t.Fatalf("DOI-missing publicationTitle = %+v", publicationTitle)
	}
	if fields[1]["suggested"] != "New" {
		t.Fatalf("title was modified: %+v", fields[1])
	}

	withDOI := constrainCalibrationFields([]any{
		map[string]any{
			"field": "publicationTitle", "current": "", "suggested": "Information & Management",
			"status": "missing",
		},
	}, allowed, allowedTitles, false)
	if withDOI[0]["suggested"] != "Information & Management" {
		t.Fatalf("publicationTitle changed when DOI exists: %+v", withDOI[0])
	}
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
