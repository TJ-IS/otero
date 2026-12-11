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

func pruneUnusedMineruFiles(root string) {
	_ = filepath.WalkDir(root, func(name string, entry os.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return nil
		}
		base := filepath.Base(name)
		if strings.HasSuffix(base, "_origin.pdf") || base == "layout.json" || strings.HasSuffix(base, "_model.json") {
			_ = os.Remove(name)
		}
		return nil
	})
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

func (s *Service) uploadDirectory(ctx context.Context, localDir, prefix string) error {
	return filepath.WalkDir(localDir, func(name string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		relative, err := filepath.Rel(localDir, name)
		if err != nil {
			return err
		}
		objectName := prefix + "/" + filepath.ToSlash(relative)
		file, err := os.Open(name)
		if err != nil {
			return err
		}
		info, err := file.Stat()
		if err != nil {
			_ = file.Close()
			return err
		}
		err = s.objects.Put(ctx, objectName, file, info.Size())
		closeErr := file.Close()
		if err != nil {
			return err
		}
		return closeErr
	})
}

func (s *Service) cleanupAssets(ctx context.Context, key string) error {
	return s.objects.DeletePrefix(ctx, storage.AssetDirForKey(key))
}
