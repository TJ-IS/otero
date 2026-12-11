package fulltext

import (
	"context"
	"io"
	"regexp"
	"strings"
	"time"
)

var (
	fencedCode   = regexp.MustCompile("(?s)```.*?```")
	plainImage   = regexp.MustCompile(`!\[[^\]]*]\([^)]*\)`)
	markdownLink = regexp.MustCompile(`\[([^\]]*)\]\([^)]*\)`)
	htmlTag      = regexp.MustCompile(`<[^>]+>`)
	markdownRune = regexp.MustCompile("[#*_`>~|\\\\]+")
	whitespace   = regexp.MustCompile(`\s+`)
)

// MarkdownToPlain strips markup into the text fed to PostgreSQL FTS.
func MarkdownToPlain(markdown string) string {
	text := strings.ReplaceAll(markdown, "\x00", "")
	text = fencedCode.ReplaceAllString(text, " ")
	text = plainImage.ReplaceAllString(text, " ")
	text = markdownLink.ReplaceAllString(text, "$1")
	text = htmlTag.ReplaceAllString(text, " ")
	text = markdownRune.ReplaceAllString(text, " ")
	text = whitespace.ReplaceAllString(text, " ")
	return strings.TrimSpace(text)
}

func (s *Service) indexFullText(ctx context.Context, itemID int, markdown, markdownPath *string) error {
	text := markdown
	if text == nil {
		if markdownPath == nil || *markdownPath == "" {
			return nil
		}
		reader, _, err := s.objects.Open(ctx, *markdownPath)
		if err != nil {
			return err
		}
		raw, readErr := io.ReadAll(reader)
		closeErr := reader.Close()
		if readErr != nil {
			return readErr
		}
		if closeErr != nil {
			return closeErr
		}
		value := string(raw)
		text = &value
	}
	plain := MarkdownToPlain(*text)
	if plain == "" {
		return nil
	}
	indexedAt := time.Now().UTC().Format("2006-01-02 15:04:05")
	return s.store.IndexFullTextRow(ctx, itemID, plain, indexedAt)
}
