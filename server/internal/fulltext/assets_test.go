package fulltext

import (
	"archive/zip"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeZip(t *testing.T, entries map[string]string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "result.zip")
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	writer := zip.NewWriter(file)
	for name, body := range entries {
		entry, err := writer.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := entry.Write([]byte(body)); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestExtractZipFindsNestedFullMarkdown(t *testing.T) {
	archive := writeZip(t, map[string]string{
		"top/full.md":        "# Paper",
		"top/images/fig.png": "png",
	})
	dest := t.TempDir()
	found, err := extractZip(archive, dest)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(filepath.ToSlash(found), "/top/full.md") {
		t.Fatalf("full.md path = %q", found)
	}
	if _, err := os.Stat(filepath.Join(dest, "top", "images", "fig.png")); err != nil {
		t.Fatal(err)
	}
}

func TestExtractZipRejectsTraversal(t *testing.T) {
	archive := writeZip(t, map[string]string{
		"../escape.txt": "escape",
		"full.md":       "# paper",
	})
	dest := t.TempDir()
	if _, err := extractZip(archive, dest); err == nil || !strings.Contains(err.Error(), "unsafe zip entry") {
		t.Fatalf("error = %v", err)
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(dest), "escape.txt")); !os.IsNotExist(err) {
		t.Fatalf("traversal file exists: %v", err)
	}
}

func TestRewriteAssetPaths(t *testing.T) {
	input := strings.Join([]string{
		"![figure](images/fig1.png)",
		"![spaced](images/sub dir/fig 2.png)",
		`<img class="x" src="images/fig3.png">`,
		"![remote](https://example.test/fig4.png)",
	}, "\n")
	got := rewriteAssetPaths(input, "ITEM123", "")
	for _, expected := range []string{
		"![figure](/api/attachments/ITEM123/fulltext/images/fig1.png)",
		"![spaced](/api/attachments/ITEM123/fulltext/images/sub%20dir/fig%202.png)",
		`<img class="x" src="/api/attachments/ITEM123/fulltext/images/fig3.png">`,
		"![remote](https://example.test/fig4.png)",
	} {
		if !strings.Contains(got, expected) {
			t.Errorf("missing %q in %q", expected, got)
		}
	}
	nested := rewriteAssetPaths("![figure](images/fig1.png)", "ITEM123", "result")
	if nested != "![figure](/api/attachments/ITEM123/fulltext/result/images/fig1.png)" {
		t.Fatalf("nested rewrite = %q", nested)
	}
}
