package fulltext

import (
	"regexp"
	"strings"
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
