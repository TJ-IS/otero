package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestEditorWriteGateRejectsAnonymousMutations(t *testing.T) {
	server := &Server{}
	handler := server.editorWriteGate(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))

	request := httptest.NewRequest(http.MethodPost, "/api/items", nil)
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)

	if response.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want %d", response.Code, http.StatusUnauthorized)
	}
	if response.Body.String() != `{"error":"unauthorized"}` {
		t.Fatalf("body = %s", response.Body.String())
	}
}

func TestEditorWriteGateAllowsPublicWrites(t *testing.T) {
	server := &Server{}
	handler := server.editorWriteGate(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))

	for _, path := range []string{
		"/api/items/OTERO123/chat",
		"/api/merkle/verify",
		"/api/activity/client",
	} {
		request := httptest.NewRequest(http.MethodPost, path, nil)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != http.StatusNoContent {
			t.Errorf("%s: status = %d, want %d", path, response.Code, http.StatusNoContent)
		}
	}
}

func TestEditorWriteGateRejectsReadOnlyAccount(t *testing.T) {
	server := &Server{}
	handler := server.editorWriteGate(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))

	request := httptest.NewRequest(http.MethodPatch, "/api/items/OTERO123", nil)
	request = request.WithContext(withAuth(request.Context(), &authInfo{Address: "0x1", Role: "user"}))
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)

	if response.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want %d", response.Code, http.StatusForbidden)
	}
	if response.Body.String() != `{"error":"not an editor"}` {
		t.Fatalf("body = %s", response.Body.String())
	}
}
