package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/TJ-IS/otero-go/internal/store"
)

func TestAdminRoutesRequireEditor(t *testing.T) {
	server := &Server{}
	router := chi.NewRouter()
	server.registerAdminRoutes(router)

	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/admin/health", nil))
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous status = %d, want %d", response.Code, http.StatusUnauthorized)
	}

	request := httptest.NewRequest(http.MethodGet, "/api/admin/health", nil)
	request = request.WithContext(withAuth(request.Context(), &authInfo{Address: "0x1", Role: "user"}))
	response = httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != http.StatusForbidden {
		t.Fatalf("readonly status = %d, want %d", response.Code, http.StatusForbidden)
	}

	request = httptest.NewRequest(http.MethodGet, "/api/admin/health", nil)
	request = request.WithContext(withAuth(request.Context(), &authInfo{
		Address: "0x1", Role: "admin", CanEdit: true,
	}))
	response = httptest.NewRecorder()
	router.ServeHTTP(response, request)
	if response.Code != http.StatusOK {
		t.Fatalf("editor status = %d, want %d: %s", response.Code, http.StatusOK, response.Body)
	}
}

func TestAdminHelpers(t *testing.T) {
	dsn := "postgresql://user:" + "secret" + "@db.example/otero?sslmode=disable"
	if got := maskConnectionString(dsn); got !=
		"postgresql://user:****@db.example/otero?sslmode=disable" {
		t.Fatalf("masked connection = %q", got)
	}
	if got := maskCredential("12345678"); got != "****" {
		t.Fatalf("short credential = %q", got)
	}
	if got := maskCredential("abcdefghijkl"); got != "abcd****ijkl" {
		t.Fatalf("credential = %q", got)
	}
	if got := formatBytes(0); got != "0 Bytes" {
		t.Fatalf("zero bytes = %q", got)
	}
	if got := formatBytes(1024); got != "1 KB" {
		t.Fatalf("one KiB = %q", got)
	}
	if got := adminEndpointPort("minio.local", 9000, true); got != 9000 {
		t.Fatalf("configured port = %d", got)
	}
	if got := adminEndpointPort("minio.local", 0, true); got != 9000 {
		t.Fatalf("default port = %d", got)
	}
}

func TestClassifyStorageObject(t *testing.T) {
	exact := map[string]store.StorageReference{
		"AB/KEY.pdf": {Key: "KEY", Type: "attachment"},
	}
	prefixes := map[string]store.StorageReference{
		"AB/KEY/fulltext/": {Key: "KEY", Type: "fulltext"},
	}
	tests := []struct {
		name       string
		referenced bool
		typeName   string
		key        string
		prefix     string
	}{
		{"AB/KEY.pdf", true, "attachment", "KEY", ""},
		{"AB/KEY/fulltext/image.png", true, "fulltext", "KEY", "AB/KEY/fulltext/"},
		{"AB/OTHER/fulltext/image.png", false, "fulltext", "OTHER", ""},
		{"AB/KEY/unknown.txt", false, "unknown", "", ""},
	}
	for _, test := range tests {
		referenced, typeName, key, prefix := classifyStorageObject(test.name, exact, prefixes)
		if referenced != test.referenced || typeName != test.typeName || prefix != test.prefix {
			t.Errorf("%s: got %v/%s/%v/%s", test.name, referenced, typeName, key, prefix)
			continue
		}
		if test.key == "" && key != nil {
			t.Errorf("%s: key = %q, want nil", test.name, *key)
		}
		if test.key != "" && (key == nil || *key != test.key) {
			t.Errorf("%s: key = %v, want %q", test.name, key, test.key)
		}
	}
}

func TestExtractBatchRequiresLLM(t *testing.T) {
	server := &Server{}
	response := httptest.NewRecorder()
	server.postExtractBatch(response, httptest.NewRequest(http.MethodPost, "/api/extract/batch", nil))
	if response.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want %d", response.Code, http.StatusBadRequest)
	}
	if response.Body.String() != `{"error":"未配置 OPENAI_API_KEY"}` {
		t.Fatalf("body = %s", response.Body.String())
	}
}
