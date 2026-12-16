package fulltext

import (
	"archive/zip"
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/TJ-IS/otero-go/internal/storage"
)

var (
	markdownImage = regexp.MustCompile(`!\[([^\]]*)\]\((images/[^)]+)\)`)
	htmlImage     = regexp.MustCompile(`<img([^>]+)src=["'](images/[^"']+)["']`)
)

func rewriteAssetPaths(markdown string, itemKey string, markdownDir string) string {
	base := "/api/attachments/" + itemKey + "/fulltext"
	if markdownDir != "" && markdownDir != "." {
		base += "/" + strings.Trim(filepath.ToSlash(markdownDir), "/")
	}
	markdown = markdownImage.ReplaceAllStringFunc(markdown, func(match string) string {
		parts := markdownImage.FindStringSubmatch(match)
		return "![" + parts[1] + "](" + base + "/" + normalizeAssetSource(parts[2]) + ")"
	})
	return htmlImage.ReplaceAllStringFunc(markdown, func(match string) string {
		parts := htmlImage.FindStringSubmatch(match)
		return "<img" + parts[1] + `src="` + base + "/" + normalizeAssetSource(parts[2]) + `"`
	})
}

func normalizeAssetSource(source string) string {
	source = strings.TrimPrefix(source, "./")
	return strings.ReplaceAll(source, " ", "%20")
}

func extractZip(archivePath, destDir string) (string, error) {
	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return "", err
	}
	reader, err := zip.OpenReader(archivePath)
	if err != nil {
		return "", err
	}
	defer reader.Close()
	root, err := filepath.Abs(destDir)
	if err != nil {
		return "", err
	}
	var total uint64
	seen := map[string]bool{}
	for _, entry := range reader.File {
		name := entry.Name
		if name == "" || strings.Contains(name, `\`) || filepath.IsAbs(name) {
			return "", fmt.Errorf("unsafe zip entry %q", name)
		}
		target := filepath.Join(root, filepath.FromSlash(name))
		if target != root && !strings.HasPrefix(target, root+string(os.PathSeparator)) {
			return "", fmt.Errorf("unsafe zip entry %q", name)
		}
		if entry.FileInfo().IsDir() {
			if err := os.MkdirAll(target, 0o755); err != nil {
				return "", err
			}
			continue
		}
		if entry.Mode()&os.ModeSymlink != 0 {
			continue
		}
		if !validMember(name) || seen[name] || entry.UncompressedSize64 > maxEntry || total+entry.UncompressedSize64 > maxBundle {
			return "", fmt.Errorf("invalid or oversized MinerU entry %q", name)
		}
		total += entry.UncompressedSize64
		seen[name] = true
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return "", err
		}
		source, err := entry.Open()
		if err != nil {
			return "", err
		}
		file, err := os.OpenFile(target, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
		if err != nil {
			_ = source.Close()
			return "", err
		}
		_, copyErr := io.Copy(file, source)
		closeErr := file.Close()
		_ = source.Close()
		if copyErr != nil {
			return "", copyErr
		}
		if closeErr != nil {
			return "", closeErr
		}
	}
	return findFullMarkdown(root)
}

func findFullMarkdown(root string) (string, error) {
	var found string
	err := filepath.WalkDir(root, func(name string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if found == "" && !entry.IsDir() && entry.Name() == "full.md" {
			found = name
			return filepath.SkipAll
		}
		return nil
	})
	if err != nil {
		return "", err
	}
	if found == "" {
		return "", fmt.Errorf("full.md not found in MinerU zip")
	}
	return found, nil
}

func (s *Service) cleanupAssets(ctx context.Context, key string) error {
	return s.objects.DeletePrefix(ctx, storage.AssetDirForKey(key))
}
