package metadata

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/TJ-IS/otero-go/internal/fulltext"
)

var (
	abstractHeading = regexp.MustCompile(`(?i)\b(a\s*b\s*s\s*t\s*r\s*a\s*c\s*t|s\s*u\s*m\s*m\s*a\s*r\s*y|s\s*y\s*n\s*o\s*p\s*s\s*i\s*s)\b`)
	sectionHeading  = regexp.MustCompile(`(?i)\b(key\s*words?(?:\s+and\s+phrases?)?|(?:\d{1,2}|[ivx]{1,4})[.)]?\s+introduction|introduction|article\s+(?:info|history)|jel(?:\s+classification)?|acknowledge?ments?|references|copyright)\b`)
	sentenceStart   = regexp.MustCompile(`^[A-Z“"‘'(0-9]`)
	sentenceEnd     = regexp.MustCompile(`[.!?]["”’)\]]*$`)
	coverPage       = regexp.MustCompile(`(?i)taylor & francis makes every effort|please scroll down for article|to cite this article:|to link to this article:|is an assistant professor|received (his|her|their) ph\.?d|quantile|minimum first|measurement \(cm\)|study distance measure`)
	footer          = regexp.MustCompile(`(?i)\s+(?:(?:(?:copyright|\(c\)|©|[dqão0])\s*)?(?:\d{4}\s*)?(?:published by )?elsevier (?:science )?b\.?\s*v\.?,?(?:\s*(?:a1l|all) rights reserved\.?)?|european journal of information systems.{0,120}|doi:\s*10\.\S+|(?:published online|advance online publication).{0,80})\s*$`)
	ligature        = regexp.MustCompile(`\b([a-zA-Z]{3,}i)\s+(fi|fl)\s+([a-zA-Z]{2,})\b`)
	markup          = regexp.MustCompile(`[#*_\x60>~|\\]+`)
)

func polishAbstract(raw string) string {
	text := CleanText(markup.ReplaceAllString(raw, " "))
	text = ligature.ReplaceAllString(text, "$1$2$3")
	text = strings.NewReplacer("in fl u", "influ", "de fi n", "defin").Replace(text)
	text = footer.ReplaceAllString(text, "")
	if len(text) > 0 && !sentenceEnd.MatchString(text) && strings.ContainsAny(text[len(text)-1:], "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ)") {
		text += "."
	}
	return text
}

func abstractFromText(raw string) string {
	runes := []rune(raw)
	text := string(runes[:min(30000, len(runes))])
	for _, heading := range abstractHeading.FindAllStringIndex(text, -1) {
		rest := strings.TrimLeft(text[heading[1]:], "#* \n\t\r:.-–—")
		if !sentenceStart.MatchString(rest) {
			continue
		}
		for _, stop := range sectionHeading.FindAllStringIndex(rest, -1) {
			label := rest[stop[0]:stop[1]]
			tail := strings.TrimSpace(rest[stop[1]:])
			if strings.EqualFold(label, "introduction") && label != "INTRODUCTION" && tail != "" && !sentenceStart.MatchString(tail) && !strings.HasPrefix(tail, ":") {
				continue
			}
			rest = rest[:stop[0]]
			break
		}
		candidate := polishAbstract(rest)
		n := utf8.RuneCountInString(candidate)
		if n >= 180 && n <= 4000 && sentenceEnd.MatchString(candidate) && !coverPage.MatchString(candidate) {
			return candidate
		}
	}
	return ""
}

// Abstract prioritizes structured MinerU text over Markdown and the plain-text index.
func Abstract(blocks []fulltext.Block, markdown, plain string) string {
	var lines []string
	for _, block := range blocks {
		if block.Type != "text" {
			continue
		}
		if len(lines) == 0 {
			label := strings.Trim(strings.TrimSpace(block.Text), ".")
			if label == "" || abstractHeading.FindString(label) != label {
				continue
			}
		}
		lines = append(lines, block.Text)
		if len(lines) >= 9 {
			break
		}
	}
	for _, raw := range []string{strings.Join(lines, "\n"), markdown, plain} {
		if candidate := abstractFromText(raw); candidate != "" {
			return candidate
		}
	}
	return ""
}
