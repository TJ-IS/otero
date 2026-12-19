package cli

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/TJ-IS/otero-go/internal/config"
	"github.com/TJ-IS/otero-go/internal/metadata"
	"github.com/TJ-IS/otero-go/internal/store"
)

func TestRepairAfterMissingCrossrefRecord(t *testing.T) {
	dsn := os.Getenv("OTERO_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set OTERO_TEST_DATABASE_URL")
	}
	ctx := t.Context()
	db, err := store.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	fields := store.NewOrderedObject()
	fields.Set("publicationTitle", "MIS Quarterly")
	const doi = "10.1234/test(1)"
	fields.Set("DOI", "https://doi.org/"+doi)
	item, err := db.CreateItem(ctx, store.ItemMutation{ItemType: "journalArticle", Fields: fields})
	if err != nil {
		t.Fatal(err)
	}
	defer db.DeleteItem(context.Background(), item.Key, true)
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "test.md"), []byte("# Paper\nAda Example"), 0600); err != nil {
		t.Fatal(err)
	}
	_, err = db.Pool().Exec(ctx, `INSERT INTO "itemFullText" ("itemID",state,"markdownPath")
    SELECT "itemID",'done','test.md' FROM items WHERE key=$1`, item.Key)
	if err != nil {
		t.Fatal(err)
	}
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/chat/completions" {
			content := `{"creators":[{"firstName":"Ada","lastName":"Example"}]}`
			json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": content}}}})
			return
		}
		http.NotFound(w, r)
	}))
	defer mock.Close()
	previous := metadata.CrossrefBaseURL
	metadata.CrossrefBaseURL = mock.URL + "/"
	defer func() { metadata.CrossrefBaseURL = previous }()
	cfg := &config.Config{
		StorageType: "filesystem", StorageRoot: root,
		LLM: config.LLMConfig{BaseURL: mock.URL, APIKey: "fixture", Timeout: 5 * time.Second, MaxMarkdownChars: 1000},
	}
	log := filepath.Join(root, "repair.jsonl")
	args := []string{"repair", "--keys", item.Key, "--log", log}
	check := func(wantDOI string, authors int) {
		t.Helper()
		updated, err := db.GetInternalItemByKey(ctx, item.Key)
		if err != nil {
			t.Fatal(err)
		}
		value, _ := updated.Fields.Get("DOI")
		if value != wantDOI || len(updated.Creators) != authors {
			t.Fatalf("DOI=%q authors=%v", value, updated.Creators)
		}
	}
	if err := runMetadata(ctx, db, cfg, args); err != nil {
		t.Fatal(err)
	}
	check("https://doi.org/"+doi, 0)
	preview, err := os.ReadFile(log)
	if err != nil || !strings.Contains(string(preview), "Example") {
		t.Fatalf("missing fallback in preview: %s (%v)", preview, err)
	}
	if err := runMetadata(ctx, db, cfg, append(args, "--apply")); err != nil {
		t.Fatal(err)
	}
	check(doi, 1)
}
