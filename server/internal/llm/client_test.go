package llm

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestCompleteJSON(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" {
			t.Errorf("path = %q", r.URL.Path)
		}
		if got := r.Header.Get("Authorization"); got != "Bearer secret" {
			t.Errorf("authorization = %q", got)
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
			return
		}
		var request completionRequest
		if err := json.Unmarshal(body, &request); err != nil {
			t.Error(err)
			return
		}
		if request.Model != "test-model" || len(request.Messages) != 2 ||
			request.Messages[0].Role != "system" {
			t.Errorf("request = %+v", request)
		}
		if request.ResponseFormat["type"] != "json_object" {
			t.Errorf("response format = %+v", request.ResponseFormat)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"{\"title\":\"Paper\"}"}}]}`))
	}))
	defer server.Close()

	client := New(server.URL+"/v1", "secret", "test-model", time.Second)
	content, err := client.CompleteJSON(context.Background(), "system", "user")
	if err != nil {
		t.Fatal(err)
	}
	if content != `{"title":"Paper"}` {
		t.Fatalf("content = %q", content)
	}
}

func TestCompleteJSONErrors(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "upstream unavailable", http.StatusBadGateway)
	}))
	defer server.Close()

	client := New(server.URL, "secret", "model", time.Second)
	if _, err := client.CompleteJSON(context.Background(), "system", "user"); err == nil ||
		!strings.Contains(err.Error(), "502") {
		t.Fatalf("error = %v", err)
	}
	if _, err := New("", "", "", time.Second).CompleteJSON(
		context.Background(), "system", "user"); err == nil {
		t.Fatal("unconfigured client should fail")
	}
}

func TestTruncate(t *testing.T) {
	if got := truncate(strings.Repeat("x", 201), 200); len(got) != 200 {
		t.Fatalf("truncate length = %d", len(got))
	}
}
