// Package metadata recognizes identifiers and maps metadata for PDFs used
// by import, Crossref enrichment, extraction and calibration.
package metadata

import (
	"context"
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// CrossrefMessage is the subset of api.crossref.org/works/{doi} that Otero maps.
type CrossrefMessage struct {
	Title          []string `json:"title"`
	ContainerTitle []string `json:"container-title"`
	Volume         string   `json:"volume"`
	Issue          string   `json:"issue"`
	Page           string   `json:"page"`
	DOI            string   `json:"DOI"`
	URL            string   `json:"URL"`
	Language       string   `json:"language"`
	Publisher      string   `json:"publisher"`
	Abstract       string   `json:"abstract"`
	ISSN           []string `json:"ISSN"`
	Type           string   `json:"type"`
	Author         []struct {
		Given  string `json:"given"`
		Family string `json:"family"`
		Name   string `json:"name"`
	} `json:"author"`
	PublishedPrint  dateField `json:"published-print"`
	PublishedOnline dateField `json:"published-online"`
	Issued          dateField `json:"issued"`
	Created         dateField `json:"created"`
}

type dateField struct {
	DateParts [][]int `json:"date-parts"`
}

// Creator is the normalized creator shape shared by import and enrichment.
type Creator struct {
	FirstName   string `json:"firstName"`
	LastName    string `json:"lastName"`
	Name        string `json:"name,omitempty"`
	CreatorType string `json:"creatorType"`
	FieldMode   int    `json:"fieldMode"`
}

// Mapped is the normalized metadata bag produced by mapRecognized().
type Mapped struct {
	ItemType string
	Fields   map[string]string
	Creators []Creator
}

// Recognizer endpoints and timeouts are overridable at startup and in tests.
var (
	CrossrefBaseURL   = "https://api.crossref.org/works/"
	ArxivURL          = "http://export.arxiv.org/api/query"
	OpenLibraryURL    = "https://openlibrary.org/api/books"
	UserAgent         = "Otero/0.1 (https://example.com/otero; mailto:otero@example.com)"
	RecognizerTimeout = 15 * time.Second
)

// CrossrefStatus distinguishes missing records from transient upstream failures.
type CrossrefStatus int

func (s CrossrefStatus) Error() string {
	return fmt.Sprintf("crossref status %d", s)
}

func FetchCrossref(ctx context.Context, doi string) (*CrossrefMessage, error) {
	if strings.TrimSpace(doi) == "" {
		return nil, fmt.Errorf("doi is required")
	}
	ctx, cancel := context.WithTimeout(ctx, RecognizerTimeout)
	defer cancel()

	request, err := http.NewRequestWithContext(ctx, http.MethodGet, CrossrefBaseURL+url.PathEscape(doi), nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("User-Agent", UserAgent)
	resp, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, CrossrefStatus(resp.StatusCode)
	}
	var body struct {
		Message *CrossrefMessage `json:"message"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		return nil, err
	}
	if body.Message == nil {
		return nil, fmt.Errorf("crossref returned no message")
	}
	return body.Message, nil
}

// Decode only the entities allowed in imported publication titles.
var entityPattern = regexp.MustCompile(`&(#39|amp|lt|gt|quot|apos);`)

func decodeEntities(value string) string {
	if value == "" {
		return value
	}
	return entityPattern.ReplaceAllStringFunc(value, func(entity string) string {
		switch entity {
		case "&amp;":
			return "&"
		case "&lt;":
			return "<"
		case "&gt;":
			return ">"
		case "&quot;":
			return `"`
		case "&apos;", "&#39;":
			return "'"
		default:
			return html.UnescapeString(entity)
		}
	})
}

func MapCrossref(message *CrossrefMessage) Mapped {
	fields := map[string]string{}
	if message == nil {
		return Mapped{ItemType: "journalArticle", Fields: fields, Creators: []Creator{}}
	}
	if len(message.Title) > 0 {
		fields["title"] = decodeEntities(message.Title[0])
	}
	if len(message.ContainerTitle) > 0 {
		fields["publicationTitle"] = decodeEntities(message.ContainerTitle[0])
	}
	if message.Volume != "" {
		fields["volume"] = message.Volume
	}
	if message.Issue != "" {
		fields["issue"] = message.Issue
	}
	if message.Page != "" {
		fields["pages"] = message.Page
	}
	if year := crossrefYear(message); year != "" {
		fields["date"] = year
	}
	if message.DOI != "" {
		fields["DOI"] = message.DOI
	}
	if len(message.ISSN) > 0 {
		fields["ISSN"] = message.ISSN[0]
	}
	if message.URL != "" {
		fields["url"] = message.URL
	}
	if message.Language != "" {
		fields["language"] = message.Language
	}
	if message.Publisher != "" {
		fields["publisher"] = decodeEntities(message.Publisher)
	}
	if message.Abstract != "" {
		fields["abstractNote"] = decodeEntities(message.Abstract)
	}

	itemType := "journalArticle"
	switch message.Type {
	case "book":
		itemType = "book"
	case "book-chapter", "book-section":
		itemType = "bookSection"
	case "proceedings-article":
		itemType = "conferencePaper"
	case "report":
		itemType = "report"
	}

	creators := []Creator{}
	for _, author := range message.Author {
		// CrossRef affiliation strings sometimes appear as family-only entries.
		// Only use structured given/family names as creators.
		if author.Family != "" && author.Given != "" {
			creators = append(creators, Creator{
				FirstName: author.Given, LastName: author.Family, CreatorType: "author",
			})
		}
	}
	return Mapped{ItemType: itemType, Fields: fields, Creators: creators}
}

func crossrefYear(message *CrossrefMessage) string {
	for _, part := range []dateField{
		message.PublishedPrint, message.PublishedOnline, message.Issued, message.Created,
	} {
		if len(part.DateParts) == 0 || len(part.DateParts[0]) == 0 {
			continue
		}
		year := part.DateParts[0][0]
		if year >= 1900 && year <= 2099 {
			return fmt.Sprintf("%04d", year)
		}
	}
	return ""
}

var yearPattern = regexp.MustCompile(`\b(?:19|20)\d{2}\b`)

// PickYear ports pickYear().
func PickYear(value string) string {
	return yearPattern.FindString(value)
}

// SplitNames ports splitNames().
func SplitNames(value string) Creator {
	tokens := strings.Fields(strings.TrimSpace(value))
	switch len(tokens) {
	case 0:
		return Creator{}
	case 1:
		return Creator{Name: tokens[0], LastName: tokens[0], FieldMode: 1}
	default:
		return Creator{
			FirstName: strings.Join(tokens[:len(tokens)-1], " "),
			LastName:  tokens[len(tokens)-1],
		}
	}
}

// NormalizeCompareValue ports normalize()/stripHtml() from the Crossref
// comparison service.
func NormalizeCompareValue(value string) string {
	tagPattern := regexp.MustCompile(`<[^>]+>`)
	nbspPattern := regexp.MustCompile(`(?i)&nbsp;`)
	spacePattern := regexp.MustCompile(`\s+`)
	out := tagPattern.ReplaceAllString(value, " ")
	out = nbspPattern.ReplaceAllString(out, " ")
	return strings.TrimSpace(spacePattern.ReplaceAllString(out, " "))
}

func CreatorTypeOrAuthor(value string) string {
	if value == "" {
		return "author"
	}
	return value
}
