package storage

import (
	"context"
	"io"
	"strings"
	"testing"
)

func TestFilesystemObjectLifecycle(t *testing.T) {
	store, err := New(Config{Type: "filesystem", Root: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if err := store.Put(ctx, "AB/KEY/fulltext/full.md", strings.NewReader("hello"), 5); err != nil {
		t.Fatal(err)
	}
	if err := store.Put(ctx, "AB/KEY/fulltext/images/a.png", strings.NewReader("png"), 3); err != nil {
		t.Fatal(err)
	}
	names, err := store.List(ctx, "AB/KEY/fulltext")
	if err != nil {
		t.Fatal(err)
	}
	if len(names) != 2 {
		t.Fatalf("names = %v", names)
	}
	reader, size, err := store.Open(ctx, "AB/KEY/fulltext/full.md")
	if err != nil {
		t.Fatal(err)
	}
	body, err := io.ReadAll(reader)
	reader.Close()
	if err != nil || string(body) != "hello" || size != 5 {
		t.Fatalf("read = %q, %d, %v", body, size, err)
	}
	if err := store.DeletePrefix(ctx, "AB/KEY/fulltext"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.Open(ctx, "AB/KEY/fulltext/full.md"); !errorsIsNotFound(err) {
		t.Fatalf("open after delete = %v", err)
	}
}

func TestObjectNamesRejectTraversal(t *testing.T) {
	for _, name := range []string{"", ".", "..", "../secret", "a/../b", "/absolute", `a\b`} {
		if validObjectName(name) {
			t.Errorf("%q should be rejected", name)
		}
	}
	if !validObjectName("AB/KEY/fulltext/full.md") {
		t.Fatal("nested object name should be accepted")
	}
}

func errorsIsNotFound(err error) bool {
	return err == ErrNotFound
}
