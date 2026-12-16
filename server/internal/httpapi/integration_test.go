package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/TJ-IS/otero-go/internal/config"
	"github.com/TJ-IS/otero-go/internal/fulltext"
	"github.com/TJ-IS/otero-go/internal/llm"
	"github.com/TJ-IS/otero-go/internal/metadata"
	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

func integrationStore(t *testing.T) *store.Store {
	t.Helper()
	dsn := os.Getenv("OTERO_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set OTERO_TEST_DATABASE_URL to run database integration tests")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	st, err := store.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect integration database: %v", err)
	}
	t.Cleanup(st.Close)
	return st
}

func integrationServer(t *testing.T, st *store.Store) (*Server, storage.Store) {
	t.Helper()
	root := t.TempDir()
	objects, err := storage.New(storage.Config{Type: "filesystem", Root: root})
	if err != nil {
		t.Fatal(err)
	}
	return &Server{
		store:           st,
		log:             slog.New(slog.DiscardHandler),
		objects:         objects,
		content:         fulltext.Reader{DB: st, Objects: objects},
		llm:             llm.New("", "", "", time.Second),
		llmCfg:          config.LLMConfig{},
		chatCfg:         config.ChatConfig{MaxMarkdownChars: 12000, MaxHistoryMessages: 20},
		editorWhitelist: []string{"0x0000000000000000000000000000000000000001"},
		storageAdmin:    AdminStorageConfig{Type: "filesystem", Root: root},
		startedAt:       time.Now(),
	}, objects
}

func integrationContext(t *testing.T) context.Context {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	t.Cleanup(cancel)
	return ctx
}

func editorRequest(method, target string, body io.Reader) *http.Request {
	request := httptest.NewRequest(method, target, body)
	return request.WithContext(withAuth(request.Context(), &authInfo{
		Address: "0x0000000000000000000000000000000000000001",
		Role:    "admin", CanEdit: true, AccountID: 1,
	}))
}

func routeRequest(request *http.Request, key string) *http.Request {
	routeContext := chi.NewRouteContext()
	routeContext.URLParams.Add("key", key)
	return request.WithContext(context.WithValue(request.Context(), chi.RouteCtxKey, routeContext))
}

func createIntegrationItem(
	t *testing.T, ctx context.Context, st *store.Store, itemType string, values map[string]string,
) *store.ItemJSON {
	t.Helper()
	fields := store.NewOrderedObject()
	for _, name := range []string{"title", "publicationTitle", "DOI", "date"} {
		if value := values[name]; value != "" {
			fields.Set(name, value)
		}
	}
	item, err := st.CreateItem(ctx, store.ItemMutation{ItemType: itemType, Fields: fields})
	if err != nil {
		t.Fatalf("create integration item: %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := st.DeleteItem(cleanupCtx, item.Key, true); err != nil &&
			err != store.ErrNotFound {
			t.Logf("cleanup item %s: %v", item.Key, err)
		}
	})
	return item
}

func TestImportPDFIntegration(t *testing.T) {
	st := integrationStore(t)
	ctx := integrationContext(t)
	server, objects := integrationServer(t, st)

	crossref := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "offline", http.StatusBadGateway)
	}))
	defer crossref.Close()
	oldCrossref, oldTimeout := metadata.CrossrefBaseURL, metadata.RecognizerTimeout
	metadata.CrossrefBaseURL = crossref.URL + "/"
	metadata.RecognizerTimeout = time.Second
	t.Cleanup(func() {
		metadata.CrossrefBaseURL = oldCrossref
		metadata.RecognizerTimeout = oldTimeout
	})

	sample, err := os.Open(filepath.Join("..", "..", "..", "test", "fixtures", "sample.pdf"))
	if err != nil {
		t.Fatal(err)
	}
	defer sample.Close()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile("pdf", "sample.pdf")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.Copy(part, sample); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	request := editorRequest(http.MethodPost, "/api/import/pdf", &body)
	request.Header.Set("Content-Type", writer.FormDataContentType())
	response := httptest.NewRecorder()
	server.postImportPDF(response, request)
	if response.Code != http.StatusCreated {
		t.Fatalf("status = %d: %s", response.Code, response.Body)
	}
	var result struct {
		Attachment       *store.AttachmentJSON `json:"attachment"`
		Parent           *store.ItemJSON       `json:"parent"`
		RecognizedSource *string               `json:"recognizedSource"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.Attachment == nil || result.Parent == nil {
		t.Fatalf("missing import payload: %+v", result)
	}
	t.Cleanup(func() {
		if err := st.DeleteItem(ctx, result.Parent.Key, true); err != nil &&
			err != store.ErrNotFound {
			t.Logf("cleanup imported parent: %v", err)
		}
	})
	if result.RecognizedSource == nil || *result.RecognizedSource != "fallback" {
		t.Fatalf("recognizedSource = %v, want fallback", result.RecognizedSource)
	}
	title, _ := result.Parent.Fields.Get("title")
	doi, _ := result.Parent.Fields.Get("DOI")
	if result.Parent.ItemType != "document" ||
		title != "Attention Is All You Need" ||
		doi != "10.5555/3295222.3295349" {
		t.Fatalf("parent = %+v", result.Parent)
	}
	attachment, err := st.GetInternalItemByKey(ctx, result.Attachment.Key)
	if err != nil {
		t.Fatal(err)
	}
	if attachment.ParentItemID == nil || *attachment.ParentItemID != result.Parent.ID {
		t.Fatalf("attachment parent = %v, want %d", attachment.ParentItemID, result.Parent.ID)
	}
	if result.Attachment.Path == nil {
		t.Fatal("attachment path is missing")
	}
	stream, size, err := objects.Open(ctx, *result.Attachment.Path)
	if err != nil {
		t.Fatal(err)
	}
	defer stream.Close()
	if size <= 0 {
		t.Fatalf("stored PDF size = %d", size)
	}
}

func TestCrossrefIntegration(t *testing.T) {
	st := integrationStore(t)
	ctx := integrationContext(t)
	server, _ := integrationServer(t, st)
	item := createIntegrationItem(t, ctx, st, "journalArticle", map[string]string{
		"title":            "Old title",
		"publicationTitle": "MIS Quarterly",
		"DOI":              "10.1000/integration-crossref",
	})

	crossref := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"message":{
          "title":["New title"],
          "container-title":["Information &amp; Management"],
          "volume":"59","issue":"3","page":"1-20",
          "DOI":"10.1000/integration-crossref",
          "ISSN":["0378-7206"],
          "type":"journal-article",
          "author":[{"given":"Ada","family":"Lovelace"}],
          "published-print":{"date-parts":[[2022]]}
        }}`)
	}))
	defer crossref.Close()
	oldCrossref, oldTimeout := metadata.CrossrefBaseURL, metadata.RecognizerTimeout
	metadata.CrossrefBaseURL = crossref.URL + "/"
	metadata.RecognizerTimeout = time.Second
	t.Cleanup(func() {
		metadata.CrossrefBaseURL = oldCrossref
		metadata.RecognizerTimeout = oldTimeout
	})

	request := routeRequest(editorRequest(http.MethodPost, "/api/items/"+item.Key+"/crossref", nil), item.Key)
	response := httptest.NewRecorder()
	server.postItemCrossref(response, request)
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", response.Code, response.Body)
	}
	var result crossrefResult
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if result.DOI != "10.1000/integration-crossref" || result.SuggestedItemType != "journalArticle" {
		t.Fatalf("result = %+v", result)
	}
	statuses := map[string]string{}
	for _, field := range result.Fields {
		statuses[field.Field] = field.Status
	}
	if statuses["title"] != "conflict" || statuses["publicationTitle"] != "conflict" ||
		statuses["DOI"] != "match" {
		t.Fatalf("field statuses = %+v", statuses)
	}
	if result.Creators.Status != "missing" || len(result.Creators.Suggested) != 1 ||
		result.Creators.Suggested[0].LastName != "Lovelace" {
		t.Fatalf("creators = %+v", result.Creators)
	}

	noDOI := createIntegrationItem(t, ctx, st, "document", map[string]string{"title": "No DOI"})
	request = routeRequest(editorRequest(http.MethodPost, "/api/items/"+noDOI.Key+"/crossref", nil), noDOI.Key)
	response = httptest.NewRecorder()
	server.postItemCrossref(response, request)
	if response.Code != http.StatusBadRequest ||
		!strings.Contains(response.Body.String(), "没有 DOI") {
		t.Fatalf("no-DOI response = %d %s", response.Code, response.Body)
	}

	missing := routeRequest(
		editorRequest(http.MethodPost, "/api/items/UNKNOWN/crossref", nil), "UNKNOWN")
	response = httptest.NewRecorder()
	server.postItemCrossref(response, missing)
	if response.Code != http.StatusNotFound {
		t.Fatalf("unknown item status = %d: %s", response.Code, response.Body)
	}
}

func TestChatIntegrationVisibilityAndErrors(t *testing.T) {
	st := integrationStore(t)
	ctx := integrationContext(t)
	server, _ := integrationServer(t, st)
	chat := server.resolveScope(http.HandlerFunc(server.postItemChat))
	item := createIntegrationItem(t, ctx, st, "journalArticle", map[string]string{
		"title":            "Unfiled private paper",
		"publicationTitle": "MIS Quarterly",
	})

	anonymous := routeRequest(
		httptest.NewRequest(http.MethodPost, "/api/items/"+item.Key+"/chat",
			strings.NewReader(`{"messages":[{"role":"user","parts":[{"type":"text","text":"hi"}]}]}`)),
		item.Key)
	response := httptest.NewRecorder()
	chat.ServeHTTP(response, anonymous)
	if response.Code != http.StatusNotFound {
		t.Fatalf("anonymous private chat status = %d: %s", response.Code, response.Body)
	}

	editor := routeRequest(
		editorRequest(http.MethodPost, "/api/items/"+item.Key+"/chat",
			strings.NewReader(`{"messages":[]}`)),
		item.Key)
	response = httptest.NewRecorder()
	chat.ServeHTTP(response, editor)
	if response.Code != http.StatusBadRequest ||
		response.Body.String() != `{"error":"messages required"}` {
		t.Fatalf("empty messages = %d %s", response.Code, response.Body)
	}

	editor = routeRequest(
		editorRequest(http.MethodPost, "/api/items/"+item.Key+"/chat",
			strings.NewReader(`{"messages":[{"role":"user","parts":[{"type":"text","text":"hi"}]}]}`)),
		item.Key)
	response = httptest.NewRecorder()
	chat.ServeHTTP(response, editor)
	if response.Code != http.StatusInternalServerError ||
		response.Body.String() != `{"error":"internal error"}` {
		t.Fatalf("unconfigured chat = %d %s", response.Code, response.Body)
	}
}

func TestAdminReadOnlyRoutesIntegration(t *testing.T) {
	st := integrationStore(t)
	server, _ := integrationServer(t, st)
	router := chi.NewRouter()
	server.registerAdminRoutes(router)

	paths := []string{
		"/api/admin/duplicates",
		"/api/admin/status/postgres",
		"/api/admin/status/r2",
		"/api/admin/status",
		"/api/admin/trash",
		"/api/admin/reconcile",
		"/api/admin/accounts",
		"/api/admin/logs",
		"/api/admin/health",
	}
	for _, path := range paths {
		request := editorRequest(http.MethodGet, path, nil)
		response := httptest.NewRecorder()
		router.ServeHTTP(response, request)
		if response.Code != http.StatusOK {
			t.Errorf("%s = %d: %s", path, response.Code, response.Body)
		}
	}
}
