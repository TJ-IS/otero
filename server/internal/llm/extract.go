package llm

import (
	"context"
	"fmt"
	"log/slog"
	"regexp"
	"strings"

	"github.com/TJ-IS/otero-go/internal/config"
	"github.com/TJ-IS/otero-go/internal/fulltext"
	"github.com/TJ-IS/otero-go/internal/store"
)

type Service struct {
	DB      *store.Store
	Content fulltext.Reader
	Client  *Client
	Config  config.LLMConfig
	Log     *slog.Logger
}

func (s Service) Markdown(ctx context.Context, key string) (string, error) {
	row, err := s.DB.FullTextStatus(ctx, key)
	if err != nil {
		return "", fmt.Errorf("条目未找到")
	}
	state := "idle"
	if row != nil {
		state = row.State
		if state == "done" && row.MarkdownPath != nil {
			buf, err := s.Content.Markdown(ctx, key, *row.MarkdownPath)
			if err == nil && len(buf) > 0 {
				return string(buf), nil
			}
		}
	}
	return "", fmt.Errorf("请先解析全文后再提取（当前全文状态：%s）", state)
}

var extractItemTypes = []string{
	"journalArticle", "preprint", "book", "bookSection", "conferencePaper",
	"thesis", "report", "document",
}

var extractTargetFields = []string{
	"title", "abstractNote", "publicationTitle", "volume", "issue", "pages",
	"date", "DOI", "ISSN", "url", "language",
}

type Field struct {
	Field      string  `json:"field"`
	Value      string  `json:"value"`
	Confidence float64 `json:"confidence"`
	Reason     string  `json:"reason"`
}

type Creator struct {
	FirstName   string  `json:"firstName"`
	LastName    string  `json:"lastName"`
	CreatorType string  `json:"creatorType"`
	FieldMode   int     `json:"fieldMode"`
	OrderIndex  int     `json:"orderIndex"`
	Confidence  float64 `json:"confidence"`
}

type extractDebug struct {
	Model         string `json:"model"`
	UserPrompt    string `json:"userPrompt"`
	RawResponse   string `json:"rawResponse"`
	MarkdownChars int    `json:"markdownChars"`
}

type Extraction struct {
	SuggestedItemType  string       `json:"suggestedItemType"`
	ItemTypeConfidence float64      `json:"itemTypeConfidence"`
	Fields             []Field      `json:"fields"`
	Creators           []Creator    `json:"creators"`
	OverallConfidence  float64      `json:"overallConfidence"`
	CurrentItemType    string       `json:"currentItemType"`
	Debug              extractDebug `json:"debug"`
}

type skippedField struct {
	Field      string  `json:"field"`
	Value      string  `json:"value"`
	Confidence float64 `json:"confidence"`
	Reason     string  `json:"reason"`
}

type Applied struct {
	TypeChanged     bool           `json:"typeChanged"`
	AppliedFields   []Field        `json:"appliedFields"`
	SkippedFields   []skippedField `json:"skippedFields"`
	AppliedCreators bool           `json:"appliedCreators"`
	SkippedCreators []Creator      `json:"skippedCreators"`
}

var (
	markdownReferences = regexp.MustCompile(`(?im)^#{1,6}\s*(references|参考文献|bibliography|works\s+cited|引用文献|refs?)\s*$`)
	doiInFooter        = regexp.MustCompile(`(?i)https?://(?:dx\.)?doi\.org/(10\.\d{4,9}/[^\s)"']+)|(10\.\d{4,9}/[^\s)"']+)`)
	creatorSuffix      = regexp.MustCompile(`[\d,;：:·\s]+$`)
	htmlTag            = regexp.MustCompile(`</?[a-zA-Z][^>]*>`)
	markdownHeading    = regexp.MustCompile(`^#{1,6}\s+`)
	surroundQuotes     = regexp.MustCompile(`^["'“”‘’「『]+|["'“”‘’」』]+$`)
	fallbackName       = regexp.MustCompile(`\b[A-Z][a-z]+(?:[- ][A-Z][a-z]+)+\b`)
	fallbackHeading    = regexp.MustCompile(`^#{1,3}\s+`)
	thePrefix          = regexp.MustCompile(`^the\s+`)
)

// HeaderFooter reads distinct running headers and footers from the first two pages.
func (s Service) HeaderFooter(ctx context.Context, key string) (string, string, error) {
	blocks, _, err := s.Content.Blocks(ctx, key)
	if err != nil {
		return "", "", err
	}
	seen := map[string]bool{}
	lines := []string{}
	doi := ""
	for _, block := range blocks {
		switch block.Type {
		case "header", "footer", "page_header", "page_footer":
		default:
			continue
		}
		if block.PageIdx != nil && *block.PageIdx > 1 {
			continue
		}
		text := strings.TrimSpace(block.Text)
		if text == "" || seen[text] {
			continue
		}
		seen[text] = true
		lines = append(lines, text)
		if doi == "" {
			if match := doiInFooter.FindStringSubmatch(text); match != nil {
				doi = strings.TrimRight(match[1]+match[2], ".,;")
				doi = strings.TrimSpace(doi)
			}
		}
	}
	return strings.Join(lines, "\n"), doi, nil
}
