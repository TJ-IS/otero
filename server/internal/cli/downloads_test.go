package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/TJ-IS/otero-go/internal/config"
	"github.com/TJ-IS/otero-go/internal/metadata"
	"github.com/TJ-IS/otero-go/internal/store"
)

func TestDownloadsPreviewAndDeduplication(t *testing.T) {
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
	dir := t.TempDir()
	cfg := &config.Config{StorageType: "filesystem", StorageRoot: filepath.Join(dir, "storage")}
	key, err := store.GenerateKey()
	if err != nil {
		t.Fatal(err)
	}
	doi := "10.1234/" + key
	var calls atomic.Int32
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		fmt.Fprintf(w, `{"message":{"title":["Fixture"],"container-title":["MIS Quarterly"],"DOI":%q,"type":"journal-article"}}`, doi)
	}))
	defer mock.Close()
	previous := metadata.CrossrefBaseURL
	metadata.CrossrefBaseURL = mock.URL + "/"
	defer func() { metadata.CrossrefBaseURL = previous }()
	for _, suffix := range []string{"-a", "-b"} {
		path := filepath.Join(dir, "10.1234_"+key+suffix+".pdf")
		if err := os.WriteFile(path, []byte("%PDF-1.4"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	log := filepath.Join(dir, "report.jsonl")
	args := []string{"--dir", dir, "--log", log}
	if err = downloads(ctx, db, cfg, args); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(cfg.StorageRoot); !os.IsNotExist(err) || calls.Load() != 0 {
		t.Fatal("preview wrote an object or called Crossref")
	}
	if err = downloads(ctx, db, cfg, append(args, "--apply", "--dry-run")); err == nil {
		t.Fatal("accepted conflicting flags")
	}
	for range 2 {
		if err = downloads(ctx, db, cfg, append(args, "--apply")); err != nil {
			t.Fatal(err)
		}
	}
	rows, err := db.Pool().Query(ctx, `SELECT i.key FROM items i JOIN "itemData" d USING("itemID") JOIN "itemDataValues" v USING("valueID") WHERE v.value=$1`, doi)
	if err != nil {
		t.Fatal(err)
	}
	var keys []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		keys = append(keys, id)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	for _, id := range keys {
		defer db.DeleteItem(context.Background(), id, true)
	}
	objects, err := fs.Glob(os.DirFS(cfg.StorageRoot), "*/*.pdf")
	if err != nil || len(keys) != 1 || len(objects) != 1 {
		t.Fatalf("parents=%v objects=%v err=%v", keys, objects, err)
	}
	data, err := os.ReadFile(log)
	if err != nil {
		t.Fatal(err)
	}
	var preview auditRow
	if err = json.NewDecoder(bytes.NewReader(data)).Decode(&preview); err != nil || preview.Apply || preview.Result == nil {
		t.Fatalf("audit %s", data)
	}
	fields := store.NewOrderedObject()
	fields.Set("DOI", "https://doi.org/"+doi)
	if _, err = db.UpdateItem(ctx, keys[0], store.ItemMutation{Fields: fields}); err != nil {
		t.Fatal(err)
	}
	existing, err := db.ExistingDOI(ctx, []string{strings.ToLower(doi)})
	if err != nil || existing != keys[0] {
		t.Fatalf("prior URL DOI: %q, %v", existing, err)
	}
}
