package mineru

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func samplePDF(t *testing.T) (string, int64) {
	t.Helper()
	file := filepath.Join(t.TempDir(), "sample.pdf")
	if err := os.WriteFile(file, []byte("%PDF-1.4 test"), 0o600); err != nil {
		t.Fatal(err)
	}
	return file, 13
}

func newClient(endpoint string, tokens ...string) *Client {
	return New(Config{
		Endpoint: endpoint, Tokens: tokens, ModelVersion: "vlm",
		EnableFormula: true, EnableTable: true, Language: "ch",
	})
}

func TestSubmitLocalPDFUploadsAndReturnsBatch(t *testing.T) {
	var mu sync.Mutex
	var calls []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		calls = append(calls, r.Method+" "+r.URL.Path)
		mu.Unlock()
		switch {
		case r.URL.Path == "/api/v4/file-urls/batch":
			if r.Header.Get("Authorization") != "Bearer token-a" {
				t.Errorf("authorization = %q", r.Header.Get("Authorization"))
			}
			var body struct {
				Files []struct {
					Name string `json:"name"`
				} `json:"files"`
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Error(err)
			}
			if len(body.Files) != 1 || body.Files[0].Name != "ITEM.pdf" {
				t.Errorf("files = %+v", body.Files)
			}
			_, _ = io.WriteString(w, `{"code":0,"data":{"batch_id":"batch-1","file_urls":["`+serverURL(r)+`/upload"]}}`)
		case r.URL.Path == "/upload":
			if r.Header.Get("Content-Length") != "13" {
				t.Errorf("content length = %q", r.Header.Get("Content-Length"))
			}
			raw, _ := io.ReadAll(r.Body)
			if string(raw) != "%PDF-1.4 test" {
				t.Errorf("upload body = %q", raw)
			}
			w.WriteHeader(http.StatusOK)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	file, size := samplePDF(t)
	batchID, err := newClient(server.URL, "token-a").SubmitLocalPDF(context.Background(), SubmitInput{
		FilePath: file, FileName: "ITEM.pdf", Size: size,
	})
	if err != nil {
		t.Fatal(err)
	}
	if batchID != "batch-1" {
		t.Fatalf("batch = %q", batchID)
	}
	mu.Lock()
	defer mu.Unlock()
	if strings.Join(calls, ",") != "POST /api/v4/file-urls/batch,PUT /upload" {
		t.Fatalf("calls = %v", calls)
	}
}

func serverURL(r *http.Request) string {
	return "http://" + r.Host
}

func TestSubmitRotatesTokenOn429(t *testing.T) {
	var auth []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/upload" {
			w.WriteHeader(http.StatusOK)
			return
		}
		if r.URL.Path != "/api/v4/file-urls/batch" {
			http.NotFound(w, r)
			return
		}
		auth = append(auth, r.Header.Get("Authorization"))
		if len(auth) == 1 {
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = io.WriteString(w, `{"code":-60019,"msg":"quota"}`)
			return
		}
		_, _ = io.WriteString(w, `{"code":0,"data":{"batch_id":"batch-2","file_urls":["`+serverURL(r)+`/upload"]}}`)
	}))
	defer server.Close()
	file, size := samplePDF(t)
	batchID, err := newClient(server.URL, "token-a", "token-b").SubmitLocalPDF(context.Background(), SubmitInput{
		FilePath: file, FileName: "ITEM.pdf", Size: size,
	})
	if err != nil {
		t.Fatal(err)
	}
	if batchID != "batch-2" {
		t.Fatalf("batch = %q", batchID)
	}
	if strings.Join(auth, ",") != "Bearer token-a,Bearer token-b" {
		t.Fatalf("authorization sequence = %v", auth)
	}
}

func TestSubmitReportsAPIError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"code":-60012,"msg":"task not found"}`)
	}))
	defer server.Close()
	file, size := samplePDF(t)
	_, err := newClient(server.URL, "token-a").SubmitLocalPDF(context.Background(), SubmitInput{
		FilePath: file, FileName: "ITEM.pdf", Size: size,
	})
	var apiErr *Error
	if !errors.As(err, &apiErr) {
		t.Fatalf("error = %v", err)
	}
	if apiErr.Status != 200 || apiErr.Code != "-60012" || !strings.Contains(apiErr.Message, "MinerU submit failed") {
		t.Fatalf("api error = %+v", apiErr)
	}
}

func TestGetBatchResultUsesMappedTokenAndDecodesProgress(t *testing.T) {
	var auth []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth = append(auth, r.Header.Get("Authorization"))
		if r.URL.Path != "/api/v4/extract-results/batch/batch-1" {
			t.Errorf("path = %q", r.URL.Path)
		}
		_, _ = io.WriteString(w, `{"code":0,"data":{"batch_id":"batch-1","extract_result":[{"file_name":"ITEM.pdf","state":"running","extract_progress":{"extracted_pages":2,"total_pages":9}}]}}`)
	}))
	defer server.Close()
	client := newClient(server.URL, "token-a")
	client.tokens.Store("batch-1", "token-a")
	result, err := client.GetBatchResult(context.Background(), "batch-1")
	if err != nil {
		t.Fatal(err)
	}
	if len(result.ExtractResult) != 1 || result.ExtractResult[0].ExtractProgress.ExtractedPages == nil ||
		*result.ExtractResult[0].ExtractProgress.ExtractedPages != 2 {
		t.Fatalf("result = %+v", result)
	}
	if len(auth) != 1 || auth[0] != "Bearer token-a" {
		t.Fatalf("auth = %v", auth)
	}
}
