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
			request.Messages[0].Role != "system" || request.Stream {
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

func TestStreamTextParsesSSEChunks(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if !strings.Contains(string(body), `"stream":true`) {
			t.Errorf("request did not enable streaming: %s", body)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, "data: {\"choices\":[{\"delta\":{\"content\":\"你\"}}]}\n\n")
		_, _ = io.WriteString(w, "data: {\"choices\":[{\"delta\":{\"content\":[{\"type\":\"text\",\"text\":\"好\"}]}}]}\n\n")
		_, _ = io.WriteString(w, "data: {\"choices\":[{\"delta\":{}}]}\n\n")
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
	}))
	defer server.Close()

	client := New(server.URL, "secret", "model", time.Second)
	var output strings.Builder
	err := client.StreamText(
		context.Background(), "system",
		[]Message{{Role: "user", Content: "hello"}}, 0.3,
		func(chunk string) error {
			output.WriteString(chunk)
			return nil
		},
	)
	if err != nil {
		t.Fatal(err)
	}
	if output.String() != "你好" {
		t.Fatalf("stream output = %q", output.String())
	}
}

func TestStreamTextStopsWhenEmitFails(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, "data: {\"choices\":[{\"delta\":{\"content\":\"stop\"}}]}\n\n")
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
	}))
	defer server.Close()

	client := New(server.URL, "secret", "model", time.Second)
	stop := context.Canceled
	err := client.StreamText(
		context.Background(), "", []Message{{Role: "user", Content: "hello"}}, 0,
		func(string) error { return stop },
	)
	if err != stop {
		t.Fatalf("error = %v, want %v", err, stop)
	}
}

func TestStreamTextHandlesNonStringContentAndTruncatesErrors(t *testing.T) {
	if got := rawContent(json.RawMessage(`[{"type":"text","text":"a"},{"type":"image","text":"b"}]`)); got != "a" {
		t.Fatalf("raw content = %q", got)
	}
	if got := rawContent(json.RawMessage(`null`)); got != "" {
		t.Fatalf("null content = %q", got)
	}
	if got := truncate(strings.Repeat("x", 201), 200); len(got) != 200 {
		t.Fatalf("truncate length = %d", len(got))
	}
}
