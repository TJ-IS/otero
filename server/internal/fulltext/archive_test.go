package fulltext

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"

	"github.com/TJ-IS/otero-go/internal/storage"
	"github.com/TJ-IS/otero-go/internal/store"
)

const legacyBlocks = `[{"type":"text","text":"Study","text_level":1,"bbox":[1,2,3,4],"page_idx":0}]`
const pages = `[[{"type":"title","content":{"level":1,"title_content":[{"type":"text","content":"Study"}]},"bbox":[1,2,3,4]}]]`

func sampleFiles() map[string][]byte {
	return map[string][]byte{
		"nested/full.md":              []byte("# Study"),
		"nested/content_list.json":    []byte(legacyBlocks),
		"nested/content_list_v2.json": []byte(pages),
		"nested/images/orphan.jpg":    {0xff, 0xd8, 0, 1, 2, 0xff, 0xd9},
		"nested/layout.json":          []byte("debug"),
		"nested/paper_origin.pdf":     []byte("PDF"),
	}
}

func TestBundleRoundTrip(t *testing.T) {
	ctx := t.Context()
	files := sampleFiles()
	pdfs := map[string]string{"source.pdf": digest([]byte("PDF"))}
	b, data, err := buildBundle("AATEST", "nested/full.md", files, false, true, pdfs)
	if err != nil {
		t.Fatal(err)
	}
	if len(b.Manifest.Files) != 3 || b.Manifest.LegacyList != "nested/content_list.json" || len(b.V1Gzip) > 0 || len(b.V2Gzip) == 0 {
		t.Fatal("unexpected member selection")
	}
	if b.Manifest.Files["nested/images/orphan.jpg"].Deflate || !b.Manifest.Files["nested/full.md"].Deflate {
		t.Fatal("unexpected compression method")
	}
	objects, err := storage.New(storage.Config{Root: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if err := b.upload(ctx, objects, data); err != nil {
		t.Fatal(err)
	}
	for name, e := range b.Manifest.Files {
		got, err := e.read(ctx, objects, b.ArchivePath)
		if err != nil || !bytes.Equal(got, files[name]) {
			t.Fatalf("range read %q: %v", name, err)
		}
	}
	other, _, err := buildBundle("AATEST", "nested/full.md", files, false, true, pdfs)
	if err != nil || other.Version != b.Version {
		t.Fatal("retry changed immutable archive key")
	}
	data[b.Manifest.Files["nested/images/orphan.jpg"].Offset] ^= 1
	if _, err := Recover("AATEST", b.Version, data); err == nil {
		t.Fatal("accepted a damaged archive")
	}
	if _, err := Recover("AATEST", digest(data), data); err == nil {
		t.Fatal("accepted a damaged member")
	}
}

func TestDifferentOrUnsupportedV2RetainsLegacy(t *testing.T) {
	for _, v2 := range []string{`[[{"type":"paragraph","content":{"paragraph_content":[]}}]]`, `[null]`, `{`} {
		files := sampleFiles()
		files["nested/content_list_v2.json"] = []byte(v2)
		b, _, err := buildBundle("AATEST", "nested/full.md", files, false, true, nil)
		if err != nil || b.Manifest.Structure != "nested/content_list.json" || len(b.V1Gzip) == 0 || len(b.V2Gzip) == 0 {
			t.Fatalf("lost legacy fallback: %v", err)
		}
		if _, ok := b.Manifest.Files["nested/paper_origin.pdf"]; !ok {
			t.Fatal("unmatched PDF removed")
		}
	}
}

func TestV2ListAndFormulas(t *testing.T) {
	data := []byte(`[[{"type":"list","content":{"list_type":"reference_list","list_items":[{"item_content":[{"type":"text","content":"First"}]},{"item_content":[{"type":"text","content":"Second"}]}]}}],
	[{"type":"equation_interline","content":{"math_content":"x=1","math_type":"latex"}},
	{"type":"table","content":{"image_source":{"path":"images/"},"html":"<table/>","table_caption":[{"type":"text","content":"First"},{"type":"text","content":"Other "},{"type":"equation_inline","content":"y"}]}}]]`)
	blocks, err := DecodeBlocks("paper_content_list_v2.json", data)
	if err != nil {
		t.Fatal(err)
	}
	if len(blocks) != 3 || blocks[0].Type != "ref_text" || blocks[0].Text != "First\nSecond" || *blocks[1].PageIdx != 1 || blocks[1].Text != "$$\nx=1\n$$" || blocks[2].ImagePath != "" || blocks[2].TableCaption[1] != "Other $y$" {
		t.Fatalf("invalid projection: %+v", blocks)
	}
}

type corruptUploads struct{ storage.Store }

func (c corruptUploads) Put(ctx context.Context, name string, _ io.Reader, _ int64) error {
	return c.Store.Put(ctx, name, bytes.NewReader([]byte("broken")), 6)
}

func TestArchiveLifecycle(t *testing.T) {
	dsn := os.Getenv("OTERO_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := t.Context()
	db, err := store.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	fields := store.NewOrderedObject()
	fields.Set("publicationTitle", "MIS Quarterly")
	fields.Set("DOI", "10.9999/archive-lifecycle")
	article, err := db.CreateItem(ctx, store.ItemMutation{ItemType: "journalArticle", Fields: fields})
	if err != nil {
		t.Fatal(err)
	}
	defer db.DeleteItem(ctx, article.Key, true)
	objects, err := storage.New(storage.Config{Root: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	dir := storage.AssetDirForKey(article.Key)
	for name, raw := range sampleFiles() {
		if err := objects.Put(ctx, dir+"/"+name, bytes.NewReader(raw), int64(len(raw))); err != nil {
			t.Fatal(err)
		}
	}
	_, err = db.Pool().Exec(ctx, `INSERT INTO "itemFullText" ("itemID",state,"markdownPath","assetDir") VALUES ($1,'done',$2,$3)`, article.ID, dir+"/nested/full.md", dir)
	if err != nil {
		t.Fatal(err)
	}
	item := func(action string) store.ArchiveItem {
		t.Helper()
		rows, err := db.ArchiveItems(ctx, action, article.Key, 0, 1)
		if err != nil || len(rows) != 1 {
			t.Fatalf("%s: items=%d err=%v", action, len(rows), err)
		}
		return rows[0]
	}
	m := migration{db, objects, true}
	if _, _, err = m.migrate(ctx, item("warm"), true); err != nil {
		t.Fatal(err)
	}
	before := item("migrate")
	broken := migration{db, corruptUploads{objects}, true}
	if _, _, err = broken.migrate(ctx, before, false); err == nil {
		t.Fatal("corrupt upload committed")
	}
	if item("migrate").Version != before.Version {
		t.Fatal("lost warmup during failure")
	}
	b, _, err := m.migrate(ctx, before, false)
	if err != nil {
		t.Fatal(err)
	}
	if err = b.publish(ctx, db, before, "", false); !errors.Is(err, errChanged) {
		t.Fatalf("stale writer: %v", err)
	}
	if err = m.rollback(ctx, item("rollback")); err != nil {
		t.Fatal(err)
	}
	b, _, err = m.migrate(ctx, item("migrate"), false)
	if err != nil {
		t.Fatal(err)
	}
	if err = m.prune(ctx, item("verify")); !errors.Is(err, errChanged) {
		t.Fatalf("unexpected early prune: %v", err)
	}
	if _, err = db.Pool().Exec(ctx, `UPDATE "itemFullTextContent" SET "activatedAt"=now()-interval '31 days' WHERE "itemID"=$1`, article.ID); err != nil {
		t.Fatal(err)
	}
	if err = m.prune(ctx, item("prune")); err != nil {
		t.Fatal(err)
	}
	if _, _, err = objects.Open(ctx, dir+"/nested/full.md"); !errors.Is(err, storage.ErrNotFound) {
		t.Fatal("loose file still present")
	}
	reader := Reader{DB: db, Objects: objects}
	for _, name := range []string{"nested/images/orphan.jpg", "nested/content_list.json"} {
		r, _, err := reader.Asset(ctx, article.Key, name)
		if err != nil {
			t.Fatal(err)
		}
		raw, err := io.ReadAll(r)
		r.Close()
		if err != nil || len(raw) == 0 {
			t.Fatalf("read %s: %v", name, err)
		}
	}
	if _, _, err := reader.Asset(ctx, article.Key, archiveDir+"/"+b.Version+".zip"); !errors.Is(err, storage.ErrNotFound) {
		t.Fatal("raw archive exposed")
	}
	if _, err = db.Pool().Exec(ctx, `UPDATE "itemFullTextContent" SET "markdownGzip"='bad' WHERE "itemID"=$1`, article.ID); err != nil {
		t.Fatal(err)
	}
	if md, err := reader.Markdown(ctx, article.Key, dir+"/nested/full.md"); err != nil || string(md) != "# Study" {
		t.Fatalf("recovery read: %v", err)
	}
	if err := RunArchive(ctx, db, objects, []string{"restore", "--apply", "--key", article.Key, "--version", b.Version}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.verify(ctx, item("verify")); err != nil {
		t.Fatal(err)
	}
	batch := "replacement"
	if err = db.UpsertFullTextSubmission(ctx, article.ID, "pending", &batch, "vlm", nowString()); err != nil {
		t.Fatal(err)
	}
	local := t.TempDir()
	if err := os.WriteFile(filepath.Join(local, "full.md"), []byte("# Replacement"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = PublishDirectory(ctx, db, objects, article.Key, batch, local, "full.md"); err != nil {
		t.Fatal(err)
	}
	if err = db.MarkFullTextProgress(ctx, article.ID, batch, "running", nil, nil); err != nil {
		t.Fatal(err)
	}
	row, err := db.GetFullTextRow(ctx, article.ID)
	if err != nil || row.State != "done" || *row.PlainText != "Replacement" || row.TSV == nil {
		t.Fatalf("replacement index: %v", err)
	}
}
